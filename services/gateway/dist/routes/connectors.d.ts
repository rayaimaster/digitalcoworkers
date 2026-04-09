import type { FastifyInstance } from 'fastify';
import type { DatabaseService } from '@entclaw/db';
import type { AuthService } from '../services/auth.js';
import type { AuditService } from '../services/audit.js';
export declare function registerConnectorRoutes(deps: {
    fastify: FastifyInstance;
    auth: AuthService;
    audit: AuditService;
    db: DatabaseService;
}): Promise<void>;
//# sourceMappingURL=connectors.d.ts.map