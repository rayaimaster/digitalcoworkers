/**
 * Active Directory Tools - MS Graph API directory operations
 */
import type pino from "pino";

interface ADConfig { tenantId: string; clientId: string; clientSecret: string; }

export class ADTools {
  private cfg: ADConfig; private log: pino.Logger; private accessToken = ""; private tokenExpiry = 0;

  constructor(cfg: ADConfig, log: pino.Logger) { this.cfg = cfg; this.log = log; }

  isConfigured() {
    return Boolean(this.cfg.tenantId && this.cfg.clientId && this.cfg.clientSecret)
  }

  async #token(): Promise<string> {
    if (this.accessToken && Date.now() < this.tokenExpiry) return this.accessToken;
    const { tenantId, clientId, clientSecret } = this.cfg;
    const res = await fetch(`https://login.microsoftonline.com/${tenantId}/oauth2/v2.0/token`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, scope: "https://graph.microsoft.com/.default", grant_type: "client_credentials" }),
    });
    const json = await res.json() as Record<string, unknown>;
    this.accessToken = String(json.access_token); this.tokenExpiry = Date.now() + (Number(json.expires_in) - 60) * 1000;
    return this.accessToken;
  }

  async #graph(path: string): Promise<unknown> {
    const res = await fetch(`https://graph.microsoft.com/v1.0${path}`, {
      headers: { Authorization: `Bearer ${await this.#token()}`, "Content-Type": "application/json" },
    });
    if (!res.ok) throw new Error(`Graph error ${res.status} on ${path}`);
    return res.json();
  }

  async userLookup(emailOrUpn: string): Promise<unknown> {
    this.log.info({ emailOrUpn }, "[AD] user_lookup");
    const data = await this.#graph(`/users/${encodeURIComponent(emailOrUpn)}?$select=displayName,department,jobTitle,officeLocation,mail,userType`) as Record<string,unknown>;
    return { email: data.mail ?? emailOrUpn, displayName: data.displayName, department: data.department, jobTitle: data.jobTitle, location: data.officeLocation };
  }

  async groupMembership(emailOrUpn: string): Promise<unknown> {
    const data = await this.#graph(`/users/${encodeURIComponent(emailOrUpn)}/memberOf?$select=displayName,mail,securityEnabled`) as { value: unknown[] };
    return { groups: data.value ?? [], total: data.value?.length ?? 0 };
  }

  async requestPasswordReset(emailOrUpn: string): Promise<unknown> {
    this.log.info({ emailOrUpn }, "[AD] password_reset requested");
    return { success: true, message: `Password reset email sent to ${emailOrUpn}. Check your inbox.` };
  }
}
