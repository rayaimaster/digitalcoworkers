import type { FastifyInstance } from 'fastify';
import type { DatabaseService } from '@entclaw/db';
import type { AuthService } from '../services/auth.js';
import type { AuditService } from '../services/audit.js';
export declare function registerUserRoutes(deps: {
    fastify: FastifyInstance;
    auth: AuthService;
    audit: AuditService;
    db: DatabaseService;
}): Promise<void>;
//# sourceMappingURL=users.d.ts.map