/**
 * Microsoft Teams Adapter — Bot Framework v4
 *
 * Receives Teams activities via Bot Framework, forwards to MessageRouter.
 * Sends Adaptive Cards for rich responses.
 */
import type { ChannelAdapter, MessageHandler } from "@entclaw/channel-sdk";
import type { MessageRouter } from "../services/message-router.js";
import type { OutboundEnvelope, HealthStatus } from "@entclaw/types";
import type pino from "pino";
interface TeamsConfig {
    channelId: "teams";
    botId: string;
    botPassword: string;
    appId: string;
    tenantId: string;
}
export declare class TeamsAdapter implements ChannelAdapter {
    readonly name: "teams";
    private router;
    private log;
    private config;
    private handler;
    constructor(config: TeamsConfig, router: MessageRouter, log: pino.Logger);
    connect(): Promise<void>;
    disconnect(): Promise<void>;
    onMessage(handler: MessageHandler): void;
    sendMessage(envelope: OutboundEnvelope): Promise<void>;
    sendRichMessage(envelope: OutboundEnvelope): Promise<void>;
    healthCheck(): Promise<HealthStatus>;
    handleActivity(activity: Record<string, unknown>): Promise<void>;
}
export {};
//# sourceMappingURL=teams.d.ts.map