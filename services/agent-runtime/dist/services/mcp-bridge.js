"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.MCPBridge = void 0;
const node_crypto_1 = require("node:crypto");
const node_child_process_1 = require("node:child_process");
function buildRpcMessage(id, method, params) {
    return JSON.stringify({
        jsonrpc: '2.0',
        id,
        method,
        params: params ?? {},
    });
}
function frameStdioMessage(payload) {
    return `Content-Length: ${Buffer.byteLength(payload, 'utf8')}\r\n\r\n${payload}`;
}
function parseSsePayload(body) {
    const chunks = body
        .split(/\n\n+/)
        .map((chunk) => chunk
        .split(/\r?\n/)
        .filter((line) => line.startsWith('data:'))
        .map((line) => line.slice(5).trim())
        .join('\n')
        .trim())
        .filter(Boolean);
    for (const chunk of chunks.reverse()) {
        try {
            return JSON.parse(chunk);
        }
        catch {
            continue;
        }
    }
    throw new Error('Unable to parse SSE JSON-RPC payload');
}
function normalizeDiscoveredTools(payload) {
    const tools = Array.isArray(payload)
        ? payload
        : Array.isArray(payload?.tools)
            ? (payload.tools)
            : [];
    return tools.flatMap((candidate) => {
        const tool = candidate;
        const name = typeof tool.name === 'string' ? tool.name.trim() : '';
        if (!name)
            return [];
        return [{
                name,
                description: typeof tool.description === 'string' ? tool.description : name,
                inputSchema: typeof tool.inputSchema === 'object' && tool.inputSchema != null && !Array.isArray(tool.inputSchema)
                    ? tool.inputSchema
                    : undefined,
                namespace: typeof tool.namespace === 'string' ? tool.namespace : undefined,
                syncedAt: new Date(),
            }];
    });
}
function normalizeToolCallResult(result) {
    const payload = result;
    if (Array.isArray(payload?.content)) {
        return payload.content
            .map((part) => {
            const item = part;
            if (typeof item.text === 'string')
                return item.text;
            if (typeof item.content === 'string')
                return item.content;
            return JSON.stringify(item);
        })
            .join('\n');
    }
    return result;
}
async function readStdioResponse(proc, requestId, timeoutMs) {
    const stdout = proc.stdout;
    const stderr = proc.stderr;
    if (!stdout || !stderr) {
        throw new Error('MCP stdio process did not expose stdout/stderr pipes');
    }
    const decoder = new TextDecoder();
    let buffer = '';
    return await new Promise((resolve, reject) => {
        const timeout = setTimeout(() => {
            proc.kill();
            reject(new Error(`MCP stdio request timed out after ${timeoutMs}ms`));
        }, timeoutMs);
        const cleanup = () => {
            clearTimeout(timeout);
            stdout.removeListener('data', onData);
            stderr.removeListener('data', onErrorData);
            proc.removeListener('error', onError);
            proc.removeListener('exit', onExit);
        };
        const fail = (error) => {
            cleanup();
            reject(error);
        };
        const onError = (error) => fail(error);
        const onExit = (code) => fail(new Error(`MCP stdio process exited before response (code=${code ?? 'null'})`));
        const onErrorData = (chunk) => {
            const message = decoder.decode(chunk).trim();
            if (message)
                fail(new Error(message));
        };
        const onData = (chunk) => {
            buffer += decoder.decode(chunk);
            while (true) {
                const headerEnd = buffer.indexOf('\r\n\r\n');
                if (headerEnd === -1)
                    return;
                const headers = buffer.slice(0, headerEnd);
                const lengthMatch = headers.match(/Content-Length:\s*(\d+)/i);
                if (!lengthMatch) {
                    fail(new Error('Invalid MCP stdio response: missing Content-Length header'));
                    return;
                }
                const contentLength = Number(lengthMatch[1]);
                const messageStart = headerEnd + 4;
                const messageEnd = messageStart + contentLength;
                if (buffer.length < messageEnd)
                    return;
                const payload = buffer.slice(messageStart, messageEnd);
                buffer = buffer.slice(messageEnd);
                const json = JSON.parse(payload);
                if (String(json.id ?? '') !== requestId) {
                    continue;
                }
                cleanup();
                resolve(json);
                return;
            }
        };
        proc.on('error', onError);
        proc.on('exit', onExit);
        stderr.on('data', onErrorData);
        stdout.on('data', onData);
    });
}
class MCPBridge {
    log;
    constructor(log) {
        this.log = log;
    }
    async discoverTools(server) {
        const response = server.transport === 'stdio'
            ? await this.#callStdio(server, 'tools/list', {})
            : await this.#callHttp(server, 'tools/list', {});
        if (response.error) {
            throw new Error(response.error.message ?? 'MCP discovery failed');
        }
        return normalizeDiscoveredTools(response.result);
    }
    async callTool(server, toolName, args) {
        const response = server.transport === 'stdio'
            ? await this.#callStdio(server, 'tools/call', { name: toolName, arguments: args })
            : await this.#callHttp(server, 'tools/call', { name: toolName, arguments: args });
        if (response.error) {
            throw new Error(response.error.message ?? `MCP tool call failed for ${toolName}`);
        }
        return normalizeToolCallResult(response.result);
    }
    async #callHttp(server, method, params) {
        if (!server.endpoint) {
            throw new Error(`MCP server ${server.name} does not have an endpoint configured`);
        }
        const headers = {
            'Content-Type': 'application/json',
            Accept: 'application/json, text/event-stream',
        };
        if (server.authHeader)
            headers.Authorization = server.authHeader;
        await this.#postHttp(server.endpoint, headers, buildRpcMessage((0, node_crypto_1.randomUUID)(), 'initialize', {
            protocolVersion: '2025-03-26',
            capabilities: {},
            clientInfo: { name: 'entclaw-agent-runtime', version: '1.0.0' },
        }));
        return await this.#postHttp(server.endpoint, headers, buildRpcMessage((0, node_crypto_1.randomUUID)(), method, params));
    }
    async #postHttp(endpoint, headers, body) {
        const response = await fetch(endpoint, { method: 'POST', headers, body });
        if (!response.ok) {
            const text = await response.text().catch(() => response.statusText);
            throw new Error(`MCP HTTP transport error ${response.status}: ${text}`);
        }
        const contentType = response.headers.get('content-type') ?? '';
        const text = await response.text();
        return contentType.includes('text/event-stream')
            ? parseSsePayload(text)
            : JSON.parse(text);
    }
    async #callStdio(server, method, params) {
        if (process.env.NODE_ENV === 'production' && process.env.ALLOW_SHARED_STDIO_MCP !== 'true') {
            throw new Error('stdio MCP transport is disabled in shared production mode');
        }
        if (!server.command) {
            throw new Error(`MCP server ${server.name} does not have a command configured`);
        }
        const proc = (0, node_child_process_1.spawn)(server.command, server.args ?? [], {
            env: {
                ...process.env,
                ...(server.env ?? {}),
            },
            stdio: ['pipe', 'pipe', 'pipe'],
        });
        const initializeId = (0, node_crypto_1.randomUUID)();
        proc.stdin.write(frameStdioMessage(buildRpcMessage(initializeId, 'initialize', {
            protocolVersion: '2025-03-26',
            capabilities: {},
            clientInfo: { name: 'entclaw-agent-runtime', version: '1.0.0' },
        })));
        await readStdioResponse(proc, initializeId, 5_000);
        const requestId = (0, node_crypto_1.randomUUID)();
        proc.stdin.write(frameStdioMessage(buildRpcMessage(requestId, method, params)));
        const response = await readStdioResponse(proc, requestId, 15_000);
        proc.kill();
        this.log.debug({ server: server.name, method }, 'MCP stdio call completed');
        return response;
    }
}
exports.MCPBridge = MCPBridge;
//# sourceMappingURL=mcp-bridge.js.map