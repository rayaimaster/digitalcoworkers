/**
 * vLLM Provider — OpenAI-compatible inference via a self-hosted vLLM server
 *
 * vLLM exposes the OpenAI Chat Completions API at /v1/chat/completions.
 * Streaming is supported by passing stream: true.
 */
import type { ToolCall } from "@entclaw/types";
interface CompletionResult {
    message: string;
    toolCalls: ToolCall[];
    usage?: {
        promptTokens: number;
        completionTokens: number;
        totalTokens: number;
    };
}
export declare class VLLMProvider {
    private readonly baseUrl;
    private readonly model;
    private readonly timeoutMs;
    constructor(opts?: {
        baseUrl?: string;
        model?: string;
        timeoutMs?: number;
    });
    private openAIMessages;
    complete(opts: {
        messages: Array<{
            role: string;
            content: string;
        }>;
        sessionId?: string;
        tools?: Array<{
            name: string;
            description: string;
            inputSchema: Record<string, unknown>;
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
//# sourceMappingURL=vllm.d.ts.map