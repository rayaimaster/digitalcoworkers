import type { FastifyInstance } from 'fastify';
import type { DatabaseService } from '@entclaw/db';
import type { AuthService } from '../services/auth.js';
import type { AuditService } from '../services/audit.js';
export declare function registerIntegrationRoutes(deps: {
    fastify: FastifyInstance;
    auth: AuthService;
    audit: AuditService;
    db: DatabaseService;
}): Promise<void>;
//# sourceMappingURL=integrations.d.ts.map