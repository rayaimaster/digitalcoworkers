/**
 * SessionManager — Redis-backed conversation state machine
 */
import Redis from 'ioredis';
import { nanoid } from 'nanoid';
import type pino from 'pino';
import type { Session, SessionState, Message, InboundEnvelope, Priority } from '@entclaw/types';
import { AuditService } from './audit.js';

interface SessionManagerDeps {
  redisUrl: string;
  log: pino.Logger;
  audit: AuditService;
}

const STATE_TTL = 1800;
const CONTINUITY_STATES: SessionState[] = ['created', 'active', 'awaiting_tool', 'awaiting_human', 'human_active'];
type RedisClient = any;

export class SessionManager {
  private redis: RedisClient;
  private log: pino.Logger;
  private audit: AuditService;

  constructor({ redisUrl, log, audit }: SessionManagerDeps) {
    this.redis = new Redis(redisUrl, { lazyConnect: true, maxRetriesPerRequest: 3 });
    this.log = log;
    this.audit = audit;
  }

  async connect() { await this.redis.connect(); }
  async disconnect() { await this.redis.quit(); }
  isHealthy() { return this.redis.status === 'ready'; }

  private key(tenantId: string, threadId: string) { return `session:${tenantId}:${threadId}`; }
  private threadAliasKey(tenantId: string, threadId: string) { return `session_thread:${tenantId}:${threadId}`; }
  private continuityAliasKey(tenantId: string, userId: string, topic: string) {
    return `session_alias:${tenantId}:${userId}:${topic}`;
  }

  async getOrCreate(envelope: InboundEnvelope): Promise<Session> {
    const directKey = this.key(envelope.tenantId, envelope.threadId);
    const directRaw = await this.redis.get(directKey);
    if (directRaw) return JSON.parse(directRaw) as Session;

    const linkedKey = await this.redis.get(this.threadAliasKey(envelope.tenantId, envelope.threadId));
    if (linkedKey) {
      const linkedRaw = await this.redis.get(linkedKey);
      if (linkedRaw) {
        const linkedSession = JSON.parse(linkedRaw) as Session;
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
    const sessionId = envelope.channelId === 'web' ? envelope.threadId : nanoid();
    const session: Session = {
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

  async get(tenantId: string, threadId: string): Promise<Session | null> {
    const resolvedKey = await this.#resolveThreadKey(tenantId, threadId);
    if (!resolvedKey) return null;
    const raw = await this.redis.get(resolvedKey);
    return raw ? (JSON.parse(raw) as Session) : null;
  }

  async getById(sessionId: string): Promise<Session | null> {
    const key = await this.redis.get(`session_id:${sessionId}`);
    if (!key) return null;
    const raw = await this.redis.get(key);
    return raw ? (JSON.parse(raw) as Session) : null;
  }

  async updateState(sessionId: string, state: SessionState, extra?: Partial<Session>): Promise<void> {
    const session = await this.getById(sessionId);
    if (!session) throw new Error(`Session ${sessionId} not found`);
    const updated: Session = { ...session, ...extra, state, updatedAt: new Date() };
    await this.#save(this.key(updated.tenantId, updated.threadId), updated);
  }

  async appendMessage(sessionId: string, message: Message): Promise<void> {
    const session = await this.getById(sessionId);
    if (!session) throw new Error(`Session ${sessionId} not found`);
    session.messages.push(message);
    if (session.messages.length > 100) session.messages = session.messages.slice(-100);
    session.updatedAt = new Date();
    await this.#save(this.key(session.tenantId, session.threadId), session);
  }

  async setAgentType(sessionId: string, agentType: string): Promise<void> {
    const session = await this.getById(sessionId);
    if (!session) return;
    session.agentType = agentType as Session['agentType'];
    session.updatedAt = new Date();
    await this.#save(this.key(session.tenantId, session.threadId), session);
  }

  async resolve(sessionId: string): Promise<void> {
    const session = await this.getById(sessionId);
    if (!session) return;
    const updated: Session = { ...session, state: 'resolved', updatedAt: new Date() };
    await this.#save(this.key(session.tenantId, session.threadId), updated);
    this.audit.log({ eventType: 'session.resolved', sessionId, tenantId: session.tenantId, actor: 'agent', eventData: {} });
    this.log.info({ sessionId }, 'Session resolved');
  }

  async listActive(tenantId: string, limit = 50): Promise<Session[]> {
    const pattern = `session:${tenantId}:*`;
    const keys = await this.redis.keys(pattern);
    const raw = keys.length ? await this.redis.mget(keys.slice(0, limit)) : [];
    const results: Session[] = [];

    for (const item of raw) {
      if (item) results.push(JSON.parse(item) as Session);
    }

    return results;
  }

  async #save(key: string, session: Session): Promise<void> {
    await this.redis.setex(key, STATE_TTL, JSON.stringify(session));
    await this.redis.setex(`session_id:${session.id}`, STATE_TTL, key);
    await this.redis.setex(this.threadAliasKey(session.tenantId, session.threadId), STATE_TTL, key);
  }

  async #resolveThreadKey(tenantId: string, threadId: string): Promise<string | null> {
    const directKey = this.key(tenantId, threadId);
    const direct = await this.redis.get(directKey);
    if (direct) return directKey;
    return await this.redis.get(this.threadAliasKey(tenantId, threadId));
  }

  async #findContinuationSession(envelope: InboundEnvelope): Promise<{ key: string; session: Session } | null> {
    const userId = envelope.identity?.userId ?? envelope.userId;
    const topic = this.#topicFingerprint(envelope.content.text ?? '');
    if (!userId || !topic) return null;

    const candidateKey = await this.redis.get(this.continuityAliasKey(envelope.tenantId, userId, topic));
    if (!candidateKey) return null;

    const raw = await this.redis.get(candidateKey);
    if (!raw) return null;

    const session = JSON.parse(raw) as Session;
    if (!CONTINUITY_STATES.includes(session.state)) return null;

    return { key: candidateKey, session };
  }

  async #touchContinuation(primaryKey: string, session: Session, envelope: InboundEnvelope): Promise<void> {
    const userId = envelope.identity?.userId ?? envelope.userId;
    const topic = this.#topicFingerprint(envelope.content.text ?? '');
    if (!userId || !topic) return;

    await this.redis.setex(this.threadAliasKey(envelope.tenantId, envelope.threadId), STATE_TTL, primaryKey);
    await this.redis.setex(this.continuityAliasKey(envelope.tenantId, userId, topic), STATE_TTL, primaryKey);

    if (session.userId !== userId) {
      await this.redis.setex(this.continuityAliasKey(envelope.tenantId, session.userId, topic), STATE_TTL, primaryKey);
    }
  }

  #topicFingerprint(text: string): string {
    return text
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((token) => token.length > 2)
      .filter((token) => !['the', 'and', 'for', 'with', 'that', 'this', 'from', 'have', 'your', 'about'].includes(token))
      .slice(0, 8)
      .join('-');
  }

  #computePriority(envelope: InboundEnvelope): Priority {
    const text = (envelope.content.text ?? '').toLowerCase();
    if (/production\s*down|critical\s*outage|security\s*breach|data\s*breach|ransomware/i.test(text)) return 1;
    if (/vpn|password\s*reset|locked\s*out|cannot\s*access|urgent/i.test(text)) return 2;
    if (envelope.identity?.isVip || envelope.identity?.isOnCall) return 2;
    return 3;
  }
}
