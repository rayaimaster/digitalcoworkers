/**
 * Azure OpenAI Provider — streaming completions with function calling
 * + automatic Bedrock failover on 429/503/timeout.
 */
import type { ToolCall } from "@entclaw/types";
interface CompletionResult {
    message: string;
    toolCalls: ToolCall[];
}
export declare class AzureOpenAIProvider {
    #private;
    private endpoint;
    private deployment;
    private apiKey;
    private apiVersion;
    private timeoutMs;
    complete(opts: {
        task?: "triage" | "resolve" | "escalate";
        messages: Array<{
            role: string;
            content: string;
        }>;
        sessionId?: string;
        responseMode?: "text" | "structured_json";
    }): Promise<CompletionResult>;
    streamComplete(opts: {
        task?: "triage" | "resolve" | "escalate";
        messages: Array<{
            role: string;
            content: string;
        }>;
        sessionId?: string;
        onChunk?: (token: string) => void;
        responseMode?: "text" | "structured_json";
    }): Promise<CompletionResult>;
}
export {};
//# sourceMappingURL=azure-openai.d.ts.map