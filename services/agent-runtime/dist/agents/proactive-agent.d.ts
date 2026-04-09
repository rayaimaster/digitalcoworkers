/**
 * Proactive Monitoring Agent
 *
 * Background agent that subscribes to infrastructure alert streams
 * (NATS: infra.alerts, pagerduty.incident) and proactively notifies
 * affected Teams/Slack channels with human-readable summaries.
 *
 * Dev mode: falls back to a setInterval poller if NATS is unavailable.
 *
 * Escalation: P1/P0 alerts are forwarded to PagerDuty immediately.
 */
import type pino from "pino";
import type { NATSBus } from "../services/nats-bus.js";
import { ModelRouter } from "../providers/model-router.js";
interface InfraAlert {
    id?: string;
    source: string;
    severity: "P0" | "P1" | "P2" | "P3";
    affectedSystem: string;
    summary: string;
    description?: string;
    timestamp?: string;
    rawPayload?: Record<string, unknown>;
}
interface ProactiveRule {
    id: string;
    tenantId: string;
    alertSource: string;
    alertSeverity?: "P0" | "P1" | "P2" | "P3";
    channel: "teams" | "slack";
    webhookUrl: string;
    notifyRoles?: string[];
    escalateP1?: boolean;
    kbCategory?: string;
}
export declare class ProactiveAgent {
    private readonly log;
    private readonly nats;
    private readonly modelRouter;
    private readonly webhookSend;
    private readonly pagerdutyPage?;
    private readonly kbSearch?;
    private stopped;
    private pollTimer;
    private readonly rules;
    constructor(deps: {
        log: pino.Logger;
        nats?: NATSBus;
        modelRouter: ModelRouter;
        webhookSend?: (url: string, body: unknown) => Promise<string>;
        pagerdutyPage?: (summary: string, severity: "P1" | "P0") => Promise<void>;
        kbSearch?: (tenantId: string, query: string) => Promise<string[]>;
        rules?: ProactiveRule[];
    });
    start(): Promise<void>;
    stop(): void;
    private startNatsSubscriptions;
    private startPolling;
    handleAlert(alert: InfraAlert): Promise<void>;
    private notifyChannel;
    private severityColor;
    private severityLevel;
    private fetchKBGuidance;
    private logProactiveNotification;
}
export {};
//# sourceMappingURL=proactive-agent.d.ts.map