"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.registerAnalyticsRoutes = registerAnalyticsRoutes;
async function registerAnalyticsRoutes(deps) {
    const { fastify, auth } = deps;
    fastify.get("/api/v1/admin/analytics/summary", async (req, reply) => {
        const identity = await auth.getIdentityFromAuthorization(req.headers.authorization);
        if (!identity)
            return reply.status(401).send({ success: false, error: "Unauthenticated" });
        if (!await auth.checkAccess(identity, "view_dashboard"))
            return reply.status(403).send({ success: false, error: "Forbidden" });
        return reply.send({ success: true, data: { deflectionRate: 0, avgResponseMs: 0, resolvedToday: 0, activeSessions: 0, slaCompliance: 100, topCategories: [], sessionsByDay: [] } });
    });
    fastify.get("/api/v1/admin/analytics/sessions", async (req, reply) => {
        const identity = await auth.getIdentityFromAuthorization(req.headers.authorization);
        if (!identity)
            return reply.status(401).send({ success: false, error: "Unauthenticated" });
        if (!await auth.checkAccess(identity, "view_dashboard"))
            return reply.status(403).send({ success: false, error: "Forbidden" });
        const { page = "1", pageSize = "20" } = req.query;
        return { success: true, items: [], total: 0, page: Number(page), pageSize: Number(pageSize) };
    });
    fastify.get("/api/v1/admin/audit", async (req, reply) => {
        const identity = await auth.getIdentityFromAuthorization(req.headers.authorization);
        if (!identity)
            return reply.status(401).send({ success: false, error: "Unauthenticated" });
        if (!await auth.checkAccess(identity, "view_audit"))
            return reply.status(403).send({ success: false, error: "Forbidden" });
        const { tenantId, eventType, from, to, page = "1" } = req.query;
        fastify.log.info({ tenantId, eventType, from, to, page }, "[Audit] Search");
        return { success: true, items: [], total: 0 };
    });
}
//# sourceMappingURL=analytics.js.map