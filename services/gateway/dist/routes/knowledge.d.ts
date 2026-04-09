import type { FastifyInstance } from 'fastify';
import type { AuthService } from '../services/auth.js';
import type { Config } from '../config/index.js';
export declare function registerKnowledgeRoutes(deps: {
    fastify: FastifyInstance;
    auth: AuthService;
    cfg: Config;
}): Promise<void>;
//# sourceMappingURL=knowledge.d.ts.map