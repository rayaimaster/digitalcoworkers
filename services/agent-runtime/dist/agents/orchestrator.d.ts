/**
 * Agent Orchestrator — declarative multi-agent runtime for triage, resolver, and escalation.
 */
import type pino from "pino";
import type { DatabaseService } from "@entclaw/db";
import type { InboundEnvelope } from "@entclaw/types";
import type { NATSBus } from "../services/nats-bus.js";
import type { ModelRouter } from "../providers/model-router.js";
import type { ToolRegistry } from "../tools/registry.js";
import type { AgentConfigStore } from "../services/agent-config-store.js";
import type { ModelRoutingService } from "../services/model-routing.js";
export declare class AgentOrchestrator {
    #private;
    private readonly loop;
    private readonly configStore;
    private readonly modelRouting;
    private readonly nats;
    private readonly log;
    private readonly db?;
    private readonly tools;
    constructor(deps: {
        nats: NATSBus;
        modelRouter: ModelRouter;
        tools: ToolRegistry;
        log: pino.Logger;
        configStore: AgentConfigStore;
        modelRouting: ModelRoutingService;
        db?: DatabaseService;
    });
    run(opts: {
        sessionId: string;
        envelope: InboundEnvelope;
    }): Promise<void>;
    resumeApprovedTool(opts: {
        sessionId: string;
        payload?: Record<string, unknown>;
    }): Promise<void>;
}
//# sourceMappingURL=orchestrator.d.ts.map