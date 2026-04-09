/**
 * Ollama Provider — local LLM inference via Ollama REST API
 *
 * Connects to a self-hosted Ollama server (no API key required).
 * Supports streaming via SSE and tool calling (function calling) when enabled.
 */
import type { ToolCall } from "@entclaw/types";
interface CompletionResult {
    message: string;
    toolCalls: ToolCall[];
}
export declare class OllamaProvider {
    private readonly baseUrl;
    private readonly model;
    private readonly contextLen;
    private readonly timeoutMs;
    constructor(opts?: {
        baseUrl?: string;
        model?: string;
        contextLen?: number;
        timeoutMs?: number;
    });
    complete(opts: {
        messages: Array<{
            role: string;
            content: string;
        }>;
        sessionId?: string;
        tools?: Array<{
            name: string;
            description: string;
            parameters: Record<string, unknown>;
        }>;
    }): Promise<CompletionResult>;
    streamComplete(opts: {
        messages: Array<{
            role: string;
            content: string;
        }>;
        sessionId?: string;
        onChunk?: (token: string) => void;
    }): AsyncGenerator<{
        message: string;
        done: boolean;
        toolCalls: ToolCall[];
    }>;
}
export {};
//# sourceMappingURL=ollama.d.ts.map