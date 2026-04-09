"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.normalizeEnvelope = normalizeEnvelope;
exports.buildRichContent = buildRichContent;
/**
 * Build a basic InboundEnvelope from raw channel input.
 * Adapters extend this with channel-specific extraction logic.
 */
function normalizeEnvelope(raw, timestamp = new Date()) {
    return {
        ...raw,
        timestamp,
    };
}
/**
 * Parse markdown to channel-specific rich content.
 */
function buildRichContent(markdown, channelId) {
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
function buildAdaptiveCard(markdown) {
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
function buildSlackBlocks(markdown) {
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
function markdownToHtml(md) {
    return md
        .replace(/^### (.+)$/gm, '<h3>$1</h3>')
        .replace(/^## (.+)$/gm, '<h2>$1</h2>')
        .replace(/^# (.+)$/gm, '<h1>$1</h1>')
        .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
        .replace(/\*(.+?)\*/g, '<em>$1</em>')
        .replace(/\n/g, '<br/>');
}
//# sourceMappingURL=index.js.map