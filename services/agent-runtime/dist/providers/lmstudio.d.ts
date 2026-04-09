/**
 * LM Studio Provider — OpenAI-compatible inference via a local LM Studio server
 *
 * LM Studio exposes an OpenAI-style Chat Completions API, typically on
 * http://localhost:1234/v1/chat/completions.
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
export declare class LMStudioProvider {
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
}
export {};
//# sourceMappingURL=lmstudio.d.ts.map