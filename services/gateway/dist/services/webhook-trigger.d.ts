/**
 * Webhook Trigger System
 *
 * Receives inbound webhooks from monitoring tools (PagerDuty, Datadog,
 * Splunk, and generic HTTP webhooks), validates signatures, parses event
 * types, and executes matching proactive rules.
 *
 * Routes:
 *   POST /api/v1/webhooks/pagerduty
 *   POST /api/v1/webhooks/datadog
 *   POST /api/v1/webhooks/generic
 */
import type { FastifyRequest } from "fastify";
import type pino from "pino";
export type WebhookProvider = "pagerduty" | "datadog" | "splunk" | "generic";
export interface PagerDutyWebhookPayload {
    events: Array<{
        id: string;
        event_type: string;
        incident: {
            id: string;
            title: string;
            urgency: "high" | "low";
            status: string;
            created_at: string;
            service: {
                id: string;
                name: string;
            };
        };
    }>;
}
export interface DatadogWebhookPayload {
    [key: string]: unknown;
}
export interface GenericWebhookPayload {
    source?: string;
    event?: string;
    severity?: string;
    message?: string;
    [key: string]: unknown;
}
export interface NormalisedAlert {
    provider: WebhookProvider;
    source: string;
    eventType: string;
    severity: "P0" | "P1" | "P2" | "P3";
    title: string;
    description: string;
    timestamp: string;
    rawPayload: Record<string, unknown>;
    tenantId?: string;
}
export interface RuleLookup {
    findRules(tenantId: string, source: string): Promise<ProactiveRuleRow[]>;
}
interface ProactiveRuleRow {
    id: string;
    tenant_id: string;
    channel: string;
    webhook_url: string;
    escalate_p1: boolean;
    kb_category?: string;
}
export declare class WebhookTriggerService {
    private readonly log;
    private readonly ruleLookup;
    private readonly alertHandler;
    private readonly pagerdutySecret;
    private readonly datadogSecret;
    constructor(deps: {
        log: pino.Logger;
        ruleLookup?: RuleLookup;
        alertHandler?: (alert: NormalisedAlert) => Promise<void>;
        pagerdutySecret?: string;
        datadogSecret?: string;
    });
    handlePagerDuty(req: FastifyRequest<{
        Body: PagerDutyWebhookPayload;
    }>, rawBody: string): Promise<{
        accepted: number;
        errors: string[];
    }>;
    handleDatadog(payload: DatadogWebhookPayload, rawBody: string): Promise<{
        accepted: boolean;
        error?: string;
    }>;
    handleGeneric(payload: GenericWebhookPayload, tenantId?: string): Promise<void>;
    private processAlert;
}
export {};
//# sourceMappingURL=webhook-trigger.d.ts.map