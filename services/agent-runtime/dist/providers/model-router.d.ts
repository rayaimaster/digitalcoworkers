/**
 * ModelRouter — routes LLM requests with circuit breaker
 *
 * triage  → GPT-4o-mini (fast, cheap)
 * resolve  → GPT-4o       (high quality)
 * escalate → Claude      (knows its limits)
 *
 * Circuit breaker: trips after 3 consecutive failures, cool-down 60s.
 */
import type pino from "pino";
import type { ToolExecutionPolicy } from "@entclaw/types";
interface CompletionRequest {
    task: "triage" | "resolve" | "escalate";
    messages: Array<{
        role: string;
        content: string;
    }>;
    sessionId?: string;
    modelProvider?: string;
    modelName?: string;
    fallbackChain?: string[];
    responseMode?: "text" | "structured_json";
    tools?: Array<{
        name: string;
        description: string;
        inputSchema: Record<string, unknown>;
        policy: ToolExecutionPolicy;
    }>;
}
interface CompletionResponse {
    message: string;
    toolCalls: Array<{
        name: string;
        args: Record<string, unknown>;
    }>;
}
export declare class ModelRouter {
    #private;
    private azure;
    private bedrock;
    private ollama;
    private vllm;
    private lmstudio;
    private log;
    private circuit;
    private readonly TRIP_THRESHOLD;
    private readonly COOLDOWN_MS;
    constructor(_cfg: Record<string, unknown>, log: pino.Logger);
    complete(req: CompletionRequest): Promise<CompletionResponse>;
}
export {};
//# sourceMappingURL=model-router.d.ts.map