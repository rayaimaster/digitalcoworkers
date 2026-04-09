"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.registerTenantRoutes = registerTenantRoutes;
const crypto_1 = __importDefault(require("crypto"));
async function requireTenantAdmin(auth, req, reply) {
    const identity = await auth.getIdentityFromAuthorization(req.headers.authorization, { tenantId: 'default' });
    if (!identity) {
        reply.status(401).send({ success: false, error: 'Unauthenticated' });
        return null;
    }
    if (!await auth.checkAccess(identity, 'manage_tenants')) {
        reply.status(403).send({ success: false, error: 'Forbidden' });
        return null;
    }
    return { identity };
}
async function registerTenantRoutes(deps) {
    const { fastify, auth, audit, db } = deps;
    fastify.get('/api/v1/admin/tenants', async (req, reply) => {
        const access = await requireTenantAdmin(auth, req, reply);
        if (!access)
            return;
        const items = await db.tenants.list();
        return reply.send({ success: true, data: items });
    });
    fastify.post('/api/v1/admin/tenants', async (req, reply) => {
        const access = await requireTenantAdmin(auth, req, reply);
        if (!access)
            return;
        const body = (req.body ?? {});
        const tenant = await db.tenants.upsert({
            id: body.id ?? crypto_1.default.randomUUID(),
            name: String(body.name ?? 'New Tenant'),
            slug: String(body.slug ?? `tenant-${Date.now().toString(36)}`),
        });
        audit.log({
            eventType: body.id ? 'tenant.updated' : 'tenant.created',
            actor: 'admin',
            tenantId: tenant?.id,
            userId: access.identity.userId,
            eventData: { tenantId: tenant?.id, updatedBy: access.identity.email },
        });
        return reply.send({ success: true, data: tenant });
    });
}
//# sourceMappingURL=tenants.js.map