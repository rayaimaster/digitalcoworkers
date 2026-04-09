"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.EmailAdapter = void 0;
class EmailAdapter {
    name = "email";
    router;
    log;
    config;
    handler = null;
    timer = null;
    accessToken = "";
    tokenExpiry = 0;
    constructor(config, router, log) {
        this.config = config;
        this.router = router;
        this.log = log;
    }
    async connect() {
        await this.#acquireToken();
        this.timer = setInterval(() => { this.#pollMailbox().catch(e => this.log.error({ e }, "Email poll failed")); }, this.config.pollingIntervalMinutes * 60 * 1000);
        this.log.info({ interval: this.config.pollingIntervalMinutes }, "Email adapter connected");
    }
    async disconnect() { if (this.timer)
        clearInterval(this.timer); this.log.info("Email adapter disconnected"); }
    onMessage(handler) { this.handler = handler; }
    async sendMessage(envelope) {
        await this.#sendEmail({ to: envelope.threadId, subject: "Re: Your IT Support Request", html: this.#md2html(envelope.content.text) });
    }
    async sendRichMessage(envelope) { await this.sendMessage(envelope); }
    async healthCheck() {
        return { service: "email-adapter", status: "healthy", version: "1.0.0", uptimeMs: 0, timestamp: new Date() };
    }
    async #acquireToken() {
        if (this.accessToken && Date.now() < this.tokenExpiry)
            return this.accessToken;
        const { tenantId, clientId, clientSecret } = this.config;
        const res = await fetch(`https://login.microsoftonline.com/${tenantId}/oauth2/v2.0/token`, {
            method: "POST",
            headers: { "Content-Type": "application/x-www-form-urlencoded" },
            body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, scope: "https://graph.microsoft.com/.default", grant_type: "client_credentials" }),
        });
        if (!res.ok)
            throw new Error(`Graph auth failed: ${res.status}`);
        const json = await res.json();
        this.accessToken = String(json.access_token);
        this.tokenExpiry = Date.now() + (Number(json.expires_in) - 60) * 1000;
        return this.accessToken;
    }
    async #graphCall(path, init) {
        const res = await fetch(`https://graph.microsoft.com/v1.0${path}`, {
            ...init, headers: { Authorization: `Bearer ${await this.#acquireToken()}`, "Content-Type": "application/json", ...(init?.headers ?? {}) },
        });
        if (!res.ok)
            throw new Error(`Graph API error ${res.status} on ${path}`);
        return res.json();
    }
    async #pollMailbox() {
        const msgs = await this.#graphCall("/me/mailFolders('Inbox')/messages?$top=10&$select=id,subject,from,body,internetMessageHeaders");
        for (const msg of msgs.value ?? [])
            await this.#handleEmail(msg);
    }
    async #handleEmail(msg) {
        const headers = msg.internetMessageHeaders ?? [];
        const threadId = headers.find(h => h.name === "In-Reply-To")?.value ?? "";
        const body = msg.body;
        const from = msg.from ?? {};
        const emailAddress = from.emailAddress?.address ?? "unknown";
        const text = body.contentType === "text" ? String(body.content ?? "") : (body.content ?? "").replace(/<[^>]+>/g, "");
        const envelope = {
            channelId: "email", tenantId: this.config.tenantId,
            userId: String(emailAddress),
            threadId: threadId || String(emailAddress),
            content: { text: text.trim() },
            metadata: { channelId: "email", platformMsgId: String(msg.id ?? ""), isFollowUp: !!threadId },
            timestamp: new Date(),
        };
        if (this.handler)
            await this.handler(envelope);
    }
    async #sendEmail(opts) {
        await this.#graphCall("/me/sendMail", {
            method: "POST",
            body: JSON.stringify({
                message: { toRecipients: [{ emailAddress: { address: opts.to } }], subject: opts.subject, body: { contentType: "HTML", content: opts.html } },
                saveToSentItems: true,
            }),
        });
    }
    #md2html(md) {
        return md.replace(/^### (.+)$/gm, "<h3>$1</h3>").replace(/^## (.+)$/gm, "<h2>$1</h2>")
            .replace(/^# (.+)$/gm, "<h1>$1</h1>").replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
            .replace(/\*(.+?)\*/g, "<em>$1</em>").replace(/\[(.+?)\]\((.+?)\)/g, "<a href=\"$2\">$1</a>").replace(/\n/g, "<br/>");
    }
}
exports.EmailAdapter = EmailAdapter;
//# sourceMappingURL=email.js.map