"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.GmailAdapter = void 0;
const googleapis_1 = require("googleapis");
// ─── Default token store (PostgreSQL via @entclaw/db) ───────
class PostgresTokenStore {
    getPrisma() {
        // Lazy import to avoid circular deps
        return import("@entclaw/db").then(m => new m.PrismaClient());
    }
    async get(tenantId, userId) {
        const prisma = await this.getPrisma();
        const row = await prisma.config.findUnique({
            where: { tenantId_key: { tenantId, key: `gmail_tokens:${userId}` } },
        });
        if (!row)
            return null;
        return row.value;
    }
    async set(tenantId, userId, tokens) {
        const prisma = await this.getPrisma();
        await prisma.config.upsert({
            where: { tenantId_key: { tenantId, key: `gmail_tokens:${userId}` } },
            create: { tenantId, key: `gmail_tokens:${userId}`, value: tokens },
            update: { value: tokens },
        });
    }
    async del(tenantId, userId) {
        const prisma = await this.getPrisma();
        await prisma.config.deleteMany({
            where: { tenantId, key: `gmail_tokens:${userId}` },
        });
    }
}
// ─── Adapter ────────────────────────────────────────────────
class GmailAdapter {
    name = "email";
    config;
    oauth2Client;
    tokenStore;
    log;
    handler = null;
    pollTimer = null;
    historyId = null;
    constructor(config, tokenStore, log) {
        this.config = config;
        this.tokenStore = tokenStore;
        this.log = log;
        this.oauth2Client = new googleapis_1.google.auth.OAuth2(config.clientId, config.clientSecret, config.redirectUri);
    }
    // ── OAuth2 Authorization URL ──────────────────────────────
    getAuthUrl(state) {
        return this.oauth2Client.generateAuthUrl({
            access_type: "offline",
            scope: [
                "https://www.googleapis.com/auth/gmail.readonly",
                "https://www.googleapis.com/auth/gmail.send",
            ],
            prompt: "consent",
            state: state ?? this.config.tenantId,
            include_granted_scopes: true,
        });
    }
    async handleCallback(code) {
        const { tokens } = await this.oauth2Client.getToken(code);
        await this.tokenStore.set(this.config.tenantId, this.config.userId, {
            accessToken: tokens.access_token ?? "",
            refreshToken: tokens.refresh_token ?? "",
            expiryDate: tokens.expiry_date ?? 0,
        });
        this.log.info("Gmail OAuth2 tokens stored for user");
    }
    // ── Connection ────────────────────────────────────────────
    async connect() {
        const tokens = await this.tokenStore.get(this.config.tenantId, this.config.userId);
        if (!tokens) {
            this.log.warn("No Gmail tokens found — adapter not connected");
            return;
        }
        this.oauth2Client.setCredentials({
            access_token: tokens.accessToken,
            refresh_token: tokens.refreshToken,
            expiry_date: tokens.expiryDate,
        });
        // Auto-refresh
        this.oauth2Client.on("tokens", async (newTokens) => {
            await this.tokenStore.set(this.config.tenantId, this.config.userId, {
                accessToken: newTokens.access_token ?? tokens.accessToken,
                refreshToken: newTokens.refresh_token ?? tokens.refreshToken,
                expiryDate: newTokens.expiry_date ?? tokens.expiryDate,
            });
        });
        // Start inbox polling
        const intervalMs = (this.config.pollingMinutes ?? 5) * 60 * 1000;
        this.pollTimer = setInterval(() => {
            this.pollInbox().catch(err => this.log.error({ err }, "Gmail poll error"));
        }, intervalMs);
        // Initial poll
        await this.pollInbox();
        this.log.info("Gmail adapter connected and polling");
    }
    async disconnect() {
        if (this.pollTimer) {
            clearInterval(this.pollTimer);
            this.pollTimer = null;
        }
        this.log.info("Gmail adapter disconnected");
    }
    onMessage(handler) {
        this.handler = handler;
    }
    // ── Send ───────────────────────────────────────────────────
    async sendMessage(envelope) {
        const gmail = googleapis_1.google.gmail({ version: "v1", auth: this.oauth2Client });
        const to = envelope.threadId; // threadId used as email address in inbound
        const subject = envelope.content.structured?.["subject"]
            ?? "Re: Your support request";
        const body = this.stripHtml(String(envelope.content.text ?? ""));
        const message = [
            `To: ${to}`,
            `Subject: ${subject}`,
            "Content-Type: text/plain; charset=utf-8",
            "",
            body,
        ].join("\n");
        const encoded = Buffer.from(message)
            .toString("base64url");
        await gmail.users.messages.send({
            userId: "me",
            requestBody: { raw: encoded },
        });
    }
    async sendRichMessage(envelope) {
        await this.sendMessage(envelope);
    }
    // ── Health ─────────────────────────────────────────────────
    async healthCheck() {
        try {
            const gmail = googleapis_1.google.gmail({ version: "v1", auth: this.oauth2Client });
            await gmail.users.getProfile({ userId: "me" });
            return {
                service: "gmail-adapter",
                status: "healthy",
                version: "1.0.0",
                uptimeMs: 0,
                timestamp: new Date(),
            };
        }
        catch {
            return {
                service: "gmail-adapter",
                status: "unhealthy",
                version: "1.0.0",
                uptimeMs: 0,
                timestamp: new Date(),
            };
        }
    }
    // ── Inbox polling ──────────────────────────────────────────
    async pollInbox() {
        const gmail = googleapis_1.google.gmail({ version: "v1", auth: this.oauth2Client });
        const listResp = await gmail.users.messages.list({
            userId: "me",
            q: "is:unread in:inbox",
            maxResults: 20,
        });
        const messages = listResp.data.messages ?? [];
        for (const msgRef of messages) {
            try {
                const msg = await gmail.users.messages.get({
                    userId: "me",
                    id: msgRef.id,
                    format: "full",
                });
                const headers = this.parseHeaders(msg.data.payload?.headers ?? []);
                const from = headers["from"] ?? "";
                const subject = headers["subject"] ?? "";
                const references = headers["references"] ?? "";
                const inReplyTo = headers["in-reply-to"] ?? "";
                const threadId = this.extractEmailAddress(inReplyTo || from);
                const body = this.extractBody(msg.data.payload);
                const envelope = {
                    channelId: "email",
                    tenantId: this.config.tenantId,
                    userId: this.extractEmailAddress(from),
                    threadId,
                    content: { text: body || subject },
                    timestamp: new Date(),
                    metadata: {
                        channelId: "email",
                        threadRef: references || inReplyTo,
                        rawPayload: msg.data,
                    },
                };
                // Mark as read
                await gmail.users.messages.modify({
                    userId: "me",
                    id: msgRef.id,
                    requestBody: { removeLabelIds: ["UNREAD"] },
                });
                this.handler?.(envelope);
            }
            catch (err) {
                this.log.error({ err, messageId: msgRef.id }, "Failed to process Gmail message");
            }
        }
    }
    // ─── Helpers ─────────────────────────────────────────────
    parseHeaders(headers) {
        const map = {};
        for (const h of headers) {
            if (h.name && h.value !== undefined) {
                map[h.name.toLowerCase()] = h.value;
            }
        }
        return map;
    }
    extractBody(payload) {
        if (!payload)
            return "";
        if (payload.body?.data) {
            return Buffer.from(payload.body.data, "base64url").toString("utf-8");
        }
        for (const part of payload.parts ?? []) {
            const text = this.extractBody(part);
            if (text)
                return text;
        }
        return "";
    }
    extractEmailAddress(header) {
        const match = header.match(/<(.+?)>/);
        return match ? match[1] : header.trim();
    }
    stripHtml(html) {
        return html
            .replace(/<br\s*\/?>/gi, "\n")
            .replace(/<\/p>/gi, "\n")
            .replace(/<[^>]+>/g, "")
            .replace(/&amp;/g, "&")
            .replace(/&lt;/g, "<")
            .replace(/&gt;/g, ">")
            .trim();
    }
}
exports.GmailAdapter = GmailAdapter;
//# sourceMappingURL=gmail.js.map