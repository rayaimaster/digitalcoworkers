/**
 * vLLM Provider — OpenAI-compatible inference via a self-hosted vLLM server
 *
 * vLLM exposes the OpenAI Chat Completions API at /v1/chat/completions.
 * Streaming is supported by passing stream: true.
 */
import type { ToolCall } from "@entclaw/types";

const DEFAULT_BASE_URL = "http://localhost:8000";

interface CompletionResult {
  message:   string;
  toolCalls: ToolCall[];
  usage?:    { promptTokens: number; completionTokens: number; totalTokens: number };
}

export class VLLMProvider {
  private readonly baseUrl:  string;
  private readonly model:    string;
  private readonly timeoutMs: number;

  constructor(opts?: {
    baseUrl?:  string;
    model?:    string;
    timeoutMs?: number;
  }) {
    this.baseUrl   = opts?.baseUrl   ?? process.env["VLLM_BASE_URL"]  ?? DEFAULT_BASE_URL;
    this.model     = opts?.model     ?? process.env["VLLM_MODEL"]      ?? "meta-llama/Llama-3.2-3B-Instruct";
    this.timeoutMs = opts?.timeoutMs ?? 120_000;
  }

  private openAIMessages(
    messages: Array<{ role: string; content: string }>,
  ): Array<{ role: string; content: string }> {
    return messages.map((m) => ({
      role:    (m.role === "system" || m.role === "user" || m.role === "assistant")
        ? m.role
        : "user",
      content: m.content,
    }));
  }

  async complete(opts: {
    messages:  Array<{ role: string; content: string }>;
    sessionId?: string;
    tools?: Array<{
      name: string;
      description: string;
      inputSchema: Record<string, unknown>;
    }>;
  }): Promise<CompletionResult> {
    const { messages, sessionId, tools } = opts;

    const body: Record<string, unknown> = {
      model:   this.model,
      messages: this.openAIMessages(messages),
      stream:  false,
    };

    if (tools?.length) {
      body.tools = tools.map((tool) => ({
        type: "function",
        function: {
          name: tool.name,
          description: tool.description,
          parameters: tool.inputSchema,
        },
      }));
    }

    const controller = new AbortController();
    const timer      = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const res = await fetch(`${this.baseUrl}/v1/chat/completions`, {
        method:  "POST",
        headers: {
          "Content-Type":  "application/json",
          // vLLM does not require an API key by default; allow passing one via env
          ...(process.env["VLLM_API_KEY"]
            ? { Authorization: `Bearer ${process.env["VLLM_API_KEY"]}` }
            : {}),
        },
        body:    JSON.stringify(body),
        signal:  controller.signal,
      });

      clearTimeout(timer);

      if (!res.ok) {
        const text = await res.text().catch(() => "");
        throw new Error(`vLLM /v1/chat/completions returned ${res.status}: ${text}`);
      }

      const json = (await res.json()) as {
        choices: Array<{
          message: {
            role:    string;
            content: string;
            tool_calls?: Array<{
              id:       string;
              type:     string;
              function: { name: string; arguments: string };
            }>;
          };
        }>;
        usage?: { prompt_tokens: number; completion_tokens: number; total_tokens: number };
      };

      const choice    = json.choices[0];
      const assistant = choice?.message;

      const toolCalls: ToolCall[] = (assistant?.tool_calls ?? []).map((tc, i) => ({
        id:          `vllm-tc-${Date.now()}-${i}`,
        sessionId:   sessionId ?? "",
        toolName:    tc.function.name,
        inputParams: (() => {
          try { return JSON.parse(tc.function.arguments) as Record<string, unknown>; }
          catch { return {} as Record<string, unknown>; }
        })(),
        status:   "success",
        calledAt: new Date(),
      }));

      return {
        message: assistant?.content ?? "",
        toolCalls,
        usage: json.usage
          ? {
              promptTokens:     json.usage.prompt_tokens,
              completionTokens: json.usage.completion_tokens,
              totalTokens:      json.usage.total_tokens,
            }
          : undefined,
      };
    } catch (err) {
      clearTimeout(timer);
      if (err instanceof Error && err.name === "AbortError") {
        throw new Error(`vLLM request timed out after ${this.timeoutMs}ms`);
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

    const body: Record<string, unknown> = {
      model:    this.model,
      messages: this.openAIMessages(messages),
      stream:   true,
    };

    const controller = new AbortController();
    const timer      = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const res = await fetch(`${this.baseUrl}/v1/chat/completions`, {
        method:  "POST",
        headers: {
          "Content-Type": "application/json",
          ...(process.env["VLLM_API_KEY"]
            ? { Authorization: `Bearer ${process.env["VLLM_API_KEY"]}` }
            : {}),
        },
        body:    JSON.stringify(body),
        signal:  controller.signal,
      });

      clearTimeout(timer);

      if (!res.ok || !res.body) {
        const text = await res.text().catch(() => "");
        throw new Error(`vLLM streaming returned ${res.status}: ${text}`);
      }

      const reader  = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer     = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";

        for (const line of lines) {
          if (!line.trim() || !line.startsWith("data: ")) continue;
          const data = line.slice(6).trim();
          if (data === "[DONE]") {
            yield { message: "", done: true, toolCalls: [] };
            return;
          }
          try {
            const chunk = JSON.parse(data) as {
              choices: Array<{
                delta?: { content?: string; tool_calls?: Array<{
                  index: number;
                  id:    string;
                  type:  string;
                  function: { name: string; arguments: string };
                }> };
                finish_reason?: string;
              }>;
            };
            const delta = chunk.choices[0]?.delta;
            if (delta?.content) onChunk?.(delta.content);

            if (chunk.choices[0]?.finish_reason) {
              const tcs: ToolCall[] = (delta?.tool_calls ?? []).map((tc, i) => ({
                id:          `vllm-tc-${Date.now()}-${i}`,
                sessionId:   sessionId ?? "",
                toolName:    tc.function.name,
                inputParams: (() => {
                  try { return JSON.parse(tc.function.arguments) as Record<string, unknown>; }
                  catch { return {} as Record<string, unknown>; }
                })(),
                status:   "success",
                calledAt: new Date(),
              }));
              yield { message: (delta?.content ?? ""), done: true, toolCalls: tcs };
              return;
            }

            yield { message: delta?.content ?? "", done: false, toolCalls: [] };
          } catch {
            // skip malformed lines
          }
        }
      }
    } finally {
      clearTimeout(timer);
    }
  }
}
