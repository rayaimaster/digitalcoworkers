/**
 * Triage Agent — classifies IT requests by intent and assigns priority
 */
import type pino from "pino";
import type { NATSBus } from "../services/nats-bus.js";
import type { ModelRouter } from "../providers/model-router.js";
import type { ToolRegistry } from "../tools/registry.js";
interface TriageResult {
    category: string;
    priority: 1 | 2 | 3 | 4;
    routing: "resolve" | "escalate";
    confidence: number;
}
export declare class TriageAgent {
    private router;
    private log;
    constructor(_deps: {
        nats: NATSBus;
        modelRouter: ModelRouter;
        tools: ToolRegistry;
        log: pino.Logger;
    });
    classify(opts: {
        sessionId: string;
        text: string;
    }): Promise<TriageResult>;
}
export {};
//# sourceMappingURL=triage-agent.d.ts.map