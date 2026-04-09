/**
 * Ollama Provider — local LLM inference via Ollama REST API
 *
 * Connects to a self-hosted Ollama server (no API key required).
 * Supports streaming via SSE and tool calling (function calling) when enabled.
 */
import type { ToolCall } from "@entclaw/types";

const DEFAULT_BASE_URL = "http://localhost:11434";
const DEFAULT_MODEL    = "llama3.2";
const DEFAULT_CONTEXT  = 8192;

interface OllamaMessage {
  role:    "system" | "user" | "assistant";
  content: string;
}

interface OllamaToolCall {
  function: {
    name:      string;
    arguments: Record<string, unknown>;
  };
}

interface OllamaResponse {
  model:              string;
  message:            { role: "assistant"; content: string; tool_calls?: OllamaToolCall[] };
  done:               boolean;
  total_duration?:    number;
  context?:           number[];
  eval_count?:        number;
  load_duration?:     number;
  prompt_eval_count?: number;
}

interface CompletionResult {
  message:   string;
  toolCalls: ToolCall[];
}

export class OllamaProvider {
  private readonly baseUrl:   string;
  private readonly model:     string;
  private readonly contextLen: number;
  private readonly timeoutMs: number;

  constructor(opts?: {
    baseUrl?:    string;
    model?:      string;
    contextLen?: number;
    timeoutMs?:  number;
  }) {
    this.baseUrl    = opts?.baseUrl    ?? process.env["OLLAMA_BASE_URL"]  ?? DEFAULT_BASE_URL;
    this.model      = opts?.model      ?? process.env["LLM_MODEL"]        ?? DEFAULT_MODEL;
    this.contextLen = opts?.contextLen ?? DEFAULT_CONTEXT;
    this.timeoutMs  = opts?.timeoutMs  ?? 120_000;
  }

  async complete(opts: {
    messages:   Array<{ role: string; content: string }>;
    sessionId?:  string;
    tools?:     Array<{
      name:        string;
      description: string;
      parameters:  Record<string, unknown>;
    }>;
  }): Promise<CompletionResult> {
    const { messages, sessionId, tools } = opts;

    const ollamaMessages: OllamaMessage[] = messages.map((m) => ({
      role:    (m.role === "system" || m.role === "user" || m.role === "assistant")
        ? m.role
        : "user",
      content: m.content,
    }));

    const body: Record<string, unknown> = {
      model:     this.model,
      messages:  ollamaMessages,
      stream:    false,
      options:   { num_ctx: this.contextLen },
    };

    if (tools && tools.length > 0) {
      body.tools = tools.map((t) => ({
        type: "function",
        function: {
          name:        t.name,
          description: t.description,
          parameters:  t.parameters,
        },
      }));
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const res = await fetch(`${this.baseUrl}/api/chat`, {
        method:  "POST",
        headers: { "Content-Type": "application/json" },
        body:    JSON.stringify(body),
        signal:  controller.signal,
      });

      clearTimeout(timer);

      if (!res.ok) {
        const text = await res.text().catch(() => "");
        throw new Error(`Ollama /api/chat returned ${res.status}: ${text}`);
      }

      const json = (await res.json()) as OllamaResponse;
      const assistantMsg = json.message;

      const toolCalls: ToolCall[] = (assistantMsg.tool_calls ?? []).map((tc, i) => ({
        id:          `ollama-tc-${Date.now()}-${i}`,
        sessionId:   sessionId ?? "",
        toolName:    tc.function.name,
        inputParams: tc.function.arguments,
        status:      "success",
        calledAt:    new Date(),
      }));

      return {
        message:   assistantMsg.content ?? "",
        toolCalls,
      };
    } catch (err) {
      clearTimeout(timer);
      if (err instanceof Error && err.name === "AbortError") {
        throw new Error(`Ollama request timed out after ${this.timeoutMs}ms`);
      }
      throw err;
    }
  }

  async *streamComplete(opts: {
    messages:  Array<{ role: string; content: string }>;
    sessionId?: string;
    onChunk?:  (token: string) => void;
  }): AsyncGenerator<{ message: string; done: boolean; toolCalls: ToolCall[] }> {
    const { messages, sessionId, onChunk } = opts;

    const ollamaMessages: OllamaMessage[] = messages.map((m) => ({
      role:    (m.role === "system" || m.role === "user" || m.role === "assistant")
        ? m.role
        : "user",
      content: m.content,
    }));

    const body: Record<string, unknown> = {
      model:    this.model,
      messages: ollamaMessages,
      stream:   true,
      options:  { num_ctx: this.contextLen },
    };

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const res = await fetch(`${this.baseUrl}/api/chat`, {
        method:  "POST",
        headers: { "Content-Type": "application/json" },
        body:    JSON.stringify(body),
        signal:  controller.signal,
      });

      clearTimeout(timer);

      if (!res.ok || !res.body) {
        const text = await res.text().catch(() => "");
        throw new Error(`Ollama streaming returned ${res.status}: ${text}`);
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer    = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";

        for (const line of lines) {
          if (!line.trim()) continue;
          try {
            const chunk = JSON.parse(line) as OllamaResponse;
            const token = chunk.message?.content ?? "";
            if (token) onChunk?.(token);

            if (chunk.done) {
              const toolCalls: ToolCall[] = (chunk.message?.tool_calls ?? []).map((tc, i) => ({
                id:          `ollama-tc-${Date.now()}-${i}`,
                sessionId:   sessionId ?? "",
                toolName:    tc.function.name,
                inputParams: tc.function.arguments,
                status:      "success",
                calledAt:    new Date(),
              }));

              yield { message: token, done: true, toolCalls };
              return;
            }

            yield { message: token, done: false, toolCalls: [] };
          } catch {
            // skip malformed SSE lines
          }
        }
      }
    } finally {
      clearTimeout(timer);
    }
  }
}
