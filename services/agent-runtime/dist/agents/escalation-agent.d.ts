/**
 * Escalation Agent — creates tickets and pages on-call for P1/P2 issues
 */
import type pino from "pino";
import type { NATSBus } from "../services/nats-bus.js";
import type { ModelRouter } from "../providers/model-router.js";
import type { ToolRegistry } from "../tools/registry.js";
import type { ManagedAgentConfig } from "@entclaw/types";
export declare class EscalationAgent {
    private tools;
    private log;
    constructor(_deps: {
        nats: NATSBus;
        modelRouter: ModelRouter;
        tools: ToolRegistry;
        log: pino.Logger;
    });
    run(opts: {
        sessionId: string;
        tenantId: string;
        userId: string;
        text: string;
        triageResult: {
            category: string;
            priority: 1 | 2 | 3 | 4;
        };
        config?: ManagedAgentConfig;
    }): Promise<void>;
}
//# sourceMappingURL=escalation-agent.d.ts.map