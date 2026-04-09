/**
 * SlackAdapter — receives Slack events, forwards to MessageRouter
 *
 * Supports two modes:
 *  - HTTP: Slack Events API posts to a configured webhook URL
 *  - Socket Mode (future): persistent WebSocket connection to Slack
 */
import crypto from 'crypto';
import { WebClient } from '@slack/web-api';
import type { ChannelAdapter, MessageHandler } from '@entclaw/channel-sdk';
import type { MessageRouter } from '../services/message-router.js';
import type { InboundEnvelope, OutboundEnvelope, HealthStatus } from '@entclaw/types';
import type pino from 'pino';

interface SlackConfig {
  channelId: 'slack';
  botToken: string;
  appId: string;
  signingSecret: string;
}

export class SlackAdapter implements ChannelAdapter {
  readonly name: 'slack' = 'slack';
  private client: any;
  private router: MessageRouter;
  private log: pino.Logger;
  private config: SlackConfig;
  private handler: MessageHandler | null = null;

  constructor(config: SlackConfig, router: MessageRouter, log: pino.Logger) {
    this.config  = config;
    this.router  = router;
    this.log     = log;
    this.client  = new WebClient(config.botToken);
  }

  async connect() {
    this.log.info('Slack adapter connected (HTTP mode)');
  }

  async disconnect() { this.log.info('Slack adapter disconnected'); }

  onMessage(handler: MessageHandler) { this.handler = handler; }

  async sendMessage(envelope: OutboundEnvelope): Promise<void> {
    await this.client.chat.postMessage({
      channel: envelope.threadId,
      text:    envelope.content.text,
      ...(envelope.richContent?.slackBlocks
        ? { blocks: envelope.richContent.slackBlocks as never }
        : {}),
    });
  }

  async sendRichMessage(envelope: OutboundEnvelope): Promise<void> {
    await this.sendMessage(envelope);
  }

  async healthCheck(): Promise<HealthStatus> {
    return {
      service:   'slack-adapter',
      status:    'healthy',
      version:   '1.0.0',
      uptimeMs:  0,
      timestamp: new Date(),
    };
  }

  /**
   * Handle an incoming Slack Events API HTTP POST.
   * Call this from your Fastify route: await slack.handleEvent(body);
   */
  async handleEvent(body: Record<string, unknown>): Promise<void> {
    const secret = this.config.signingSecret;
    if (secret) {
      const raw    = JSON.stringify(body);
      const ts     = String(body.slack_request_timestamp ?? '');
      const sig    = String(body.slack_signature ?? '');
      const base   = `v0:${ts}:${raw}`;
      const expect = 'v0=' + crypto.createHmac('sha256', secret).update(base).digest('hex');
      if (expect !== sig) {
        this.log.warn('Invalid Slack signature — discarded');
        return;
      }
    }

    const event = body.event as Record<string, unknown> | undefined;

    // URL verification challenge
    if (body.type === 'url_verification') {
      this.log.debug('Slack URL verification challenge received');
      return;
    }

    if (!event || event.type === 'message' && !event.subtype) {
      const envelope: InboundEnvelope = {
        channelId: 'slack',
        tenantId:  process.env.SLACK_TENANT_ID ?? 'default',
        userId:    String(event?.user ?? 'unknown'),
        threadId:   String(event?.channel ?? ''),
        content:   { text: String(event?.text ?? '') },
        metadata:  {
          channelId:      'slack',
          platformMsgId:  String(event?.ts ?? ''),
          platformUserId: String(event?.user ?? ''),
        },
        timestamp: new Date(),
      };
      if (this.handler) await this.handler(envelope);
    }
  }
}
