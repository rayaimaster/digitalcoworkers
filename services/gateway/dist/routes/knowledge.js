"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.registerKnowledgeRoutes = registerKnowledgeRoutes;
async function requireKnowledgeAdmin(auth, req, reply) {
    const identity = await auth.getIdentityFromAuthorization(req.headers.authorization);
    if (!identity) {
        reply.status(401).send({ success: false, error: 'Unauthenticated' });
        return null;
    }
    const allowed = await auth.checkAccess(identity, 'manage_kb');
    if (!allowed) {
        reply.status(403).send({ success: false, error: 'Forbidden' });
        return null;
    }
    return identity;
}
async function proxyJson(url, init) {
    const response = await fetch(url, init);
    const payload = await response.json().catch(() => ({ error: response.statusText }));
    return { ok: response.ok, status: response.status, payload };
}
async function registerKnowledgeRoutes(deps) {
    const { fastify, auth, cfg } = deps;
    fastify.get('/api/v1/admin/kb/sources', async (req, reply) => {
        const identity = await requireKnowledgeAdmin(auth, req, reply);
        if (!identity)
            return;
        const url = new URL('/sources', cfg.services.ingestion.baseUrl);
        url.searchParams.set('tenant_id', identity.tenantId);
        const upstream = await proxyJson(url);
        if (!upstream.ok) {
            return reply.status(upstream.status).send({
                success: false,
                error: String(upstream.payload.error ?? 'Failed to load knowledge sources'),
            });
        }
        return reply.send({ success: true, items: upstream.payload.items ?? [] });
    });
    fastify.post('/api/v1/admin/kb/sources', async (req, reply) => {
        const identity = await requireKnowledgeAdmin(auth, req, reply);
        if (!identity)
            return;
        const body = (req.body ?? {});
        const upstream = await proxyJson(new URL('/sources', cfg.services.ingestion.baseUrl), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                source_type: String(body.source_type ?? ''),
                tenant_id: identity.tenantId,
                connection_config: body.connection_config ?? {},
                sync_schedule: typeof body.sync_schedule === 'string' ? body.sync_schedule : null,
            }),
        });
        if (!upstream.ok) {
            return reply.status(upstream.status).send({
                success: false,
                error: String(upstream.payload.error ?? 'Failed to create knowledge source'),
            });
        }
        return reply.send({ success: true, data: upstream.payload });
    });
    fastify.delete('/api/v1/admin/kb/sources/:sourceId', async (req, reply) => {
        const identity = await requireKnowledgeAdmin(auth, req, reply);
        if (!identity)
            return;
        const url = new URL(`/sources/${req.params.sourceId}`, cfg.services.ingestion.baseUrl);
        url.searchParams.set('tenant_id', identity.tenantId);
        const upstream = await proxyJson(url, { method: 'DELETE' });
        if (!upstream.ok) {
            return reply.status(upstream.status).send({
                success: false,
                error: String(upstream.payload.error ?? 'Failed to delete knowledge source'),
            });
        }
        return reply.send({ success: true, data: upstream.payload });
    });
    fastify.post('/api/v1/admin/kb/sources/:sourceId/ingest', async (req, reply) => {
        const identity = await requireKnowledgeAdmin(auth, req, reply);
        if (!identity)
            return;
        const upstream = await proxyJson(new URL(`/sources/${req.params.sourceId}/ingest`, cfg.services.ingestion.baseUrl), {
            method: 'POST',
        });
        if (!upstream.ok) {
            return reply.status(upstream.status).send({
                success: false,
                error: String(upstream.payload.error ?? 'Failed to trigger knowledge ingestion'),
            });
        }
        return reply.send({ success: true, data: upstream.payload });
    });
}
//# sourceMappingURL=knowledge.js.map