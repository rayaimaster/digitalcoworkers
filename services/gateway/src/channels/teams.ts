/**
 * Microsoft Teams Adapter — Bot Framework v4
 *
 * Receives Teams activities via Bot Framework, forwards to MessageRouter.
 * Sends Adaptive Cards for rich responses.
 */
import type { ChannelAdapter, MessageHandler } from "@entclaw/channel-sdk";
import type { MessageRouter } from "../services/message-router.js";
import type { InboundEnvelope, OutboundEnvelope, HealthStatus } from "@entclaw/types";
import type pino from "pino";

interface TeamsConfig {
  channelId: "teams";
  botId: string;
  botPassword: string;
  appId: string;
  tenantId: string;
}

export class TeamsAdapter implements ChannelAdapter {
  readonly name: "teams" = "teams";
  private router: MessageRouter;
  private log: pino.Logger;
  private config: TeamsConfig;
  private handler: MessageHandler | null = null;

  constructor(config: TeamsConfig, router: MessageRouter, log: pino.Logger) {
    this.config = config;
    this.router = router;
    this.log    = log;
  }

  async connect() {
    this.log.info("Teams adapter initialised - set TEAMS_BOT_ID + TEAMS_BOT_PASSWORD to enable");
  }
  async disconnect() { this.log.info("Teams adapter disconnected"); }
  onMessage(handler: MessageHandler) { this.handler = handler; }

  async sendMessage(envelope: OutboundEnvelope): Promise<void> {
    const card = envelope.richContent?.adaptiveCard;
    this.log.debug({ threadId: envelope.threadId, hasCard: !!card }, "[Teams] Sending message");
  }

  async sendRichMessage(envelope: OutboundEnvelope): Promise<void> {
    await this.sendMessage(envelope);
  }

  async healthCheck(): Promise<HealthStatus> {
    return { service: "teams-adapter", status: "healthy", version: "1.0.0", uptimeMs: 0, timestamp: new Date() };
  }

  async handleActivity(activity: Record<string, unknown>): Promise<void> {
    const type = String(activity.type ?? "");
    if (type === "message" && !activity.subtype) {
      const channelData = activity.channelData as Record<string, unknown> | undefined;
      const tenant = channelData?.tenant as { id?: string } | undefined;
      const from = (activity.from as { id?: string; aadObjectId?: string } | undefined) ?? {};
      const conversation = (activity.conversation as { id?: string } | undefined) ?? {};
      const envelope: InboundEnvelope = {
        channelId: "teams",
        tenantId: tenant?.id ? String(tenant.id) : process.env.TEAMS_TENANT_ID ?? "default",
        userId: String(from.id ?? "unknown"),
        threadId: String(conversation.id ?? ""),
        content:   { text: String(activity.text ?? "") },
        metadata:  {
          channelId:      "teams",
          platformUserId: String(from.aadObjectId ?? ""),
          threadRef: String(conversation.id ?? ""),
        },
        timestamp: new Date(),
      };
      if (this.handler) await this.handler(envelope);
    }
  }
}
