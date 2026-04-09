/**
 * Email Adapter - Microsoft Graph API (Outlook shared mailbox)
 */
import type { ChannelAdapter, MessageHandler } from "@entclaw/channel-sdk";
import type { MessageRouter } from "../services/message-router.js";
import type { InboundEnvelope, OutboundEnvelope, HealthStatus } from "@entclaw/types";
import type pino from "pino";

interface EmailConfig {
  channelId: "email";
  tenantId: string;
  clientId: string;
  clientSecret: string;
  fromAddress: string;
  pollingIntervalMinutes: number;
}

export class EmailAdapter implements ChannelAdapter {
  readonly name: "email" = "email";
  private router: MessageRouter;
  private log: pino.Logger;
  private config: EmailConfig;
  private handler: MessageHandler | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private accessToken = "";
  private tokenExpiry = 0;

  constructor(config: EmailConfig, router: MessageRouter, log: pino.Logger) {
    this.config = config; this.router = router; this.log = log;
  }

  async connect() {
    await this.#acquireToken();
    this.timer = setInterval(() => { this.#pollMailbox().catch(e => this.log.error({ e }, "Email poll failed")); },
      this.config.pollingIntervalMinutes * 60 * 1000);
    this.log.info({ interval: this.config.pollingIntervalMinutes }, "Email adapter connected");
  }
  async disconnect() { if (this.timer) clearInterval(this.timer); this.log.info("Email adapter disconnected"); }
  onMessage(handler: MessageHandler) { this.handler = handler; }

  async sendMessage(envelope: OutboundEnvelope): Promise<void> {
    await this.#sendEmail({ to: envelope.threadId, subject: "Re: Your IT Support Request", html: this.#md2html(envelope.content.text) });
  }
  async sendRichMessage(envelope: OutboundEnvelope): Promise<void> { await this.sendMessage(envelope); }
  async healthCheck(): Promise<HealthStatus> {
    return { service: "email-adapter", status: "healthy", version: "1.0.0", uptimeMs: 0, timestamp: new Date() };
  }

  async #acquireToken(): Promise<string> {
    if (this.accessToken && Date.now() < this.tokenExpiry) return this.accessToken;
    const { tenantId, clientId, clientSecret } = this.config;
    const res = await fetch(`https://login.microsoftonline.com/${tenantId}/oauth2/v2.0/token`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, scope: "https://graph.microsoft.com/.default", grant_type: "client_credentials" }),
    });
    if (!res.ok) throw new Error(`Graph auth failed: ${res.status}`);
    const json = await res.json() as Record<string, unknown>;
    this.accessToken = String(json.access_token); this.tokenExpiry = Date.now() + (Number(json.expires_in) - 60) * 1000;
    return this.accessToken;
  }

  async #graphCall(path: string, init?: RequestInit): Promise<unknown> {
    const res = await fetch(`https://graph.microsoft.com/v1.0${path}`, {
      ...init, headers: { Authorization: `Bearer ${await this.#acquireToken()}`, "Content-Type": "application/json", ...(init?.headers as Record<string,string> ?? {}) },
    });
    if (!res.ok) throw new Error(`Graph API error ${res.status} on ${path}`);
    return res.json();
  }

  async #pollMailbox(): Promise<void> {
    const msgs = await this.#graphCall("/me/mailFolders('Inbox')/messages?$top=10&$select=id,subject,from,body,internetMessageHeaders") as { value: unknown[] };
    for (const msg of msgs.value ?? []) await this.#handleEmail(msg as Record<string, unknown>);
  }

  async #handleEmail(msg: Record<string, unknown>): Promise<void> {
    const headers = (msg.internetMessageHeaders as Array<{ name: string; value: string }> | undefined) ?? [];
    const threadId = headers.find(h => h.name === "In-Reply-To")?.value ?? "";
    const body = msg.body as Record<string, unknown>;
    const from = (msg.from as { emailAddress?: { address?: string } } | undefined) ?? {};
    const emailAddress = from.emailAddress?.address ?? "unknown";
    const text = body.contentType === "text" ? String(body.content ?? "") : (body.content as string ?? "").replace(/<[^>]+>/g, "");
    const envelope: InboundEnvelope = {
      channelId: "email", tenantId: this.config.tenantId,
      userId: String(emailAddress),
      threadId: threadId || String(emailAddress),
      content: { text: text.trim() },
      metadata: { channelId: "email", platformMsgId: String(msg.id ?? ""), isFollowUp: !!threadId },
      timestamp: new Date(),
    };
    if (this.handler) await this.handler(envelope);
  }

  async #sendEmail(opts: { to: string; subject: string; html: string }): Promise<void> {
    await this.#graphCall("/me/sendMail", {
      method: "POST",
      body: JSON.stringify({
        message: { toRecipients: [{ emailAddress: { address: opts.to } }], subject: opts.subject, body: { contentType: "HTML", content: opts.html } },
        saveToSentItems: true,
      }),
    });
  }

  #md2html(md: string): string {
    return md.replace(/^### (.+)$/gm, "<h3>$1</h3>").replace(/^## (.+)$/gm, "<h2>$1</h2>")
      .replace(/^# (.+)$/gm, "<h1>$1</h1>").replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
      .replace(/\*(.+?)\*/g, "<em>$1</em>").replace(/\[(.+?)\]\((.+?)\)/g, "<a href=\"$2\">$1</a>").replace(/\n/g, "<br/>");
  }
}
