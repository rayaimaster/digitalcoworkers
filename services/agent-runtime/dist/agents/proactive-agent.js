"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ProactiveAgent = void 0;
const PROACTIVE_ENABLED = process.env["PROACTIVE_ENABLED"] === "true";
const POLL_INTERVAL_MS = Number(process.env["PROACTIVE_POLL_MS"] ?? 60_000);
// ─── Proactive Agent ─────────────────────────────────────────
class ProactiveAgent {
    log;
    nats;
    modelRouter;
    webhookSend;
    pagerdutyPage;
    kbSearch;
    stopped = false;
    pollTimer = null;
    rules = new Map();
    constructor(deps) {
        this.log = deps.log;
        this.nats = deps.nats ?? null;
        this.modelRouter = deps.modelRouter;
        this.webhookSend = deps.webhookSend ?? defaultWebhookSend;
        this.pagerdutyPage = deps.pagerdutyPage;
        this.kbSearch = deps.kbSearch;
        if (deps.rules) {
            for (const rule of deps.rules) {
                const list = this.rules.get(rule.tenantId) ?? [];
                list.push(rule);
                this.rules.set(rule.tenantId, list);
            }
        }
    }
    async start() {
        if (!PROACTIVE_ENABLED) {
            this.log.info("ProactiveAgent disabled (PROACTIVE_ENABLED != true)");
            return;
        }
        if (this.nats) {
            await this.startNatsSubscriptions();
        }
        else {
            this.log.warn("ProactiveAgent: NATS unavailable — using dev-mode polling");
            this.startPolling();
        }
    }
    stop() {
        this.stopped = true;
        if (this.pollTimer) {
            clearInterval(this.pollTimer);
            this.pollTimer = null;
        }
    }
    // ── NATS subscriptions ─────────────────────────────────────
    async startNatsSubscriptions() {
        if (!this.nats)
            return;
        await this.nats.subscribe("infra.alerts", async (alert) => {
            await this.handleAlert(alert);
        });
        await this.nats.subscribe("pagerduty.incident", async (payload) => {
            const incident = payload.incident;
            const alert = {
                id: incident.id,
                source: "pagerduty",
                severity: incident.urgency === "high" ? "P1" : "P3",
                affectedSystem: incident.service.name,
                summary: incident.title,
                timestamp: incident.created_at,
            };
            await this.handleAlert(alert);
        });
        this.log.info("ProactiveAgent NATS subscriptions active (infra.alerts, pagerduty.incident)");
    }
    // ── Dev-mode polling ──────────────────────────────────────
    startPolling() {
        this.pollTimer = setInterval(async () => {
            if (this.stopped)
                return;
            try {
                this.log.debug("ProactiveAgent poll tick");
                // In dev mode, no external source to poll — subclasses or integration tests
                // can call handleAlert() directly.
            }
            catch (err) {
                this.log.error({ err }, "ProactiveAgent poll error");
            }
        }, POLL_INTERVAL_MS);
    }
    // ── Alert handling ────────────────────────────────────────
    async handleAlert(alert) {
        this.log.info({ alertId: alert.id, severity: alert.severity, system: alert.affectedSystem }, "ProactiveAgent received alert");
        const tenantId = alert.rawPayload?.["tenantId"] ?? "default";
        const rules = this.rules.get(tenantId) ?? [];
        // Escalate P1/P0 immediately
        if (this.severityLevel(alert.severity) <= 1 && this.pagerdutyPage) {
            try {
                await this.pagerdutyPage(`[Auto-Escalated] ${alert.affectedSystem}: ${alert.summary}`, alert.severity);
                this.log.info({ alertId: alert.id }, "P1/P0 alert escalated to PagerDuty");
            }
            catch (err) {
                this.log.error({ err, alertId: alert.id }, "PagerDuty escalation failed");
            }
        }
        // Generate human-readable summary
        let summary = alert.summary;
        try {
            const kbGuidance = await this.fetchKBGuidance(tenantId, alert.affectedSystem);
            const llmResponse = await this.modelRouter.complete({
                task: "resolve",
                messages: [
                    {
                        role: "system",
                        content: `You are an IT incident summarizer. Given the alert below, produce a concise 2–3 sentence summary with recommended first actions. Format as plain text, no markdown.`,
                    },
                    {
                        role: "user",
                        content: JSON.stringify({ alert, kbGuidance }),
                    },
                ],
            });
            summary = llmResponse.message;
        }
        catch (err) {
            this.log.warn({ err }, "ModelRouter summary generation failed — using raw alert");
        }
        // Match and execute rules
        for (const rule of rules) {
            if (rule.alertSource !== "*" && rule.alertSource !== alert.source)
                continue;
            if (rule.alertSeverity && rule.alertSeverity !== alert.severity)
                continue;
            try {
                await this.notifyChannel(rule, alert, summary);
                await this.logProactiveNotification(tenantId, alert, rule);
            }
            catch (err) {
                this.log.error({ err, ruleId: rule.id }, "Rule action failed");
            }
        }
    }
    // ── Channel notification ──────────────────────────────────
    async notifyChannel(rule, alert, summary) {
        const body = rule.channel === "slack"
            ? {
                text: `*${alert.severity} Alert — ${alert.affectedSystem}*\n${summary}`,
                blocks: [
                    {
                        type: "header",
                        text: { type: "plain_text", text: `🚨 ${alert.severity} Alert: ${alert.affectedSystem}` },
                    },
                    { type: "section", text: { type: "mrkdwn", text: summary } },
                    {
                        type: "context",
                        elements: [{ type: "mrkdwn", text: `Source: ${alert.source} | Time: ${alert.timestamp ?? "N/A"}` }],
                    },
                ],
            }
            : {
                "@type": "MessageCard",
                "@context": "http://schema.org/extensions",
                themeColor: this.severityColor(alert.severity),
                summary: `${alert.severity} Alert — ${alert.affectedSystem}`,
                title: `${alert.severity} Alert — ${alert.affectedSystem}`,
                sections: [{ activityTitle: summary }],
            };
        await this.webhookSend(rule.webhookUrl, body);
    }
    severityColor(severity) {
        return { P0: "FF0000", P1: "FFA500", P2: "FFFF00", P3: "00BFFF" }[severity] ?? "0076D7";
    }
    severityLevel(severity) {
        return { P0: 0, P1: 1, P2: 2, P3: 3 }[severity] ?? 4;
    }
    // ── KB lookup ─────────────────────────────────────────────
    async fetchKBGuidance(tenantId, system) {
        if (!this.kbSearch)
            return "";
        try {
            const articles = await this.kbSearch(tenantId, `incident ${system}`);
            return articles.join("\n---\n");
        }
        catch {
            return "";
        }
    }
    // ── Audit logging ─────────────────────────────────────────
    async logProactiveNotification(tenantId, alert, rule) {
        // Publishing to NATS for the audit service to pick up
        // The gateway logs to audit_logs; here we emit a typed event
        this.log.info({ tenantId, alertId: alert.id, ruleId: rule.id, channel: rule.channel }, "proactive.notification");
    }
}
exports.ProactiveAgent = ProactiveAgent;
// ─── Default webhook sender ─────────────────────────────────
async function defaultWebhookSend(url, body) {
    const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
    });
    const text = await res.text().catch(() => "");
    if (!res.ok)
        throw new Error(`Webhook POST to ${url} returned ${res.status}: ${text}`);
    return text;
}
//# sourceMappingURL=proactive-agent.js.map