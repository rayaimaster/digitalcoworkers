"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.MessageRouter = void 0;
/**
 * MessageRouter — normalizes inbound messages, resolves identity,
 * assigns priority, and dispatches to the agent runtime via NATS.
 */
const nanoid_1 = require("nanoid");
class MessageRouter {
    session;
    auth;
    nats;
    audit;
    log;
    constructor(deps) {
        this.session = deps.session;
        this.auth = deps.auth;
        this.nats = deps.nats;
        this.audit = deps.audit;
        this.log = deps.log;
    }
    /**
     * Main entry point for all inbound channel messages.
     * 1. Authenticate & resolve identity
     * 2. Get or create session
     * 3. Enrich envelope with priority, context
     * 4. Publish to agent runtime via NATS
     */
    async route(envelope) {
        const start = Date.now();
        // ── Authenticate ───────────────────────────────────────
        if (!envelope.identity) {
            const identity = await this.auth.resolveUser(envelope);
            if (!identity) {
                throw new Error('AUTH_DENIED');
            }
            envelope.identity = identity;
        }
        // ── RBAC check ─────────────────────────────────────────
        const allowed = await this.auth.checkAccess(envelope.identity, 'send_message');
        if (!allowed) {
            this.audit.log({ eventType: 'auth.denied', tenantId: envelope.tenantId, userId: envelope.identity.userId, actor: 'user', eventData: { channelId: envelope.channelId } });
            throw new Error('ACCESS_DENIED');
        }
        // ── Session ────────────────────────────────────────────
        const session = await this.session.getOrCreate(envelope);
        const userMessage = {
            id: (0, nanoid_1.nanoid)(),
            sessionId: session.id,
            role: 'user',
            content: { text: envelope.content.text ?? '' },
            attachments: envelope.attachments,
            createdAt: new Date(),
        };
        await this.session.appendMessage(session.id, userMessage);
        // ── Audit ─────────────────────────────────────────────
        this.audit.log({
            eventType: 'message.received',
            sessionId: session.id,
            tenantId: session.tenantId,
            userId: session.userId,
            actor: 'user',
            eventData: { channelId: envelope.channelId, priority: session.priority, latencyMs: Date.now() - start },
        });
        // ── Dispatch to Agent Runtime ─────────────────────────
        await this.nats.publish('agent.message', {
            envelope,
            sessionId: session.id,
            priority: session.priority,
        });
        this.log.debug({ sessionId: session.id, priority: session.priority, latencyMs: Date.now() - start }, 'Dispatched to agent runtime');
        return session;
    }
}
exports.MessageRouter = MessageRouter;
//# sourceMappingURL=message-router.js.map