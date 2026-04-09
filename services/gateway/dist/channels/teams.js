"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.TeamsAdapter = void 0;
class TeamsAdapter {
    name = "teams";
    router;
    log;
    config;
    handler = null;
    constructor(config, router, log) {
        this.config = config;
        this.router = router;
        this.log = log;
    }
    async connect() {
        this.log.info("Teams adapter initialised - set TEAMS_BOT_ID + TEAMS_BOT_PASSWORD to enable");
    }
    async disconnect() { this.log.info("Teams adapter disconnected"); }
    onMessage(handler) { this.handler = handler; }
    async sendMessage(envelope) {
        const card = envelope.richContent?.adaptiveCard;
        this.log.debug({ threadId: envelope.threadId, hasCard: !!card }, "[Teams] Sending message");
    }
    async sendRichMessage(envelope) {
        await this.sendMessage(envelope);
    }
    async healthCheck() {
        return { service: "teams-adapter", status: "healthy", version: "1.0.0", uptimeMs: 0, timestamp: new Date() };
    }
    async handleActivity(activity) {
        const type = String(activity.type ?? "");
        if (type === "message" && !activity.subtype) {
            const channelData = activity.channelData;
            const tenant = channelData?.tenant;
            const from = activity.from ?? {};
            const conversation = activity.conversation ?? {};
            const envelope = {
                channelId: "teams",
                tenantId: tenant?.id ? String(tenant.id) : process.env.TEAMS_TENANT_ID ?? "default",
                userId: String(from.id ?? "unknown"),
                threadId: String(conversation.id ?? ""),
                content: { text: String(activity.text ?? "") },
                metadata: {
                    channelId: "teams",
                    platformUserId: String(from.aadObjectId ?? ""),
                    threadRef: String(conversation.id ?? ""),
                },
                timestamp: new Date(),
            };
            if (this.handler)
                await this.handler(envelope);
        }
    }
}
exports.TeamsAdapter = TeamsAdapter;
//# sourceMappingURL=teams.js.map