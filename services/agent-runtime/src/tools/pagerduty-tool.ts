/**
 * PagerDuty Tool - on-call lookup and incident creation
 */
import type pino from "pino";

const PD_API = "https://api.pagerduty.com";

interface PDToolDeps { pagerdutyKey: string; pagerdutyServiceId: string; log: pino.Logger; }

async function pdFetch(path: string, key: string, init?: RequestInit) {
  const res = await fetch(`${PD_API}${path}`, {
    ...init,
    headers: { Authorization: `Token token=${key}`, "Content-Type": "application/json", ...(init?.headers as Record<string,string> ?? {}) },
  });
  if (!res.ok) throw new Error(`PagerDuty API error ${res.status}: ${await res.text()}`);
  return res.json();
}

export class PagerDutyTool {
  private key: string; private serviceId: string; private log: pino.Logger;
  constructor({ pagerdutyKey, pagerdutyServiceId, log }: PDToolDeps) {
    this.key = pagerdutyKey; this.serviceId = pagerdutyServiceId; this.log = log;
  }

  async onCallLookup(escalationPolicyId?: string): Promise<unknown> {
    const filter = escalationPolicyId ? `?escalation_policy_ids[]=${escalationPolicyId}` : "";
    const data = await pdFetch(`/oncalls${filter}`, this.key) as { oncalls: unknown[] };
    return { oncalls: data.oncalls ?? [], total: data.oncalls?.length ?? 0 };
  }

  async createIncident(opts: { title: string; urgency?: string; body?: string }): Promise<unknown> {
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
    return { id: (data as { incident: { id: string } }).incident.id, status: "triggered" };
  }
}
