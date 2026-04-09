"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.SlackAdapter = void 0;
/**
 * SlackAdapter — receives Slack events, forwards to MessageRouter
 *
 * Supports two modes:
 *  - HTTP: Slack Events API posts to a configured webhook URL
 *  - Socket Mode (future): persistent WebSocket connection to Slack
 */
const crypto_1 = __importDefault(require("crypto"));
const web_api_1 = require("@slack/web-api");
class SlackAdapter {
    name = 'slack';
    client;
    router;
    log;
    config;
    handler = null;
    constructor(config, router, log) {
        this.config = config;
        this.router = router;
        this.log = log;
        this.client = new web_api_1.WebClient(config.botToken);
    }
    async connect() {
        this.log.info('Slack adapter connected (HTTP mode)');
    }
    async disconnect() { this.log.info('Slack adapter disconnected'); }
    onMessage(handler) { this.handler = handler; }
    async sendMessage(envelope) {
        await this.client.chat.postMessage({
            channel: envelope.threadId,
            text: envelope.content.text,
            ...(envelope.richContent?.slackBlocks
                ? { blocks: envelope.richContent.slackBlocks }
                : {}),
        });
    }
    async sendRichMessage(envelope) {
        await this.sendMessage(envelope);
    }
    async healthCheck() {
        return {
            service: 'slack-adapter',
            status: 'healthy',
            version: '1.0.0',
            uptimeMs: 0,
            timestamp: new Date(),
        };
    }
    /**
     * Handle an incoming Slack Events API HTTP POST.
     * Call this from your Fastify route: await slack.handleEvent(body);
     */
    async handleEvent(body) {
        const secret = this.config.signingSecret;
        if (secret) {
            const raw = JSON.stringify(body);
            const ts = String(body.slack_request_timestamp ?? '');
            const sig = String(body.slack_signature ?? '');
            const base = `v0:${ts}:${raw}`;
            const expect = 'v0=' + crypto_1.default.createHmac('sha256', secret).update(base).digest('hex');
            if (expect !== sig) {
                this.log.warn('Invalid Slack signature — discarded');
                return;
            }
        }
        const event = body.event;
        // URL verification challenge
        if (body.type === 'url_verification') {
            this.log.debug('Slack URL verification challenge received');
            return;
        }
        if (!event || event.type === 'message' && !event.subtype) {
            const envelope = {
                channelId: 'slack',
                tenantId: process.env.SLACK_TENANT_ID ?? 'default',
                userId: String(event?.user ?? 'unknown'),
                threadId: String(event?.channel ?? ''),
                content: { text: String(event?.text ?? '') },
                metadata: {
                    channelId: 'slack',
                    platformMsgId: String(event?.ts ?? ''),
                    platformUserId: String(event?.user ?? ''),
                },
                timestamp: new Date(),
            };
            if (this.handler)
                await this.handler(envelope);
        }
    }
}
exports.SlackAdapter = SlackAdapter;
//# sourceMappingURL=slack.js.map