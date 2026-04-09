"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.registerAuthRoutes = registerAuthRoutes;
const crypto_1 = __importDefault(require("crypto"));
const auth_js_1 = require("../services/auth.js");
function encodeUser(user) {
    return Buffer.from(JSON.stringify(user), 'utf8').toString('base64url');
}
async function registerAuthRoutes(deps) {
    const { fastify, auth, audit } = deps;
    fastify.get('/api/v1/auth/login', async (_req, reply) => {
        const state = crypto_1.default.randomUUID();
        const authUrl = auth.buildLoginUrl(state);
        return reply.redirect(authUrl);
    });
    fastify.post('/api/v1/auth/login', async (req, reply) => {
        const body = (req.body ?? {});
        if (process.env.NODE_ENV !== 'production') {
            const email = String(body.email ?? 'dev@local');
            const role = (0, auth_js_1.getConfiguredDevBypassRole)();
            audit.log({
                eventType: 'auth.login.completed',
                actor: 'user',
                userId: email,
                tenantId: 'default',
                eventData: { mode: 'dev-local-login', role },
            });
            return reply.send({
                token: 'dev-token',
                user: { email, name: email.split('@')[0], role },
            });
        }
        return reply.status(400).send({
            success: false,
            error: 'Use the Azure AD redirect-based sign-in flow.',
        });
    });
    fastify.get('/api/v1/auth/callback', async (req, reply) => {
        const query = (req.query ?? {});
        const code = String(query.code ?? '');
        if (!code) {
            return reply.status(400).send({ success: false, error: 'Missing authorization code' });
        }
        audit.log({
            eventType: 'auth.login.started',
            actor: 'user',
            eventData: { provider: 'azure-ad' },
        });
        try {
            const { token, user } = await auth.exchangeCodeForToken(code);
            audit.log({
                eventType: 'auth.login.completed',
                actor: 'user',
                tenantId: user.tenantId,
                userId: user.userId,
                eventData: { provider: 'azure-ad' },
            });
            const redirectUrl = new URL(auth.getPortalCallbackUrl());
            redirectUrl.searchParams.set('token', token);
            redirectUrl.searchParams.set('user', encodeUser({
                email: user.email,
                name: user.displayName,
                role: user.role,
            }));
            return reply.redirect(redirectUrl.toString());
        }
        catch (err) {
            fastify.log.error({ err }, 'Azure AD auth callback failed');
            return reply.status(500).send({
                success: false,
                error: err instanceof Error ? err.message : 'Azure AD callback failed',
            });
        }
    });
}
//# sourceMappingURL=auth.js.map