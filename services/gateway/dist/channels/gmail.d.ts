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
import type { OutboundEnvelope, HealthStatus } from "@entclaw/types";
import type pino from "pino";
interface GmailConfig {
    channelId: "email";
    clientId: string;
    clientSecret: string;
    redirectUri: string;
    tenantId: string;
    userId: string;
    pollingMinutes?: number;
}
interface TokenStore {
    get(tenantId: string, userId: string): Promise<GmailTokens | null>;
    set(tenantId: string, userId: string, tokens: GmailTokens): Promise<void>;
    del(tenantId: string, userId: string): Promise<void>;
}
interface GmailTokens {
    accessToken: string;
    refreshToken: string;
    expiryDate: number;
}
export declare class GmailAdapter implements ChannelAdapter {
    readonly name: "email";
    private readonly config;
    private readonly oauth2Client;
    private readonly tokenStore;
    private readonly log;
    private handler;
    private pollTimer;
    private historyId;
    constructor(config: GmailConfig, tokenStore: TokenStore, log: pino.Logger);
    getAuthUrl(state?: string): string;
    handleCallback(code: string): Promise<void>;
    connect(): Promise<void>;
    disconnect(): Promise<void>;
    onMessage(handler: MessageHandler): void;
    sendMessage(envelope: OutboundEnvelope): Promise<void>;
    sendRichMessage(envelope: OutboundEnvelope): Promise<void>;
    healthCheck(): Promise<HealthStatus>;
    private pollInbox;
    private parseHeaders;
    private extractBody;
    private extractEmailAddress;
    private stripHtml;
}
export {};
//# sourceMappingURL=gmail.d.ts.map