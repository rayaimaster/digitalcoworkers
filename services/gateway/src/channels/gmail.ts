/**
 * Gmail Adapter — Google Workspace email support via Gmail API
 *
 * Implements the full OAuth2 authorization code flow with token refresh.
 * Polls inbox every N minutes and threads messages via References / In-Reply-To.
 *
 * Env vars:
 *   GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REDIRECT_URI
 *   EMAIL_POLLING_MINUTES (default 5)
 */
import type { ChannelAdapter, MessageHandler } from "@entclaw/channel-sdk";
import type { OutboundEnvelope, HealthStatus, InboundEnvelope } from "@entclaw/types";
import { google } from "googleapis";
import type { OAuth2Client } from "google-auth-library";
import type pino from "pino";

// ─── Config ─────────────────────────────────────────────────

interface GmailConfig {
  channelId:     "email";
  clientId:      string;
  clientSecret:  string;
  redirectUri:   string;
  tenantId:      string;
  userId:        string;
  pollingMinutes?: number;
}

// ─── Token storage interface ────────────────────────────────

interface TokenStore {
  get(tenantId: string, userId: string): Promise<GmailTokens | null>;
  set(tenantId: string, userId: string, tokens: GmailTokens): Promise<void>;
  del(tenantId: string, userId: string): Promise<void>;
}

interface GmailTokens {
  accessToken:  string;
  refreshToken: string;
  expiryDate:   number;
}

// ─── Default token store (PostgreSQL via @entclaw/db) ───────

class PostgresTokenStore implements TokenStore {
  private getPrisma() {
    // Lazy import to avoid circular deps
    return import("@entclaw/db").then(m => new m.PrismaClient());
  }

  async get(tenantId: string, userId: string): Promise<GmailTokens | null> {
    const prisma = await this.getPrisma();
    const row    = await prisma.config.findUnique({
      where: { tenantId_key: { tenantId, key: `gmail_tokens:${userId}` } },
    });
    if (!row) return null;
    return row.value as unknown as GmailTokens;
  }

  async set(tenantId: string, userId: string, tokens: GmailTokens): Promise<void> {
    const prisma = await this.getPrisma();
    await prisma.config.upsert({
      where:  { tenantId_key: { tenantId, key: `gmail_tokens:${userId}` } },
      create: { tenantId, key: `gmail_tokens:${userId}`, value: tokens as unknown as import("@prisma/client").Prisma.JsonValue },
      update: { value: tokens as unknown as import("@prisma/client").Prisma.JsonValue },
    });
  }

  async del(tenantId: string, userId: string): Promise<void> {
    const prisma = await this.getPrisma();
    await prisma.config.deleteMany({
      where: { tenantId, key: `gmail_tokens:${userId}` },
    });
  }
}

// ─── Adapter ────────────────────────────────────────────────

export class GmailAdapter implements ChannelAdapter {
  readonly name: "email" = "email";

  private readonly config:       GmailConfig;
  private readonly oauth2Client: OAuth2Client;
  private readonly tokenStore:  TokenStore;
  private readonly log:         pino.Logger;
  private handler:              MessageHandler | null = null;
  private pollTimer:            ReturnType<typeof setInterval> | null = null;
  private historyId:            string | null = null;

  constructor(
    config:  GmailConfig,
    tokenStore: TokenStore,
    log:     pino.Logger,
  ) {
    this.config      = config;
    this.tokenStore  = tokenStore;
    this.log         = log;
    this.oauth2Client = new google.auth.OAuth2(
      config.clientId,
      config.clientSecret,
      config.redirectUri,
    );
  }

  // ── OAuth2 Authorization URL ──────────────────────────────

  getAuthUrl(state?: string): string {
    return this.oauth2Client.generateAuthUrl({
      access_type:  "offline",
      scope: [
        "https://www.googleapis.com/auth/gmail.readonly",
        "https://www.googleapis.com/auth/gmail.send",
      ],
      prompt:      "consent",
      state:       state ?? this.config.tenantId,
      include_granted_scopes: true,
    });
  }

  async handleCallback(code: string): Promise<void> {
    const { tokens } = await this.oauth2Client.getToken(code);
    await this.tokenStore.set(
      this.config.tenantId,
      this.config.userId,
      {
        accessToken:  tokens.access_token ?? "",
        refreshToken: tokens.refresh_token ?? "",
        expiryDate:   tokens.expiry_date ?? 0,
      },
    );
    this.log.info("Gmail OAuth2 tokens stored for user");
  }

  // ── Connection ────────────────────────────────────────────

