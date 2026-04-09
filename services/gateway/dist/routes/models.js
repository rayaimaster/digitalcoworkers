"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.registerModelRoutes = registerModelRoutes;
const crypto_1 = __importDefault(require("crypto"));
async function requireModelAdmin(auth, req, reply) {
    const query = (req.query ?? {});
    const tenantId = String(query.tenantId ?? 'default');
    const identity = await auth.getIdentityFromAuthorization(req.headers.authorization, { tenantId });
    if (!identity) {
        reply.status(401).send({ success: false, error: 'Unauthenticated' });
        return null;
    }
    if (!await auth.checkAccess(identity, 'manage_models')) {
        reply.status(403).send({ success: false, error: 'Forbidden' });
        return null;
    }
    return { identity, tenantId };
}
async function registerModelRoutes(deps) {
    const { fastify, auth, audit, db } = deps;
    fastify.get('/api/v1/admin/models', async (req, reply) => {
        const access = await requireModelAdmin(auth, req, reply);
        if (!access)
            return;
        const rules = await db.models.list(access.tenantId);
        return reply.send({ success: true, data: rules });
    });
    fastify.put('/api/v1/admin/models', async (req, reply) => {
        const access = await requireModelAdmin(auth, req, reply);
        if (!access)
            return;
        const body = (req.body ?? {});
        const payload = Array.isArray(body.rules) ? body.rules : [body];
        const saved = [];
        for (const rule of payload) {
            const result = await db.models.upsert({
                id: rule.id ?? crypto_1.default.randomUUID(),
                tenantId: rule.scope === 'global' ? undefined : access.tenantId,
                scope: rule.scope ?? 'tenant',
                agentType: rule.agentType,
                provider: rule.provider ?? 'azure-openai',
                model: rule.model ?? 'gpt-4o',
                fallbackChain: Array.isArray(rule.fallbackChain) ? rule.fallbackChain.map(String) : ['gpt-4o-mini'],
                conditions: rule.conditions ?? {},
                enabled: typeof rule.enabled === 'boolean' ? rule.enabled : true,
                updatedBy: access.identity.email,
            });
            if (result)
                saved.push(result);
        }
        audit.log({
            eventType: 'model.routing.updated',
            actor: 'admin',
            tenantId: access.tenantId,
            userId: access.identity.userId,
            eventData: { updatedBy: access.identity.email, count: saved.length },
        });
        return reply.send({ success: true, data: saved });
    });
}
//# sourceMappingURL=models.js.map