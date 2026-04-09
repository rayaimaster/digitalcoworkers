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

// ─── Raw payload shapes ─────────────────────────────────────

export interface PagerDutyWebhookPayload {
  events: Array<{
    id:         string;
    event_type: string;
    incident: {
      id:         string;
      title:      string;
      urgency:    "high" | "low";
      status:     string;
      created_at: string;
      service:    { id: string; name: string };
    };
  }>;
}

export interface DatadogWebhookPayload {
  [key: string]: unknown;
}

export interface GenericWebhookPayload {
  source?:  string;
  event?:   string;
  severity?: string;
  message?:  string;
  [key: string]: unknown;
}

// ─── Normalised alert shape ─────────────────────────────────

export interface NormalisedAlert {
  provider:   WebhookProvider;
  source:     string;
  eventType:  string;
  severity:   "P0" | "P1" | "P2" | "P3";
  title:      string;
  description: string;
  timestamp:  string;
  rawPayload: Record<string, unknown>;
  tenantId?:  string;
}

// ─── Signature validators ───────────────────────────────────

async function verifyPagerDutySignature(
  rawBody:  string,
  signature: string,
  secret:    string,
): Promise<boolean> {
  const { createHmac } = await import("crypto");
  const hmac = createHmac("sha256", secret)
    .update(rawBody)
    .digest("base64");
  return hmac === signature;
}

async function verifyDatadogSignature(
  rawBody:  string,
  signature: string,
  secret:    string,
): Promise<boolean> {
  const { createHmac } = await import("crypto");
  const expected = createHmac("sha256", secret)
    .update(rawBody)
    .digest("hex");
  return expected === signature;
}

// ─── Severity normaliser ─────────────────────────────────────

function normaliseSeverity(raw: unknown, provider: WebhookProvider): NormalisedAlert["severity"] {
  const s = String(raw ?? "").toUpperCase();
  if (s === "P0" || s === "CRITICAL" || s === "HIGH" || s === "ERROR") return "P1";
  if (s === "P1" || s === "WARNING") return "P2";
  if (s === "P2" || s === "INFO") return "P3";
  if (s === "P3" || s === "LOW") return "P3";
  if (provider === "datadog") {
    if (s.includes("ALERT")) return "P1";
    if (s.includes("WARN")) return "P2";
  }
  return "P3";
}

// ─── Normalisers ─────────────────────────────────────────────

function normalisePagerDuty(
  event: PagerDutyWebhookPayload["events"][number],
): NormalisedAlert {
  return {
    provider:    "pagerduty",
    source:      "pagerduty",
    eventType:   event.event_type,
    severity:    normaliseSeverity(event.incident.urgency, "pagerduty"),
    title:       event.incident.title,
    description: `Incident ${event.incident.status} — Service: ${event.incident.service.name}`,
    timestamp:   event.incident.created_at,
    rawPayload:  event as unknown as Record<string, unknown>,
  };
}

function normaliseDatadog(payload: Record<string, unknown>): NormalisedAlert {
  return {
    provider:    "datadog",
    source:      "datadog",
    eventType:   String(payload.alert_transition ?? "custom"),
    severity:    normaliseSeverity(payload.alert_priority, "datadog"),
    title:       String(payload.alert_title ?? payload.title ?? "Datadog Alert"),
    description: String(payload.alert_message ?? payload.body ?? ""),
    timestamp:   String(payload.date ?? new Date().toISOString()),
    rawPayload:  payload,
  };
}

function normaliseGeneric(payload: GenericWebhookPayload): NormalisedAlert {
  return {
    provider:    "generic",
    source:      payload.source ?? "generic",
    eventType:   String(payload.event ?? "custom"),
    severity:    normaliseSeverity(payload.severity, "generic"),
    title:       String(payload.message ?? payload.title ?? "Webhook Alert"),
    description: JSON.stringify(payload),
    timestamp:   new Date().toISOString(),
    rawPayload:  payload as Record<string, unknown>,
  };
}

// ─── Rule lookup interface ───────────────────────────────────

export interface RuleLookup {
  findRules(tenantId: string, source: string): Promise<ProactiveRuleRow[]>;
}

