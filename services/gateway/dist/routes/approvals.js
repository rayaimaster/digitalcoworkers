"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.registerApprovalRoutes = registerApprovalRoutes;
async function requireApprovalAccess(auth, req, reply, action) {
    const query = (req.query ?? {});
    const tenantId = String(query.tenantId ?? 'default');
    const identity = await auth.getIdentityFromAuthorization(req.headers.authorization, { tenantId });
    if (!identity) {
        reply.status(401).send({ success: false, error: 'Unauthenticated' });
        return null;
    }
    if (!await auth.checkAccess(identity, action)) {
        reply.status(403).send({ success: false, error: 'Forbidden' });
        return null;
    }
    return { identity, tenantId };
}
async function registerApprovalRoutes(deps) {
    const { fastify, auth, audit, db, nats } = deps;
    fastify.get('/api/v1/admin/approvals', async (req, reply) => {
        const access = await requireApprovalAccess(auth, req, reply, 'view_dashboard');
        if (!access)
            return;
        const query = (req.query ?? {});
        const items = await db.approvals.list(access.tenantId, query.status ? query.status : undefined);
        return reply.send({ success: true, data: items });
    });
    fastify.post('/api/v1/admin/approvals', async (req, reply) => {
        const access = await requireApprovalAccess(auth, req, reply, 'approve_action');
        if (!access)
            return;
        const body = (req.body ?? {});
        if (!body.id || !body.status) {
            return reply.status(400).send({ success: false, error: 'Approval id and status are required' });
        }
        const updated = await db.approvals.resolve(body.id, body.status, access.identity.email, body.notes);
        if (updated) {
            await nats.publish('approval.resolved', {
                sessionId: updated.sessionId,
                approvalId: updated.id,
                toolName: updated.toolName,
                status: updated.status,
                resolvedBy: updated.resolvedBy,
                resolutionNotes: updated.resolutionNotes,
            });
            if (updated.status === 'approved') {
                await nats.publish('tool.approved', {
                    sessionId: updated.sessionId,
                    approvalId: updated.id,
                    toolName: updated.toolName,
                    resolvedBy: updated.resolvedBy,
                });
                await nats.publish('tool.approved.runtime', {
                    sessionId: updated.sessionId,
                    approvalId: updated.id,
                    toolName: updated.toolName,
                    resolvedBy: updated.resolvedBy,
                    payload: updated.payload,
                    requestedByAgent: updated.requestedByAgent,
                    tenantId: updated.tenantId,
                });
            }
            if (updated.status === 'denied' || updated.status === 'expired') {
                await nats.publish('tool.denied', {
                    sessionId: updated.sessionId,
                    approvalId: updated.id,
                    toolName: updated.toolName,
                    reason: updated.status,
                    resolvedBy: updated.resolvedBy,
                });
            }
        }
        audit.log({
            eventType: 'approval.resolved',
            actor: 'admin',
            tenantId: access.tenantId,
            userId: access.identity.userId,
            eventData: { approvalId: body.id, status: body.status, resolvedBy: access.identity.email },
        });
        return reply.send({ success: true, data: updated });
    });
}
//# sourceMappingURL=approvals.js.map