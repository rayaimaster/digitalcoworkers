/**
 * Resolver Agent — KB-grounded IT issue resolution
 */
import type pino from "pino";
import type { NATSBus } from "../services/nats-bus.js";
import type { ModelRouter } from "../providers/model-router.js";
import type { ToolRegistry } from "../tools/registry.js";
export declare class ResolverAgent {
    private router;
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
        text: string;
        triageResult: {
            category: string;
            priority: number;
        };
    }): Promise<void>;
}
//# sourceMappingURL=resolver-agent.d.ts.map