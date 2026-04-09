/**
 * Analytics Dashboard API
 */
import type { FastifyInstance } from "fastify";
import type { AuthService } from "../services/auth.js";
export declare function registerAnalyticsRoutes(deps: {
    fastify: FastifyInstance;
    auth: AuthService;
}): Promise<void>;
//# sourceMappingURL=analytics.d.ts.map