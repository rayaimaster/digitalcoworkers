/**
 * LM Studio Provider — OpenAI-compatible inference via a local LM Studio server
 *
 * LM Studio exposes an OpenAI-style Chat Completions API, typically on
 * http://localhost:1234/v1/chat/completions.
 */
import type { ToolCall } from "@entclaw/types";

const DEFAULT_BASE_URL = "http://localhost:1234";
const DEFAULT_MODEL = "local-model";

interface CompletionResult {
  message: string;
  toolCalls: ToolCall[];
  usage?: { promptTokens: number; completionTokens: number; totalTokens: number };
}

function parseToolArguments(raw: string) {
  try {
    return JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return {} as Record<string, unknown>;
  }
}

export class LMStudioProvider {
  private readonly baseUrl: string;
  private readonly model: string;
  private readonly timeoutMs: number;

  constructor(opts?: {
    baseUrl?: string;
    model?: string;
    timeoutMs?: number;
  }) {
    this.baseUrl = opts?.baseUrl ?? process.env["LMSTUDIO_BASE_URL"] ?? DEFAULT_BASE_URL;
    this.model = opts?.model ?? process.env["LMSTUDIO_MODEL"] ?? DEFAULT_MODEL;
    this.timeoutMs = opts?.timeoutMs ?? 120_000;
  }

  private openAIMessages(messages: Array<{ role: string; content: string }>) {
    return messages.map((message) => ({
      role: (message.role === "system" || message.role === "user" || message.role === "assistant")
        ? message.role
        : "user",
      content: message.content,
    }));
  }

  async complete(opts: {
    messages: Array<{ role: string; content: string }>;
    sessionId?: string;
    tools?: Array<{
      name: string;
      description: string;
      inputSchema: Record<string, unknown>;
    }>;
  }): Promise<CompletionResult> {
    const { messages, sessionId, tools } = opts;

    const body: Record<string, unknown> = {
      model: this.model,
      messages: this.openAIMessages(messages),
      stream: false,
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
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const res = await fetch(`${this.baseUrl}/v1/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(process.env["LMSTUDIO_API_KEY"]
            ? { Authorization: `Bearer ${process.env["LMSTUDIO_API_KEY"]}` }
            : {}),
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });

      clearTimeout(timer);

      if (!res.ok) {
        const text = await res.text().catch(() => "");
        throw new Error(`LM Studio /v1/chat/completions returned ${res.status}: ${text}`);
      }

      const json = (await res.json()) as {
        choices: Array<{
          message: {
            role: string;
            content: string;
            tool_calls?: Array<{
              id: string;
              type: string;
              function: { name: string; arguments: string };
            }>;
          };
        }>;
        usage?: { prompt_tokens: number; completion_tokens: number; total_tokens: number };
      };

      const choice = json.choices[0];
      const assistant = choice?.message;
      const toolCalls: ToolCall[] = (assistant?.tool_calls ?? []).map((toolCall, index) => ({
        id: `lmstudio-tc-${Date.now()}-${index}`,
        sessionId: sessionId ?? "",
        toolName: toolCall.function.name,
        inputParams: parseToolArguments(toolCall.function.arguments),
        status: "success",
        calledAt: new Date(),
      }));

      return {
        message: assistant?.content ?? "",
        toolCalls,
        usage: json.usage
          ? {
              promptTokens: json.usage.prompt_tokens,
              completionTokens: json.usage.completion_tokens,
              totalTokens: json.usage.total_tokens,
            }
          : undefined,
      };
    } catch (err) {
      clearTimeout(timer);
      if (err instanceof Error && err.name === "AbortError") {
        throw new Error(`LM Studio request timed out after ${this.timeoutMs}ms`);
      }
      throw err;
    }
  }
}
