import type { FastifyInstance } from 'fastify';
import type { DatabaseService } from '@entclaw/db';
import type { AuthService } from '../services/auth.js';
import type { AuditService } from '../services/audit.js';
import type { AgentConfigStore } from '../services/agent-config-store.js';
import type { MCPAdminService } from '../services/mcp-admin-service.js';
export declare function registerMcpServerRoutes(deps: {
    fastify: FastifyInstance;
    auth: AuthService;
    audit: AuditService;
    db: DatabaseService;
    store: AgentConfigStore;
    mcpAdmin: MCPAdminService;
}): Promise<void>;
//# sourceMappingURL=mcp-servers.d.ts.map