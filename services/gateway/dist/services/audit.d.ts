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
export declare class AuditService {
    private logger;
    constructor(logger: pino.Logger);
    log(entry: AuditEntry): void;
}
export {};
//# sourceMappingURL=audit.d.ts.map