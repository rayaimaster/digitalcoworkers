"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.registerUserRoutes = registerUserRoutes;
const crypto_1 = __importDefault(require("crypto"));
function resolveRequestedTenant(req, fallbackTenantId) {
    const query = (req.query ?? {});
    return String(query.tenantId ?? fallbackTenantId);
}
async function requireUserAdmin(auth, req, reply) {
    const bootstrapTenantId = String((req.query ?? {}).tenantId ?? 'default');
    const identity = await auth.getIdentityFromAuthorization(req.headers.authorization, { tenantId: bootstrapTenantId });
    if (!identity) {
        reply.status(401).send({ success: false, error: 'Unauthenticated' });
        return null;
    }
    if (!await auth.checkAccess(identity, 'manage_users')) {
        reply.status(403).send({ success: false, error: 'Forbidden' });
        return null;
    }
    const canCrossTenant = await auth.checkAccess(identity, 'manage_tenants');
    return { identity, canCrossTenant };
}
function normalizeRole(value) {
    return value === 'platform_admin' || value === 'tenant_admin' || value === 'it_admin' || value === 'it_agent'
        ? value
        : 'end_user';
}
async function registerUserRoutes(deps) {
    const { fastify, auth, audit, db } = deps;
    fastify.get('/api/v1/admin/users', async (req, reply) => {
        const access = await requireUserAdmin(auth, req, reply);
        if (!access)
            return;
        const tenantId = access.canCrossTenant ? resolveRequestedTenant(req, access.identity.tenantId) : access.identity.tenantId;
        const items = await db.users.listByTenant(tenantId);
        return reply.send({ success: true, data: items });
    });
    fastify.post('/api/v1/admin/users', async (req, reply) => {
        const access = await requireUserAdmin(auth, req, reply);
        if (!access)
            return;
        const body = (req.body ?? {});
        const tenantId = access.canCrossTenant
            ? String(body.tenantId ?? resolveRequestedTenant(req, access.identity.tenantId))
            : access.identity.tenantId;
        if (!access.canCrossTenant && body.tenantId && body.tenantId !== access.identity.tenantId) {
            return reply.status(403).send({ success: false, error: 'Cross-tenant user updates are not allowed' });
        }
        const user = await db.users.upsert({
            id: body.id ?? crypto_1.default.randomUUID(),
            tenantId,
            email: String(body.email ?? ''),
            displayName: String(body.displayName ?? body.email ?? 'User'),
            department: typeof body.department === 'string' ? body.department : undefined,
            role: normalizeRole(body.role),
            externalId: typeof body.externalId === 'string' ? body.externalId : undefined,
        });
        audit.log({
            eventType: body.id ? 'user.updated' : 'user.created',
            actor: 'admin',
            tenantId,
            userId: access.identity.userId,
            eventData: { managedUserId: user?.id, updatedBy: access.identity.email, role: user?.role },
        });
        return reply.send({ success: true, data: user });
    });
}
//# sourceMappingURL=users.js.map