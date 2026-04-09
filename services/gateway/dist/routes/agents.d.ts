import type { FastifyInstance } from 'fastify';
import type { AgentConfigStore } from '../services/agent-config-store.js';
import type { AuthService } from '../services/auth.js';
import type { AuditService } from '../services/audit.js';
export declare function registerAgentAdminRoutes(deps: {
    fastify: FastifyInstance;
    auth: AuthService;
    audit: AuditService;
    store: AgentConfigStore;
}): Promise<void>;
//# sourceMappingURL=agents.d.ts.map