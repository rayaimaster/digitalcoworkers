/**
 * Email Adapter - Microsoft Graph API (Outlook shared mailbox)
 */
import type { ChannelAdapter, MessageHandler } from "@entclaw/channel-sdk";
import type { MessageRouter } from "../services/message-router.js";
import type { OutboundEnvelope, HealthStatus } from "@entclaw/types";
import type pino from "pino";
interface EmailConfig {
    channelId: "email";
    tenantId: string;
    clientId: string;
    clientSecret: string;
    fromAddress: string;
    pollingIntervalMinutes: number;
}
export declare class EmailAdapter implements ChannelAdapter {
    #private;
    readonly name: "email";
    private router;
    private log;
    private config;
    private handler;
    private timer;
    private accessToken;
    private tokenExpiry;
    constructor(config: EmailConfig, router: MessageRouter, log: pino.Logger);
    connect(): Promise<void>;
    disconnect(): Promise<void>;
    onMessage(handler: MessageHandler): void;
    sendMessage(envelope: OutboundEnvelope): Promise<void>;
    sendRichMessage(envelope: OutboundEnvelope): Promise<void>;
    healthCheck(): Promise<HealthStatus>;
}
export {};
//# sourceMappingURL=email.d.ts.map