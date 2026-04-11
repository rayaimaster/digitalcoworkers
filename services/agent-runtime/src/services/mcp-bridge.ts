import { randomUUID } from 'node:crypto'
import { spawn } from 'node:child_process'
import type pino from 'pino'
import type { MCPDiscoveredTool, MCPServerConfig } from '@entclaw/types'

interface JsonRpcResponse {
  id?: string | number | null
  result?: unknown
  error?: { code?: number; message?: string; data?: unknown }
}

function buildRpcMessage(id: string, method: string, params?: Record<string, unknown>) {
  return JSON.stringify({
    jsonrpc: '2.0',
    id,
    method,
    params: params ?? {},
  })
}

function frameStdioMessage(payload: string) {
  return `Content-Length: ${Buffer.byteLength(payload, 'utf8')}\r\n\r\n${payload}`
}

function parseSsePayload(body: string) {
  const chunks = body
    .split(/\n\n+/)
    .map((chunk) => chunk
      .split(/\r?\n/)
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).trim())
      .join('\n')
      .trim())
    .filter(Boolean)

  for (const chunk of chunks.reverse()) {
    try {
      return JSON.parse(chunk) as JsonRpcResponse
    } catch {
      continue
    }
  }

  throw new Error('Unable to parse SSE JSON-RPC payload')
}

function normalizeDiscoveredTools(payload: unknown): MCPDiscoveredTool[] {
  const tools = Array.isArray(payload)
    ? payload
    : Array.isArray((payload as { tools?: unknown[] } | undefined)?.tools)
      ? ((payload as { tools: unknown[] }).tools)
      : []

  return tools.flatMap((candidate) => {
    const tool = candidate as Record<string, unknown>
    const name = typeof tool.name === 'string' ? tool.name.trim() : ''
    if (!name) return []
    return [{
      name,
      description: typeof tool.description === 'string' ? tool.description : name,
      inputSchema: typeof tool.inputSchema === 'object' && tool.inputSchema != null && !Array.isArray(tool.inputSchema)
        ? tool.inputSchema as Record<string, unknown>
        : undefined,
      namespace: typeof tool.namespace === 'string' ? tool.namespace : undefined,
      syncedAt: new Date(),
    }]
  })
}

function normalizeToolCallResult(result: unknown) {
  const payload = result as Record<string, unknown> | undefined
  if (Array.isArray(payload?.content)) {
    return payload.content
      .map((part) => {
        const item = part as Record<string, unknown>
        if (typeof item.text === 'string') return item.text
        if (typeof item.content === 'string') return item.content
        return JSON.stringify(item)
      })
      .join('\n')
  }
  return result
}

async function readStdioResponse(
  proc: ReturnType<typeof spawn>,
  requestId: string,
  timeoutMs: number
): Promise<JsonRpcResponse> {
  const stdout = proc.stdout
  const stderr = proc.stderr
  if (!stdout || !stderr) {
    throw new Error('MCP stdio process did not expose stdout/stderr pipes')
  }
  const decoder = new TextDecoder()
  let buffer = ''

  return await new Promise<JsonRpcResponse>((resolve, reject) => {
    const timeout = setTimeout(() => {
      proc.kill()
      reject(new Error(`MCP stdio request timed out after ${timeoutMs}ms`))
    }, timeoutMs)

    const cleanup = () => {
      clearTimeout(timeout)
      stdout.removeListener('data', onData)
      stderr.removeListener('data', onErrorData)
      proc.removeListener('error', onError)
      proc.removeListener('exit', onExit)
    }

    const fail = (error: Error) => {
      cleanup()
      reject(error)
    }

    const onError = (error: Error) => fail(error)
    const onExit = (code: number | null) => fail(new Error(`MCP stdio process exited before response (code=${code ?? 'null'})`))
    const onErrorData = (chunk: Buffer) => {
      const message = decoder.decode(chunk).trim()
      if (message) fail(new Error(message))
    }
    const onData = (chunk: Buffer) => {
      buffer += decoder.decode(chunk)
      while (true) {
        const headerEnd = buffer.indexOf('\r\n\r\n')
        if (headerEnd === -1) return
        const headers = buffer.slice(0, headerEnd)
        const lengthMatch = headers.match(/Content-Length:\s*(\d+)/i)
        if (!lengthMatch) {
          fail(new Error('Invalid MCP stdio response: missing Content-Length header'))
          return
        }
        const contentLength = Number(lengthMatch[1])
        const messageStart = headerEnd + 4
        const messageEnd = messageStart + contentLength
        if (buffer.length < messageEnd) return
        const payload = buffer.slice(messageStart, messageEnd)
        buffer = buffer.slice(messageEnd)

        const json = JSON.parse(payload) as JsonRpcResponse
        if (String(json.id ?? '') !== requestId) {
          continue
        }

        cleanup()
        resolve(json)
        return
      }
    }

    proc.on('error', onError)
    proc.on('exit', onExit)
    stderr.on('data', onErrorData)
    stdout.on('data', onData)
  })
}

