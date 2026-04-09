"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.PagerDutyTool = void 0;
const PD_API = "https://api.pagerduty.com";
async function pdFetch(path, key, init) {
    const res = await fetch(`${PD_API}${path}`, {
        ...init,
        headers: { Authorization: `Token token=${key}`, "Content-Type": "application/json", ...(init?.headers ?? {}) },
    });
    if (!res.ok)
        throw new Error(`PagerDuty API error ${res.status}: ${await res.text()}`);
    return res.json();
}
class PagerDutyTool {
    key;
    serviceId;
    log;
    constructor({ pagerdutyKey, pagerdutyServiceId, log }) {
        this.key = pagerdutyKey;
        this.serviceId = pagerdutyServiceId;
        this.log = log;
    }
    async onCallLookup(escalationPolicyId) {
        const filter = escalationPolicyId ? `?escalation_policy_ids[]=${escalationPolicyId}` : "";
        const data = await pdFetch(`/oncalls${filter}`, this.key);
        return { oncalls: data.oncalls ?? [], total: data.oncalls?.length ?? 0 };
    }
    async createIncident(opts) {
        const { title, urgency = "high", body } = opts;
        this.log.info({ title, urgency }, "[PagerDuty] Creating incident");
        const data = await pdFetch("/incidents", this.key, {
            method: "POST",
            body: JSON.stringify({
                incident: {
                    title, type: "incident", urgency, service: { id: this.serviceId, type: "service_reference" },
                    body: body ? { type: "incident_body", details: body } : undefined,
                },
            }),
        });
        return { id: data.incident.id, status: "triggered" };
    }
}
exports.PagerDutyTool = PagerDutyTool;
//# sourceMappingURL=pagerduty-tool.js.map