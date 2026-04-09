"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.registerAgentAdminRoutes = registerAgentAdminRoutes;
function parseAgentType(value) {
    return value === 'triage' || value === 'resolver' || value === 'escalation'
        ? value
        : null;
}
async function resolveAgentAdmin(auth, req, reply, action) {
    const query = (req.query ?? {});
    const tenantId = String(query.tenantId ?? 'default');
    const identity = await auth.getIdentityFromAuthorization(req.headers.authorization, { tenantId });
    if (!identity) {
        reply.status(401).send({ success: false, error: 'Unauthenticated' });
        return null;
    }
    const allowed = await auth.checkAccess(identity, action);
    if (!allowed) {
        reply.status(403).send({ success: false, error: 'Forbidden' });
        return null;
    }
    return { identity, tenantId };
}
async function registerAgentAdminRoutes(deps) {
    const { fastify, auth, audit, store } = deps;
    fastify.get('/api/v1/admin/agents/tools', async (req, reply) => {
        const access = await resolveAgentAdmin(auth, req, reply, 'view_dashboard');
        if (!access)
            return;
        return reply.send({ success: true, data: await store.listToolCatalog(access.tenantId) });
    });
    fastify.get('/api/v1/admin/agents', async (req, reply) => {
        const access = await resolveAgentAdmin(auth, req, reply, 'view_dashboard');
        if (!access)
            return;
        const configs = await store.getAll(access.tenantId);
        return reply.send({ success: true, data: configs });
    });
    fastify.get('/api/v1/admin/agents/:agentType', async (req, reply) => {
        const access = await resolveAgentAdmin(auth, req, reply, 'view_dashboard');
        if (!access)
            return;
        const agentType = parseAgentType(req.params.agentType);
        if (!agentType) {
            return reply.status(404).send({ success: false, error: 'Unknown agent type' });
        }
        const config = await store.get(access.tenantId, agentType);
        return reply.send({ success: true, data: config });
    });
    fastify.put('/api/v1/admin/agents/:agentType', async (req, reply) => {
        const access = await resolveAgentAdmin(auth, req, reply, 'manage_agents');
        if (!access)
            return;
        const agentType = parseAgentType(req.params.agentType);
        if (!agentType) {
            return reply.status(404).send({ success: false, error: 'Unknown agent type' });
        }
        const updated = await store.update(access.tenantId, agentType, (req.body ?? {}), access.identity.email);
        audit.log({
            eventType: 'agent.config.updated',
            tenantId: access.tenantId,
            userId: access.identity.userId,
            actor: 'admin',
            eventData: { agentType, updatedBy: access.identity.email },
        });
        return reply.send({ success: true, data: updated });
    });
    fastify.post('/api/v1/admin/agents/:agentType/reset', async (req, reply) => {
        const access = await resolveAgentAdmin(auth, req, reply, 'manage_agents');
        if (!access)
            return;
        const agentType = parseAgentType(req.params.agentType);
        if (!agentType) {
            return reply.status(404).send({ success: false, error: 'Unknown agent type' });
        }
        const reset = await store.reset(access.tenantId, agentType, access.identity.email);
        audit.log({
            eventType: 'agent.config.reset',
            tenantId: access.tenantId,
            userId: access.identity.userId,
            actor: 'admin',
            eventData: { agentType, updatedBy: access.identity.email },
        });
        return reply.send({ success: true, data: reset });
    });
}
//# sourceMappingURL=agents.js.map