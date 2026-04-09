/**
 * Gateway HTTP + WebSocket routes
 */
import type { FastifyInstance } from 'fastify';
import type { MessageRouter } from '../services/message-router.js';
import type { SessionManager } from '../services/session-manager.js';
import type { AuthService } from '../services/auth.js';
import type { AuditService } from '../services/audit.js';
import type { NATSBus } from '../services/nats-bus.js';
import type { Config } from '../config/index.js';
export declare function registerRoutes(deps: {
    fastify: FastifyInstance<any>;
    router: MessageRouter;
    session: SessionManager;
    auth: AuthService;
    audit: AuditService;
    nats: NATSBus;
    cfg: Config;
    channels?: {
        handleSlackEvent?: (body: Record<string, unknown>) => Promise<void>;
        handleTeamsEvent?: (body: Record<string, unknown>) => Promise<void>;
    };
}): Promise<void>;
//# sourceMappingURL=index.d.ts.map