interface ProactiveRuleRow {
  id:          string;
  tenant_id:   string;
  channel:     string;
  webhook_url: string;
  escalate_p1: boolean;
  kb_category?: string;
}

// ─── Webhook Trigger Service ─────────────────────────────────

export class WebhookTriggerService {
  private readonly log:            pino.Logger;
  private readonly ruleLookup:    RuleLookup;
  private readonly alertHandler:  (alert: NormalisedAlert) => Promise<void>;
  private readonly pagerdutySecret: string;
  private readonly datadogSecret:   string;

  constructor(deps: {
    log:               pino.Logger;
    ruleLookup?:        RuleLookup;
    alertHandler?:      (alert: NormalisedAlert) => Promise<void>;
    pagerdutySecret?:   string;
    datadogSecret?:     string;
  }) {
    this.log              = deps.log;
    this.ruleLookup       = deps.ruleLookup ?? inMemoryRuleLookup;
    this.alertHandler     = deps.alertHandler ?? (async () => {});
    this.pagerdutySecret  = deps.pagerdutySecret ?? process.env["PAGERDUTY_WEBHOOK_SECRET"] ?? "";
    this.datadogSecret    = deps.datadogSecret   ?? process.env["DATADOG_WEBHOOK_SECRET"]   ?? "";
  }

  async handlePagerDuty(
    req: FastifyRequest<{ Body: PagerDutyWebhookPayload }>,
    rawBody: string,
  ): Promise<{ accepted: number; errors: string[] }> {
    const errors: string[] = [];

    if (this.pagerdutySecret) {
      const sig = req.headers["x-pagerduty-signature"] as string | undefined;
      if (!sig || !(await verifyPagerDutySignature(rawBody, sig, this.pagerdutySecret))) {
        this.log.warn("PagerDuty webhook signature mismatch");
        throw Object.assign(new Error("Invalid signature"), { statusCode: 401 });
      }
    }

    const events = req.body.events ?? [];
    for (const event of events) {
      try {
        const alert = normalisePagerDuty(event);
        await this.processAlert(alert);
      } catch (err) {
        errors.push(err instanceof Error ? err.message : String(err));
      }
    }

    return { accepted: events.length - errors.length, errors };
  }

  async handleDatadog(
    payload: DatadogWebhookPayload,
    rawBody:  string,
  ): Promise<{ accepted: boolean; error?: string }> {
    if (this.datadogSecret) {
      const sig = (payload as Record<string, string>)["X-Datadog-Signature"]
        ?? (payload as Record<string, string>)["signature"];
      if (!sig || !(await verifyDatadogSignature(rawBody, sig, this.datadogSecret))) {
        this.log.warn("Datadog webhook signature mismatch");
        throw Object.assign(new Error("Invalid signature"), { statusCode: 401 });
      }
    }

    try {
      const alert = normaliseDatadog(payload as Record<string, unknown>);
      await this.processAlert(alert);
      return { accepted: true };
    } catch (err) {
      return { accepted: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  async handleGeneric(
    payload: GenericWebhookPayload,
    tenantId?: string,
  ): Promise<void> {
    const alert = normaliseGeneric(payload);
    if (tenantId) alert.tenantId = tenantId;
    await this.processAlert(alert);
  }

  private async processAlert(alert: NormalisedAlert): Promise<void> {
    const tenantId = alert.tenantId ?? "default";
    const rules    = await this.ruleLookup.findRules(tenantId, alert.source);

    this.log.info(
      { provider: alert.provider, eventType: alert.eventType, ruleCount: rules.length },
      "WebhookTrigger processing alert",
    );

    for (const rule of rules) {
      try {
        await this.alertHandler({
          ...alert,
          rawPayload: {
            ...alert.rawPayload,
            channel:    rule.channel,
            webhookUrl: rule.webhook_url,
            ruleId:     rule.id,
          },
        });
      } catch (err) {
        this.log.error({ err, ruleId: rule.id }, "Rule action failed");
      }
    }
  }
}

// ─── In-memory fallback rule lookup ─────────────────────────

const inMemoryRuleLookup: RuleLookup = {
  async findRules(): Promise<ProactiveRuleRow[]> {
    return [];
  },
};