  async connect(): Promise<void> {
    const tokens = await this.tokenStore.get(this.config.tenantId, this.config.userId);
    if (!tokens) {
      this.log.warn("No Gmail tokens found — adapter not connected");
      return;
    }

    this.oauth2Client.setCredentials({
      access_token:  tokens.accessToken,
      refresh_token: tokens.refreshToken,
      expiry_date:   tokens.expiryDate,
    });

    // Auto-refresh
    this.oauth2Client.on("tokens", async (newTokens) => {
      await this.tokenStore.set(this.config.tenantId, this.config.userId, {
        accessToken:  newTokens.access_token ?? tokens.accessToken,
        refreshToken: newTokens.refresh_token ?? tokens.refreshToken,
        expiryDate:   newTokens.expiry_date ?? tokens.expiryDate,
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

  async disconnect(): Promise<void> {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    this.log.info("Gmail adapter disconnected");
  }

  onMessage(handler: MessageHandler): void {
    this.handler = handler;
  }

  // ── Send ───────────────────────────────────────────────────

  async sendMessage(envelope: OutboundEnvelope): Promise<void> {
    const gmail = google.gmail({ version: "v1", auth: this.oauth2Client });
    const to      = envelope.threadId; // threadId used as email address in inbound
    const subject = envelope.content.structured?.["subject"] as string | undefined
      ?? "Re: Your support request";
    const body     = this.stripHtml(String(envelope.content.text ?? ""));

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

  async sendRichMessage(envelope: OutboundEnvelope): Promise<void> {
    await this.sendMessage(envelope);
  }

  // ── Health ─────────────────────────────────────────────────

  async healthCheck(): Promise<HealthStatus> {
    try {
      const gmail = google.gmail({ version: "v1", auth: this.oauth2Client });
      await gmail.users.getProfile({ userId: "me" });
      return {
        service:   "gmail-adapter",
        status:    "healthy",
        version:   "1.0.0",
        uptimeMs:  0,
        timestamp: new Date(),
      };
    } catch {
      return {
        service:   "gmail-adapter",
        status:    "unhealthy",
        version:   "1.0.0",
        uptimeMs:  0,
        timestamp: new Date(),
      };
    }
  }

  // ── Inbox polling ──────────────────────────────────────────

  private async pollInbox(): Promise<void> {
    const gmail = google.gmail({ version: "v1", auth: this.oauth2Client });

    const listResp = await gmail.users.messages.list({
      userId: "me",
      q:      "is:unread in:inbox",
      maxResults: 20,
    });

    const messages = listResp.data.messages ?? [];

    for (const msgRef of messages) {
      try {
        const msg = await gmail.users.messages.get({
          userId:       "me",
          id:           msgRef.id!,
          format:       "full",
        });

        const headers    = this.parseHeaders(msg.data.payload?.headers ?? []);
        const from       = headers["from"] ?? "";
        const subject    = headers["subject"] ?? "";
        const references = headers["references"] ?? "";
        const inReplyTo   = headers["in-reply-to"] ?? "";
        const threadId   = this.extractEmailAddress(inReplyTo || from);
        const body       = this.extractBody(msg.data.payload);

        const envelope: InboundEnvelope = {
          channelId: "email",
          tenantId:  this.config.tenantId,
          userId:    this.extractEmailAddress(from),
          threadId,
          content:   { text: body || subject },
          timestamp: new Date(),
          metadata:  {
            channelId:  "email",
            threadRef:  references || inReplyTo,
            rawPayload: msg.data,
          },
        };

        // Mark as read
        await gmail.users.messages.modify({
          userId: "me",
          id:     msgRef.id!,
          requestBody: { removeLabelIds: ["UNREAD"] },
        });

        this.handler?.(envelope);
      } catch (err) {
        this.log.error({ err, messageId: msgRef.id }, "Failed to process Gmail message");
      }
    }
  }

  // ─── Helpers ─────────────────────────────────────────────

  private parseHeaders(
    headers: Array<{ name?: string | null; value?: string | null }>,
  ): Record<string, string> {
    const map: Record<string, string> = {};
    for (const h of headers) {
      if (h.name && h.value !== undefined) {
        map[h.name.toLowerCase()] = h.value;
      }
    }
    return map;
  }

  private extractBody(payload: import("googleapis").Gmail.Schema$MessagePart | undefined): string {
    if (!payload) return "";
    if (payload.body?.data) {
      return Buffer.from(payload.body.data, "base64url").toString("utf-8");
    }
    for (const part of payload.parts ?? []) {
      const text = this.extractBody(part);
      if (text) return text;
    }
    return "";
  }

  private extractEmailAddress(header: string): string {
    const match = header.match(/<(.+?)>/);
    return match ? match[1] : header.trim();
  }

  private stripHtml(html: string): string {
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
