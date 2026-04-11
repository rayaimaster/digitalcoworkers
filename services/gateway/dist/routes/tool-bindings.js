"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.registerToolBindingRoutes = registerToolBindingRoutes;
function requestedTenant(req, fallbackTenantId) {
    const query = (req.query ?? {});
    return String(query.tenantId ?? fallbackTenantId);
}
async function requireBindingAdmin(auth, req, reply) {
    const bootstrapTenantId = requestedTenant(req, 'default');
    const identity = await auth.getIdentityFromAuthorization(req.headers.authorization, { tenantId: bootstrapTenantId });
    if (!identity) {
        reply.status(401).send({ success: false, error: 'Unauthenticated' });
        return null;
    }
    if (!await auth.checkAccess(identity, 'manage_mcp_servers')) {
        reply.status(403).send({ success: false, error: 'Forbidden' });
        return null;
    }
    const canCrossTenant = await auth.checkAccess(identity, 'manage_tenants');
    return { identity, tenantId: canCrossTenant ? requestedTenant(req, identity.tenantId) : identity.tenantId };
}
async function registerToolBindingRoutes(deps) {
    const { fastify, auth, audit, db } = deps;
    fastify.get('/api/v1/admin/tools/bindings', async (req, reply) => {
        const access = await requireBindingAdmin(auth, req, reply);
        if (!access)
            return;
        return reply.send({ success: true, data: await db.toolBindings.list(access.tenantId) });
    });
    fastify.put('/api/v1/admin/tools/bindings', async (req, reply) => {
        const access = await requireBindingAdmin(auth, req, reply);
        if (!access)
            return;
        const body = (req.body ?? {});
        const payload = Array.isArray(body.bindings) ? body.bindings : [];
        const saved = [];
        for (const candidate of payload) {
            const toolName = String(candidate.toolName ?? '').trim();
            if (!toolName)
                continue;
            if (candidate.backendKind === 'direct' && candidate.integrationTargetId) {
                const integration = await db.integrations.get(access.tenantId, candidate.integrationTargetId);
                if (!integration) {
                    return reply.status(400).send({ success: false, error: `Unknown integration target for ${toolName}` });
                }
            }
            if (candidate.backendKind === 'mcp' && candidate.mcpServerId) {
                const server = await db.mcpServers.get(access.tenantId, candidate.mcpServerId);
                if (!server) {
                    return reply.status(400).send({ success: false, error: `Unknown MCP server for ${toolName}` });
                }
            }
            saved.push(await db.toolBindings.upsert(access.tenantId, {
                id: candidate.id ?? `${access.tenantId}:${toolName}`,
                toolName,
                backendKind: candidate.backendKind ?? 'direct',
                integrationTargetId: candidate.integrationTargetId,
                mcpServerId: candidate.mcpServerId,
                remoteToolName: typeof candidate.remoteToolName === 'string' ? candidate.remoteToolName : undefined,
                namespace: typeof candidate.namespace === 'string' ? candidate.namespace : undefined,
                enabled: typeof candidate.enabled === 'boolean' ? candidate.enabled : true,
                healthStatus: candidate.healthStatus ?? 'unknown',
                readOnly: typeof candidate.readOnly === 'boolean' ? candidate.readOnly : undefined,
                updatedBy: access.identity.email,
            }));
        }
        audit.log({
            eventType: 'tool.binding.updated',
            actor: 'admin',
            tenantId: access.tenantId,
            userId: access.identity.userId,
            eventData: { updatedBy: access.identity.email, count: saved.length },
        });
        return reply.send({ success: true, data: saved });
    });
}
//# sourceMappingURL=tool-bindings.js.map