"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.WebhookTriggerService = void 0;
// ─── Signature validators ───────────────────────────────────
async function verifyPagerDutySignature(rawBody, signature, secret) {
    const { createHmac } = await import("crypto");
    const hmac = createHmac("sha256", secret)
        .update(rawBody)
        .digest("base64");
    return hmac === signature;
}
async function verifyDatadogSignature(rawBody, signature, secret) {
    const { createHmac } = await import("crypto");
    const expected = createHmac("sha256", secret)
        .update(rawBody)
        .digest("hex");
    return expected === signature;
}
// ─── Severity normaliser ─────────────────────────────────────
function normaliseSeverity(raw, provider) {
    const s = String(raw ?? "").toUpperCase();
    if (s === "P0" || s === "CRITICAL" || s === "HIGH" || s === "ERROR")
        return "P1";
    if (s === "P1" || s === "WARNING")
        return "P2";
    if (s === "P2" || s === "INFO")
        return "P3";
    if (s === "P3" || s === "LOW")
        return "P3";
    if (provider === "datadog") {
        if (s.includes("ALERT"))
            return "P1";
        if (s.includes("WARN"))
            return "P2";
    }
    return "P3";
}
// ─── Normalisers ─────────────────────────────────────────────
function normalisePagerDuty(event) {
    return {
        provider: "pagerduty",
        source: "pagerduty",
        eventType: event.event_type,
        severity: normaliseSeverity(event.incident.urgency, "pagerduty"),
        title: event.incident.title,
        description: `Incident ${event.incident.status} — Service: ${event.incident.service.name}`,
        timestamp: event.incident.created_at,
        rawPayload: event,
    };
}
function normaliseDatadog(payload) {
    return {
        provider: "datadog",
        source: "datadog",
        eventType: String(payload.alert_transition ?? "custom"),
        severity: normaliseSeverity(payload.alert_priority, "datadog"),
        title: String(payload.alert_title ?? payload.title ?? "Datadog Alert"),
        description: String(payload.alert_message ?? payload.body ?? ""),
        timestamp: String(payload.date ?? new Date().toISOString()),
        rawPayload: payload,
    };
}
function normaliseGeneric(payload) {
    return {
        provider: "generic",
        source: payload.source ?? "generic",
        eventType: String(payload.event ?? "custom"),
        severity: normaliseSeverity(payload.severity, "generic"),
        title: String(payload.message ?? payload.title ?? "Webhook Alert"),
        description: JSON.stringify(payload),
        timestamp: new Date().toISOString(),
        rawPayload: payload,
    };
}
// ─── Webhook Trigger Service ─────────────────────────────────
class WebhookTriggerService {
    log;
    ruleLookup;
    alertHandler;
    pagerdutySecret;
    datadogSecret;
    constructor(deps) {
        this.log = deps.log;
        this.ruleLookup = deps.ruleLookup ?? inMemoryRuleLookup;
        this.alertHandler = deps.alertHandler ?? (async () => { });
        this.pagerdutySecret = deps.pagerdutySecret ?? process.env["PAGERDUTY_WEBHOOK_SECRET"] ?? "";
        this.datadogSecret = deps.datadogSecret ?? process.env["DATADOG_WEBHOOK_SECRET"] ?? "";
    }
    async handlePagerDuty(req, rawBody) {
        const errors = [];
        if (this.pagerdutySecret) {
            const sig = req.headers["x-pagerduty-signature"];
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
            }
            catch (err) {
                errors.push(err instanceof Error ? err.message : String(err));
            }
        }
        return { accepted: events.length - errors.length, errors };
    }
    async handleDatadog(payload, rawBody) {
        if (this.datadogSecret) {
            const sig = payload["X-Datadog-Signature"]
                ?? payload["signature"];
            if (!sig || !(await verifyDatadogSignature(rawBody, sig, this.datadogSecret))) {
                this.log.warn("Datadog webhook signature mismatch");
                throw Object.assign(new Error("Invalid signature"), { statusCode: 401 });
            }
        }
        try {
            const alert = normaliseDatadog(payload);
            await this.processAlert(alert);
            return { accepted: true };
        }
        catch (err) {
            return { accepted: false, error: err instanceof Error ? err.message : String(err) };
        }
    }
    async handleGeneric(payload, tenantId) {
        const alert = normaliseGeneric(payload);
        if (tenantId)
            alert.tenantId = tenantId;
        await this.processAlert(alert);
    }
    async processAlert(alert) {
        const tenantId = alert.tenantId ?? "default";
        const rules = await this.ruleLookup.findRules(tenantId, alert.source);
        this.log.info({ provider: alert.provider, eventType: alert.eventType, ruleCount: rules.length }, "WebhookTrigger processing alert");
        for (const rule of rules) {
            try {
                await this.alertHandler({
                    ...alert,
                    rawPayload: {
                        ...alert.rawPayload,
                        channel: rule.channel,
                        webhookUrl: rule.webhook_url,
                        ruleId: rule.id,
                    },
                });
            }
            catch (err) {
                this.log.error({ err, ruleId: rule.id }, "Rule action failed");
            }
        }
    }
}
exports.WebhookTriggerService = WebhookTriggerService;
// ─── In-memory fallback rule lookup ─────────────────────────
const inMemoryRuleLookup = {
    async findRules() {
        return [];
    },
};
//# sourceMappingURL=webhook-trigger.js.map