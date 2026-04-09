import type { FastifyInstance } from 'fastify';
import { type AuthService } from '../services/auth.js';
import type { AuditService } from '../services/audit.js';
export declare function registerAuthRoutes(deps: {
    fastify: FastifyInstance;
    auth: AuthService;
    audit: AuditService;
}): Promise<void>;
//# sourceMappingURL=auth.d.ts.map