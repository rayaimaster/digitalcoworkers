"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.SessionManager = void 0;
/**
 * SessionManager — Redis-backed conversation state machine
 */
const ioredis_1 = __importDefault(require("ioredis"));
const nanoid_1 = require("nanoid");
const STATE_TTL = 1800;
const CONTINUITY_STATES = ['created', 'active', 'awaiting_tool', 'awaiting_human', 'human_active'];
class SessionManager {
    redis;
    log;
    audit;
    constructor({ redisUrl, log, audit }) {
        this.redis = new ioredis_1.default(redisUrl, { lazyConnect: true, maxRetriesPerRequest: 3 });
        this.log = log;
        this.audit = audit;
    }
    async connect() { await this.redis.connect(); }
    async disconnect() { await this.redis.quit(); }
    isHealthy() { return this.redis.status === 'ready'; }
    key(tenantId, threadId) { return `session:${tenantId}:${threadId}`; }
    threadAliasKey(tenantId, threadId) { return `session_thread:${tenantId}:${threadId}`; }
    continuityAliasKey(tenantId, userId, topic) {
        return `session_alias:${tenantId}:${userId}:${topic}`;
    }
    async getOrCreate(envelope) {
        const directKey = this.key(envelope.tenantId, envelope.threadId);
        const directRaw = await this.redis.get(directKey);
        if (directRaw)
            return JSON.parse(directRaw);
        const linkedKey = await this.redis.get(this.threadAliasKey(envelope.tenantId, envelope.threadId));
        if (linkedKey) {
            const linkedRaw = await this.redis.get(linkedKey);
            if (linkedRaw) {
                const linkedSession = JSON.parse(linkedRaw);
                await this.#touchContinuation(linkedKey, linkedSession, envelope);
                return linkedSession;
            }
        }
        const continuation = await this.#findContinuationSession(envelope);
        if (continuation) {
            await this.redis.setex(this.threadAliasKey(envelope.tenantId, envelope.threadId), STATE_TTL, continuation.key);
            await this.#touchContinuation(continuation.key, continuation.session, envelope);
            this.log.info({ sessionId: continuation.session.id, channel: envelope.channelId }, 'Linked inbound message to existing session');
            return continuation.session;
        }
        const priority = this.#computePriority(envelope);
        const sessionId = envelope.channelId === 'web' ? envelope.threadId : (0, nanoid_1.nanoid)();
        const session = {
            id: sessionId,
            tenantId: envelope.tenantId,
            userId: envelope.identity?.userId ?? envelope.userId,
            channel: envelope.channelId,
            threadId: envelope.threadId,
            state: 'active',
            priority,
            messages: [],
            context: {},
            createdAt: new Date(),
            updatedAt: new Date(),
            ttl: STATE_TTL,
        };
        await this.#save(directKey, session);
        await this.#touchContinuation(directKey, session, envelope);
        this.audit.log({
            eventType: 'session.created',
            sessionId: session.id,
            tenantId: session.tenantId,
            actor: 'system',
            eventData: { channel: session.channel },
        });
        this.log.info({ sessionId: session.id }, 'Session created');
        return session;
    }
    async get(tenantId, threadId) {
        const resolvedKey = await this.#resolveThreadKey(tenantId, threadId);
        if (!resolvedKey)
            return null;
        const raw = await this.redis.get(resolvedKey);
        return raw ? JSON.parse(raw) : null;
    }
    async getById(sessionId) {
        const key = await this.redis.get(`session_id:${sessionId}`);
        if (!key)
            return null;
        const raw = await this.redis.get(key);
        return raw ? JSON.parse(raw) : null;
    }
    async updateState(sessionId, state, extra) {
        const session = await this.getById(sessionId);
        if (!session)
            throw new Error(`Session ${sessionId} not found`);
        const updated = { ...session, ...extra, state, updatedAt: new Date() };
        await this.#save(this.key(updated.tenantId, updated.threadId), updated);
    }
    async appendMessage(sessionId, message) {
        const session = await this.getById(sessionId);
        if (!session)
            throw new Error(`Session ${sessionId} not found`);
        session.messages.push(message);
        if (session.messages.length > 100)
            session.messages = session.messages.slice(-100);
        session.updatedAt = new Date();
        await this.#save(this.key(session.tenantId, session.threadId), session);
    }
    async setAgentType(sessionId, agentType) {
        const session = await this.getById(sessionId);
        if (!session)
            return;
        session.agentType = agentType;
        session.updatedAt = new Date();
        await this.#save(this.key(session.tenantId, session.threadId), session);
    }
    async resolve(sessionId) {
        const session = await this.getById(sessionId);
        if (!session)
            return;
        const updated = { ...session, state: 'resolved', updatedAt: new Date() };
        await this.#save(this.key(session.tenantId, session.threadId), updated);
        this.audit.log({ eventType: 'session.resolved', sessionId, tenantId: session.tenantId, actor: 'agent', eventData: {} });
        this.log.info({ sessionId }, 'Session resolved');
    }
    async listActive(tenantId, limit = 50) {
        const pattern = `session:${tenantId}:*`;
        const keys = await this.redis.keys(pattern);
        const raw = keys.length ? await this.redis.mget(keys.slice(0, limit)) : [];
        const results = [];
        for (const item of raw) {
            if (item)
                results.push(JSON.parse(item));
        }
        return results;
    }
    async #save(key, session) {
        await this.redis.setex(key, STATE_TTL, JSON.stringify(session));
        await this.redis.setex(`session_id:${session.id}`, STATE_TTL, key);
        await this.redis.setex(this.threadAliasKey(session.tenantId, session.threadId), STATE_TTL, key);
    }
    async #resolveThreadKey(tenantId, threadId) {
        const directKey = this.key(tenantId, threadId);
        const direct = await this.redis.get(directKey);
        if (direct)
            return directKey;
        return await this.redis.get(this.threadAliasKey(tenantId, threadId));
    }
    async #findContinuationSession(envelope) {
        const userId = envelope.identity?.userId ?? envelope.userId;
        const topic = this.#topicFingerprint(envelope.content.text ?? '');
        if (!userId || !topic)
            return null;
        const candidateKey = await this.redis.get(this.continuityAliasKey(envelope.tenantId, userId, topic));
        if (!candidateKey)
            return null;
        const raw = await this.redis.get(candidateKey);
        if (!raw)
            return null;
        const session = JSON.parse(raw);
        if (!CONTINUITY_STATES.includes(session.state))
            return null;
        return { key: candidateKey, session };
    }
    async #touchContinuation(primaryKey, session, envelope) {
        const userId = envelope.identity?.userId ?? envelope.userId;
        const topic = this.#topicFingerprint(envelope.content.text ?? '');
        if (!userId || !topic)
            return;
        await this.redis.setex(this.threadAliasKey(envelope.tenantId, envelope.threadId), STATE_TTL, primaryKey);
        await this.redis.setex(this.continuityAliasKey(envelope.tenantId, userId, topic), STATE_TTL, primaryKey);
        if (session.userId !== userId) {
            await this.redis.setex(this.continuityAliasKey(envelope.tenantId, session.userId, topic), STATE_TTL, primaryKey);
        }
    }
    #topicFingerprint(text) {
        return text
            .toLowerCase()
            .replace(/[^a-z0-9\s]/g, ' ')
            .split(/\s+/)
            .filter((token) => token.length > 2)
            .filter((token) => !['the', 'and', 'for', 'with', 'that', 'this', 'from', 'have', 'your', 'about'].includes(token))
            .slice(0, 8)
            .join('-');
    }
    #computePriority(envelope) {
        const text = (envelope.content.text ?? '').toLowerCase();
        if (/production\s*down|critical\s*outage|security\s*breach|data\s*breach|ransomware/i.test(text))
            return 1;
        if (/vpn|password\s*reset|locked\s*out|cannot\s*access|urgent/i.test(text))
            return 2;
        if (envelope.identity?.isVip || envelope.identity?.isOnCall)
            return 2;
        return 3;
    }
}
exports.SessionManager = SessionManager;
//# sourceMappingURL=session-manager.js.map