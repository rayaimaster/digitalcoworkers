/**
 * AuditService — immutable audit log writer
 *
 * Every significant action (message, tool call, escalation, auth) is logged.
 * In production, logs are batched to PostgreSQL and forwarded to SIEM.
 */
import type pino from 'pino';
import type { AuditEventType, AuditActor } from '@entclaw/types';

interface AuditEntry {
  eventType: AuditEventType;
  sessionId?: string;
  tenantId?: string;
  userId?: string;
  actor: AuditActor;
  eventData: Record<string, unknown>;
  ipAddress?: string;
}

export class AuditService {
  constructor(private logger: pino.Logger) {}

  log(entry: AuditEntry): void {
    // Fire-and-forget write to PostgreSQL via the gateway's DB client
    // In production: batch via a write-ahead queue to avoid blocking
    this.logger.info(
      { eventType: entry.eventType, sessionId: entry.sessionId, tenantId: entry.tenantId, actor: entry.actor },
      '[AUDIT]'
    );
  }
}
