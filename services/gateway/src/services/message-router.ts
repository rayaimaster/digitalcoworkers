/**
 * MessageRouter — normalizes inbound messages, resolves identity,
 * assigns priority, and dispatches to the agent runtime via NATS.
 */
import { nanoid } from 'nanoid';
import type pino from 'pino';
import type { InboundEnvelope, Message, Session } from '@entclaw/types';
import type { SessionManager } from './session-manager.js';
import type { AuthService } from './auth.js';
import type { NATSBus } from './nats-bus.js';
import type { AuditService } from './audit.js';

interface RouterDeps {
  session: SessionManager;
  auth: AuthService;
  nats: NATSBus;
  audit: AuditService;
  log: pino.Logger;
}

export class MessageRouter {
  private session: SessionManager;
  private auth: AuthService;
  private nats: NATSBus;
  private audit: AuditService;
  private log: pino.Logger;

  constructor(deps: RouterDeps) {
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
  async route(envelope: InboundEnvelope): Promise<Session> {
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
    const userMessage: Message = {
      id: nanoid(),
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
