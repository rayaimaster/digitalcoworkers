import type { FastifyInstance } from 'fastify';
import type { DatabaseService } from '@entclaw/db';
import type { AuthService } from '../services/auth.js';
import type { AuditService } from '../services/audit.js';
import type { NATSBus } from '../services/nats-bus.js';
export declare function registerApprovalRoutes(deps: {
    fastify: FastifyInstance;
    auth: AuthService;
    audit: AuditService;
    db: DatabaseService;
    nats: NATSBus;
}): Promise<void>;
//# sourceMappingURL=approvals.d.ts.map