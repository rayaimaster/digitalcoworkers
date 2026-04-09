"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.registerRoutes = registerRoutes;
const nanoid_1 = require("nanoid");
const ACTIVE_SESSION_STATES = [
    'created',
    'active',
    'awaiting_tool',
    'awaiting_human',
    'human_active',
    'resolved',
    'closed',
    'expired',
];
function isSessionState(value) {
    return typeof value === 'string' && ACTIVE_SESSION_STATES.includes(value);
}
function buildRealtimeEvent(type, sessionId, payload) {
    return JSON.stringify({
        type,
        sessionId,
        payload,
        timestamp: new Date().toISOString(),
    });
}
async function resolveIdentity(auth, req, reply, fallback = {}) {
    const identity = await auth.getIdentityFromAuthorization(req.headers.authorization, fallback);
    if (!identity) {
        reply.status(401).send({ success: false, error: 'Unauthenticated' });
        return null;
    }
    return identity;
}
async function canAccessSession(auth, identity, sessionRecord) {
    if (identity.tenantId !== sessionRecord.tenantId)
        return false;
    if (identity.userId === sessionRecord.userId || identity.email === sessionRecord.userId)
        return true;
    return auth.checkAccess(identity, 'view_dashboard');
}
async function registerRoutes(deps) {
    const { fastify, router, session, auth, audit, nats, channels } = deps;
    const socketsBySession = new Map();
    const registerSocket = (sessionId, socket) => {
        const sockets = socketsBySession.get(sessionId) ?? new Set();
        sockets.add(socket);
        socketsBySession.set(sessionId, sockets);
    };
    const unregisterSocket = (sessionId, socket) => {
        const sockets = socketsBySession.get(sessionId);
        if (!sockets)
            return;
        sockets.delete(socket);
        if (sockets.size === 0) {
            socketsBySession.delete(sessionId);
        }
    };
    const broadcastToSession = (sessionId, type, payload) => {
        const sockets = socketsBySession.get(sessionId);
        if (!sockets?.size)
            return;
        const body = buildRealtimeEvent(type, sessionId, payload);
        for (const socket of sockets) {
            try {
                socket.send(body);
            }
            catch (err) {
                fastify.log.warn({ err, sessionId, type }, 'Failed to send realtime event to websocket client');
            }
        }
    };
    const persistAssistantMessage = async (payload) => {
        const sessionId = typeof payload.sessionId === 'string' ? payload.sessionId : '';
        const message = typeof payload.message === 'string' ? payload.message : '';
        if (!sessionId || !message)
            return;
        const assistantMessage = {
            id: (0, nanoid_1.nanoid)(),
            sessionId,
            role: 'assistant',
            content: { text: message },
            createdAt: new Date(),
        };
        await session.appendMessage(sessionId, assistantMessage);
    };
    const relayEvent = async (type, payload) => {
        const sessionId = typeof payload.sessionId === 'string' ? payload.sessionId : '';
        if (!sessionId)
            return;
        if (type === 'agent.done') {
            try {
                await persistAssistantMessage(payload);
            }
            catch (err) {
                fastify.log.warn({ err, sessionId }, 'Failed to persist assistant message');
            }
        }
        if (type === 'session.updated' && isSessionState(payload.state)) {
            try {
                await session.updateState(sessionId, payload.state);
            }
            catch (err) {
                fastify.log.warn({ err, sessionId, state: payload.state }, 'Failed to update session state from runtime event');
            }
        }
        if (type === 'session.updated' && typeof payload.agentType === 'string') {
            try {
                await session.setAgentType(sessionId, payload.agentType);
            }
            catch (err) {
                fastify.log.warn({ err, sessionId, agentType: payload.agentType }, 'Failed to update session agent type from runtime event');
            }
        }
        if (type === 'agent.error') {
            const error = typeof payload.message === 'string' ? payload.message : 'Agent error';
            broadcastToSession(sessionId, 'error', { ...payload, error });
            return;
        }
        broadcastToSession(sessionId, type, payload);
    };
    await Promise.all([
        nats.subscribe('agent.thinking', async (payload) => relayEvent('agent.thinking', payload)),
        nats.subscribe('agent.stream', async (payload) => relayEvent('agent.stream', payload)),
        nats.subscribe('agent.tool_call', async (payload) => relayEvent('agent.tool_call', payload)),
        nats.subscribe('agent.tool_result', async (payload) => relayEvent('agent.tool_result', payload)),
        nats.subscribe('agent.done', async (payload) => relayEvent('agent.done', payload)),
        nats.subscribe('agent.error', async (payload) => relayEvent('agent.error', payload)),
        nats.subscribe('approval.required', async (payload) => relayEvent('approval.required', payload)),
        nats.subscribe('approval.resolved', async (payload) => relayEvent('approval.resolved', payload)),
        nats.subscribe('tool.denied', async (payload) => relayEvent('tool.denied', payload)),
        nats.subscribe('tool.approved', async (payload) => relayEvent('tool.approved', payload)),
        nats.subscribe('session.updated', async (payload) => relayEvent('session.updated', payload)),
    ]);
    fastify.get('/health', async () => ({
        status: 'ok', service: 'gateway', version: '1.0.0',
    }));
    fastify.post('/api/v1/chat/message', async (req, reply) => {
        const body = req.body;
        const identity = await resolveIdentity(auth, req, reply, {
            tenantId: String(body.tenantId ?? 'default'),
            userId: String(body.userId ?? 'web-user'),
        });
        if (!identity)
            return;
        const envelope = {
            channelId: 'web',
            tenantId: identity.tenantId,
            userId: identity.userId,
            threadId: String(body.sessionId ?? (0, nanoid_1.nanoid)()),
            content: { text: String(body.text ?? '') },
            timestamp: new Date(),
            identity,
        };
        try {
            const sess = await router.route(envelope);
            return reply.send({ success: true, sessionId: sess.id });
        }
        catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            return reply.status(403).send({ success: false, error: msg });
        }
    });
    fastify.get('/api/v1/chat/sessions', async (req, reply) => {
        const query = req.query ?? {};
        const identity = await resolveIdentity(auth, req, reply, { tenantId: String(query.tenantId ?? 'default') });
        if (!identity)
            return;
        const allowed = await auth.checkAccess(identity, 'view_dashboard');
        if (!allowed) {
            return reply.status(403).send({ success: false, error: 'Forbidden' });
        }
        const sessions = await session.listActive(identity.tenantId);
        return reply.send({ success: true, data: sessions });
    });
    fastify.get('/api/v1/chat/sessions/:id', async (req, reply) => {
        const sess = await session.getById(req.params.id);
        if (!sess)
            return reply.status(404).send({ success: false, error: 'Not found' });
        const identity = await resolveIdentity(auth, req, reply, { tenantId: sess.tenantId, userId: sess.userId });
        if (!identity)
            return;
        if (!(await canAccessSession(auth, identity, sess))) {
            return reply.status(403).send({ success: false, error: 'Forbidden' });
        }
        return reply.send({ success: true, data: sess });
    });
    fastify.post('/api/v1/chat/sessions/:id/escalate', async (req, reply) => {
        const sess = await session.getById(req.params.id);
        if (!sess)
            return reply.status(404).send({ success: false, error: 'Not found' });
        const identity = await resolveIdentity(auth, req, reply, { tenantId: sess.tenantId, userId: sess.userId });
        if (!identity)
            return;
        const canView = await canAccessSession(auth, identity, sess);
        const canEscalate = await auth.checkAccess(identity, 'escalate_session');
        if (!canView && !canEscalate) {
            return reply.status(403).send({ success: false, error: 'Forbidden' });
        }
        await session.updateState(req.params.id, 'awaiting_human');
        return reply.send({ success: true });
    });
    fastify.post('/api/v1/chat/sessions/:id/feedback', async (req, reply) => {
        const sess = await session.getById(req.params.id);
        if (!sess)
            return reply.status(404).send({ success: false, error: 'Not found' });
        const identity = await resolveIdentity(auth, req, reply, { tenantId: sess.tenantId, userId: sess.userId });
        if (!identity)
            return;
        if (!(await canAccessSession(auth, identity, sess))) {
            return reply.status(403).send({ success: false, error: 'Forbidden' });
        }
        const { score } = (req.body ?? {});
        audit.log({ eventType: 'session.resolved', sessionId: req.params.id, actor: 'user', eventData: { feedbackScore: score } });
        return reply.send({ success: true });
    });
    if (channels?.handleSlackEvent) {
        fastify.post('/api/v1/channels/slack/events', async (req, reply) => {
            const body = (req.body ?? {});
            if (body.type === 'url_verification') {
                return reply.send({ challenge: body.challenge });
            }
            await channels.handleSlackEvent?.(body);
            return reply.status(204).send();
        });
    }
    if (channels?.handleTeamsEvent) {
        fastify.post('/api/v1/channels/teams/events', async (req, reply) => {
            await channels.handleTeamsEvent?.((req.body ?? {}));
            return reply.status(204).send();
        });
    }
    fastify.get('/api/v1/ws', { websocket: true }, (socket, req) => {
        const queryToken = typeof req.query?.token === 'string' ? req.query.token : '';
        const tokenHeader = queryToken ? `Bearer ${queryToken}` : undefined;
        const tenantId = String(req.query?.tenantId ?? 'default');
        const userId = String(req.query?.userId ?? 'web-user');
        const sessionId = String(req.query?.sessionId ?? (0, nanoid_1.nanoid)());
        registerSocket(sessionId, socket);
        socket.send(JSON.stringify({ type: 'connected', sessionId, userId }));
        socket.on('close', () => unregisterSocket(sessionId, socket));
        socket.on('error', () => unregisterSocket(sessionId, socket));
        socket.on('message', async (raw) => {
            try {
                const body = Buffer.isBuffer(raw) ? raw.toString() : String(raw);
                const msg = JSON.parse(body);
                if (msg.type === 'message.send') {
                    const resolvedIdentity = await auth.getIdentityFromAuthorization(tokenHeader, { tenantId, userId });
                    if (!resolvedIdentity) {
                        socket.send(buildRealtimeEvent('error', sessionId, { error: 'Unauthenticated' }));
                        return;
                    }
                    const envelope = {
                        channelId: 'web',
                        tenantId: resolvedIdentity.tenantId,
                        userId: resolvedIdentity.userId,
                        threadId: sessionId,
                        content: { text: String(msg.text ?? '') },
                        timestamp: new Date(),
                        identity: resolvedIdentity,
                    };
                    await router.route(envelope);
                }
            }
            catch (err) {
                socket.send(buildRealtimeEvent('error', sessionId, {
                    error: err instanceof Error ? err.message : String(err),
                }));
            }
        });
    });
    fastify.get('/api/v1/admin/dashboard', async () => ({
        success: true,
        data: { activeSessions: 0, resolvedToday: 0, deflectionRate: 0, avgResponseMs: 0 },
    }));
    fastify.log.info('HTTP + WebSocket routes registered');
}
//# sourceMappingURL=index.js.map