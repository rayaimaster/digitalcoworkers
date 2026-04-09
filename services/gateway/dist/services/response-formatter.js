"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.formatForChannel = formatForChannel;
function formatForChannel(text, channel) {
    switch (channel) {
        case "teams":
            return { adaptiveCard: buildAdaptiveCard(text), markdown: text };
        case "slack":
            return { slackBlocks: buildSlackBlocks(text), markdown: text };
        case "email":
            return { htmlBody: markdownToHtml(text), markdown: text };
        default:
            return { markdown: text };
    }
}
function buildAdaptiveCard(text) {
    return {
        $schema: "http://adaptivecards.io/schemas/adaptive-card.json",
        type: "AdaptiveCard", version: "1.4",
        body: [{ type: "TextBlock", text, wrap: true, size: "Medium" }],
        actions: [
            { type: "Action.Execute", title: "👍 Helpful", verb: "rate_helpful" },
            { type: "Action.Execute", title: "👎 Not Helpful", verb: "rate_not_helpful" },
            { type: "Action.Execute", title: "Escalate", verb: "escalate" },
        ],
    };
}
function buildSlackBlocks(text) {
    return [
        { type: "section", text: { type: "mrkdwn", text } },
        { type: "actions", elements: [
                { type: "button", text: { type: "plain_text", text: "👍 Helpful" }, action_id: "rate_helpful", style: "primary" },
                { type: "button", text: { type: "plain_text", text: "Escalate" }, action_id: "escalate" },
                { type: "button", text: { type: "plain_text", text: "New Ticket" }, action_id: "new_ticket" },
            ] },
    ];
}
function markdownToHtml(md) {
    return md.replace(/^### (.+)$/gm, "<h3>$1</h3>").replace(/^## (.+)$/gm, "<h2>$1</h2>")
        .replace(/^# (.+)$/gm, "<h1>$1</h1>").replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
        .replace(/\*(.+?)\*/g, "<em>$1</em>").replace(/\[(.+?)\]\((.+?)\)/g, "<a href=\"$2\">$1</a>")
        .replace(/`(.+?)`/g, "<code>$1</code>").replace(/\n/g, "<br/>");
}
//# sourceMappingURL=response-formatter.js.map