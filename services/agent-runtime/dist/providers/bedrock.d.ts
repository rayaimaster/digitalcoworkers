/**
 * AWS Bedrock Provider — Claude 3.5 Sonnet via @aws-sdk/client-bedrock-runtime
 *
 * Failover target when Azure OpenAI is unavailable.
 */
import type { ToolCall } from "@entclaw/types";
interface CompletionResult {
    message: string;
    toolCalls: ToolCall[];
}
export declare class BedrockProvider {
    private region;
    complete(opts: {
        task?: "triage" | "resolve" | "escalate";
        messages: Array<{
            role: string;
            content: string;
        }>;
        sessionId?: string;
    }): Promise<CompletionResult>;
}
export {};
//# sourceMappingURL=bedrock.d.ts.map