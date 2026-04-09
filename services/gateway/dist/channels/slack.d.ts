import type { ChannelAdapter, MessageHandler } from '@entclaw/channel-sdk';
import type { MessageRouter } from '../services/message-router.js';
import type { OutboundEnvelope, HealthStatus } from '@entclaw/types';
import type pino from 'pino';
interface SlackConfig {
    channelId: 'slack';
    botToken: string;
    appId: string;
    signingSecret: string;
}
export declare class SlackAdapter implements ChannelAdapter {
    readonly name: 'slack';
    private client;
    private router;
    private log;
    private config;
    private handler;
    constructor(config: SlackConfig, router: MessageRouter, log: pino.Logger);
    connect(): Promise<void>;
    disconnect(): Promise<void>;
    onMessage(handler: MessageHandler): void;
    sendMessage(envelope: OutboundEnvelope): Promise<void>;
    sendRichMessage(envelope: OutboundEnvelope): Promise<void>;
    healthCheck(): Promise<HealthStatus>;
    /**
     * Handle an incoming Slack Events API HTTP POST.
     * Call this from your Fastify route: await slack.handleEvent(body);
     */
    handleEvent(body: Record<string, unknown>): Promise<void>;
}
export {};
//# sourceMappingURL=slack.d.ts.map