export class MCPBridge {
  constructor(private readonly log: pino.Logger) {}

  async discoverTools(server: MCPServerConfig): Promise<MCPDiscoveredTool[]> {
    const response = server.transport === 'stdio'
      ? await this.#callStdio(server, 'tools/list', {})
      : await this.#callHttp(server, 'tools/list', {})
    if (response.error) {
      throw new Error(response.error.message ?? 'MCP discovery failed')
    }
    return normalizeDiscoveredTools(response.result)
  }

  async callTool(server: MCPServerConfig, toolName: string, args: Record<string, unknown>) {
    const response = server.transport === 'stdio'
      ? await this.#callStdio(server, 'tools/call', { name: toolName, arguments: args })
      : await this.#callHttp(server, 'tools/call', { name: toolName, arguments: args })
    if (response.error) {
      throw new Error(response.error.message ?? `MCP tool call failed for ${toolName}`)
    }
    return normalizeToolCallResult(response.result)
  }

  async #callHttp(server: MCPServerConfig, method: string, params: Record<string, unknown>) {
    if (!server.endpoint) {
      throw new Error(`MCP server ${server.name} does not have an endpoint configured`)
    }

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
    }
    if (server.authHeader) headers.Authorization = server.authHeader

    await this.#postHttp(server.endpoint, headers, buildRpcMessage(randomUUID(), 'initialize', {
      protocolVersion: '2025-03-26',
      capabilities: {},
      clientInfo: { name: 'entclaw-agent-runtime', version: '1.0.0' },
    }))

    return await this.#postHttp(server.endpoint, headers, buildRpcMessage(randomUUID(), method, params))
  }

  async #postHttp(endpoint: string, headers: Record<string, string>, body: string) {
    const response = await fetch(endpoint, { method: 'POST', headers, body })
    if (!response.ok) {
      const text = await response.text().catch(() => response.statusText)
      throw new Error(`MCP HTTP transport error ${response.status}: ${text}`)
    }

    const contentType = response.headers.get('content-type') ?? ''
    const text = await response.text()
    return contentType.includes('text/event-stream')
      ? parseSsePayload(text)
      : JSON.parse(text) as JsonRpcResponse
  }

  async #callStdio(server: MCPServerConfig, method: string, params: Record<string, unknown>) {
    if (process.env.NODE_ENV === 'production' && process.env.ALLOW_SHARED_STDIO_MCP !== 'true') {
      throw new Error('stdio MCP transport is disabled in shared production mode')
    }
    if (!server.command) {
      throw new Error(`MCP server ${server.name} does not have a command configured`)
    }

    const proc = spawn(server.command, server.args ?? [], {
      env: {
        ...process.env,
        ...(server.env ?? {}),
      },
      stdio: ['pipe', 'pipe', 'pipe'],
    })

    const initializeId = randomUUID()
    proc.stdin.write(frameStdioMessage(buildRpcMessage(initializeId, 'initialize', {
      protocolVersion: '2025-03-26',
      capabilities: {},
      clientInfo: { name: 'entclaw-agent-runtime', version: '1.0.0' },
    })))
    await readStdioResponse(proc, initializeId, 5_000)

    const requestId = randomUUID()
    proc.stdin.write(frameStdioMessage(buildRpcMessage(requestId, method, params)))
    const response = await readStdioResponse(proc, requestId, 15_000)
    proc.kill()
    this.log.debug({ server: server.name, method }, 'MCP stdio call completed')
    return response
  }
}
