/**
 * @entclaw/channel-sdk — Channel Adapter SDK
 *
 * Provides the base interface and utilities for building
 * channel adapters (Teams, Slack, Email, Web).
 */
import type {
  InboundEnvelope,
  OutboundEnvelope,
  ChannelId,
  MessageContent,
  Attachment,
  ChannelMeta,
  HealthStatus,
} from '@entclaw/types';

// ─── Message Handler ────────────────────────────────────────
export type MessageHandler = (envelope: InboundEnvelope) => Promise<void>;

// ─── Adapter Interface ──────────────────────────────────────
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

// ─── Adapter Config ─────────────────────────────────────────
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

// ─── Normalizer utilities ───────────────────────────────────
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
export function normalizeEnvelope(
  raw: {
    channelId: ChannelId;
    tenantId: string;
    userId: string;
    threadId: string;
    content: MessageContent;
    attachments?: Attachment[];
    metadata?: ChannelMeta;
  },
  timestamp = new Date()
): InboundEnvelope {
  return {
    ...raw,
    timestamp,
  };
}

/**
 * Parse markdown to channel-specific rich content.
 */
export function buildRichContent(
  markdown: string,
  channelId: ChannelId
): OutboundEnvelope['richContent'] {
  switch (channelId) {
    case 'teams':
      return { adaptiveCard: buildAdaptiveCard(markdown), markdown };
    case 'slack':
      return { slackBlocks: buildSlackBlocks(markdown), markdown };
    case 'email':
      return { htmlBody: markdownToHtml(markdown), markdown };
    default:
      return { markdown };
  }
}

// ─── Teams Adaptive Card ────────────────────────────────────
function buildAdaptiveCard(markdown: string): unknown {
  return {
    $schema: 'http://adaptivecards.io/schemas/adaptive-card.json',
    type: 'AdaptiveCard',
    version: '1.4',
    body: [
      {
        type: 'TextBlock',
        text: markdown,
        wrap: true,
        size: 'Medium',
      },
    ],
    actions: [
      {
        type: 'Action.Execute',
        title: '👍 Helpful',
        verb: 'rate_helpful',
      },
      {
        type: 'Action.Execute',
        title: '👎 Not Helpful',
        verb: 'rate_not_helpful',
      },
      {
        type: 'Action.Execute',
        title: 'Escalate to Human',
        verb: 'escalate',
      },
    ],
  };
}

// ─── Slack Block Kit ─────────────────────────────────────────
function buildSlackBlocks(markdown: string): unknown {
  return [
    {
      type: 'section',
      text: { type: 'mrkdwn', text: markdown },
    },
    {
      type: 'actions',
      elements: [
        { type: 'button', text: { type: 'plain_text', text: '👍 Helpful' }, action_id: 'rate_helpful' },
        { type: 'button', text: { type: 'plain_text', text: 'Escalate' }, action_id: 'escalate' },
      ],
    },
  ];
}

// ─── Markdown → HTML ────────────────────────────────────────
function markdownToHtml(md: string): string {
  return md
    .replace(/^### (.+)$/gm, '<h3>$1</h3>')
    .replace(/^## (.+)$/gm, '<h2>$1</h2>')
    .replace(/^# (.+)$/gm, '<h1>$1</h1>')
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\*(.+?)\*/g, '<em>$1</em>')
    .replace(/\n/g, '<br/>');
}

export {};
