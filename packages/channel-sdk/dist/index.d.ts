/**
 * @entclaw/channel-sdk — Channel Adapter SDK
 *
 * Provides the base interface and utilities for building
 * channel adapters (Teams, Slack, Email, Web).
 */
import type { InboundEnvelope, OutboundEnvelope, ChannelId, MessageContent, Attachment, ChannelMeta, HealthStatus } from '@entclaw/types';
export type MessageHandler = (envelope: InboundEnvelope) => Promise<void>;
export interface ChannelAdapter {
    readonly name: ChannelId;
    /** Initialize connection to the channel */
    connect(): Promise<void>;
    /** Gracefully disconnect */
    disconnect(): Promise<void>;
    /** Send a formatted outbound message */
    sendMessage(envelope: OutboundEnvelope): Promise<void>;
    /** Send a rich/formatted message (Adaptive Card, Block Kit, etc.) */
    sendRichMessage(envelope: OutboundEnvelope): Promise<void>;
    /** Register the handler for inbound messages */
    onMessage(handler: MessageHandler): void;
    /** Returns health status for readiness probes */
    healthCheck(): Promise<HealthStatus>;
}
export interface ChannelAdapterConfig {
    channelId: ChannelId;
    /** Outbound webhook URL (for Slack, Teams webhooks) */
    webhookUrl?: string;
    /** Bot / API token */
    botToken?: string;
    /** App ID (Teams, Slack) */
    appId?: string;
    /** Tenant/workspace ID */
    tenantId?: string;
    /** Custom adapter-specific options */
    options?: Record<string, unknown>;
}
/**
 * Normalize a platform-specific user identifier to an email.
 * This is overridden per-channel (Teams, Slack, etc.)
 */
export interface UserResolver {
    resolvePlatformUser(platformUserId: string, metadata?: ChannelMeta): Promise<string | null>;
}
/**
 * Build a basic InboundEnvelope from raw channel input.
 * Adapters extend this with channel-specific extraction logic.
 */
export declare function normalizeEnvelope(raw: {
    channelId: ChannelId;
    tenantId: string;
    userId: string;
    threadId: string;
    content: MessageContent;
    attachments?: Attachment[];
    metadata?: ChannelMeta;
}, timestamp?: Date): InboundEnvelope;
/**
 * Parse markdown to channel-specific rich content.
 */
export declare function buildRichContent(markdown: string, channelId: ChannelId): OutboundEnvelope['richContent'];
export {};
//# sourceMappingURL=index.d.ts.map