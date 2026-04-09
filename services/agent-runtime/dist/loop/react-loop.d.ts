/**
 * ReAct Loop — Reason + Act + Observe
 *
 * Iterative tool-calling loop with loop detection and hard circuit breaker.
 * Supports resuming from an approval-gated tool call without restarting the
 * entire agent turn from scratch.
 */
import type { NATSBus } from "../services/nats-bus.js";
import type { ModelRouter } from "../providers/model-router.js";
import type { ToolRegistry } from "../tools/registry.js";
import type pino from "pino";
import type { ChannelId, ManagedAgentConfig, UserIdentity } from "@entclaw/types";
import type { AgentRunOutcome, AgentTask, ConversationHistoryItem, ReActLoopStateSnapshot } from "../agents/definitions.js";
interface LoopConfig {
    genericRepeatThreshold: number;
    pingPongCycles: number;
    noProgressThreshold: number;
    globalCircuitBreaker: number;
    maxIterations: number;
}
interface LoopEnvelope {
    content?: {
        text?: string;
    };
    tenantId?: string;
    channelId?: ChannelId;
    identity?: UserIdentity;
}
export declare class ReActLoop {
    #private;
    private nats;
    private modelRouter;
    private tools;
    private log;
    private cfg;
    constructor(deps: {
        nats: NATSBus;
        modelRouter: ModelRouter;
        tools: ToolRegistry;
        log: pino.Logger;
    }, cfg?: Partial<LoopConfig>);
    run(opts: {
        sessionId: string;
        envelope: LoopEnvelope;
        agentTask?: AgentTask;
        agentConfig?: ManagedAgentConfig;
        context?: Record<string, unknown>;
        responseMode?: "text" | "structured_json";
        emitEvents?: boolean;
    }): Promise<AgentRunOutcome>;
    resumeAfterApproval(opts: {
        sessionId: string;
        envelope: LoopEnvelope;
        agentTask: AgentTask;
        agentConfig: ManagedAgentConfig;
        context?: Record<string, unknown>;
        responseMode: "text" | "structured_json";
        emitEvents?: boolean;
        history: ConversationHistoryItem[];
        loopState: ReActLoopStateSnapshot;
        approvedTool: {
            name: string;
            args: Record<string, unknown>;
        };
    }): Promise<AgentRunOutcome>;
}
export {};
//# sourceMappingURL=react-loop.d.ts.map