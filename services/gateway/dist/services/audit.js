"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.AuditService = void 0;
class AuditService {
    logger;
    constructor(logger) {
        this.logger = logger;
    }
    log(entry) {
        // Fire-and-forget write to PostgreSQL via the gateway's DB client
        // In production: batch via a write-ahead queue to avoid blocking
        this.logger.info({ eventType: entry.eventType, sessionId: entry.sessionId, tenantId: entry.tenantId, actor: entry.actor }, '[AUDIT]');
    }
}
exports.AuditService = AuditService;
//# sourceMappingURL=audit.js.map