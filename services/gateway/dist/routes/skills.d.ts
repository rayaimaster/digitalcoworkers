import type { FastifyInstance } from 'fastify';
import type { AuthService } from '../services/auth.js';
import type { AuditService } from '../services/audit.js';
import type { DatabaseService } from '@entclaw/db';
export declare function registerSkillRoutes(deps: {
    fastify: FastifyInstance;
    auth: AuthService;
    audit: AuditService;
    db: DatabaseService;
}): Promise<void>;
//# sourceMappingURL=skills.d.ts.map