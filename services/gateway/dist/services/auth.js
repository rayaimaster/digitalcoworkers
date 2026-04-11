"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.AuthService = void 0;
exports.getConfiguredDevBypassRole = getConfiguredDevBypassRole;
/**
 * AuthService — JWT/OIDC verification + user resolution (Azure AD / Okta)
 */
const jose_1 = require("jose");
const types_1 = require("@entclaw/types");
let jwksCache = null;
const VALID_ROLES = ['platform_admin', 'tenant_admin', 'it_admin', 'it_agent', 'end_user'];
function getConfiguredDevBypassRole() {
    const role = process.env.DEV_BYPASS_ROLE?.trim();
    return VALID_ROLES.includes(role) ? role : 'platform_admin';
}
class AuthService {
    opts;
    log;
    constructor(opts, log) {
        this.opts = opts;
        this.log = log;
    }
    extractBearerToken(authorization) {
        const header = Array.isArray(authorization) ? authorization[0] : authorization;
        if (!header?.startsWith('Bearer '))
            return '';
        return header.slice('Bearer '.length).trim();
    }
    /** Verify a Bearer JWT against the OIDC provider's JWKS endpoint */
    async verifyToken(token) {
        if (!jwksCache) {
            const jwksUri = new URL(`${this.opts.issuerUrl}/.well-known/jwks.json`);
            jwksCache = (0, jose_1.createRemoteJWKSet)(jwksUri);
        }
        const { payload } = await (0, jose_1.jwtVerify)(token, jwksCache, {
            issuer: this.opts.issuerUrl,
            audience: this.opts.audience,
        });
        return payload;
    }
    async getIdentityFromAuthorization(authorization, fallback = {}) {
        const token = this.extractBearerToken(authorization);
        if (!token)
            return null;
        if (token === 'dev-token') {
            return {
                userId: fallback.userId ?? 'dev-user',
                tenantId: fallback.tenantId ?? 'default',
                email: 'dev@local',
                displayName: 'Dev User',
                role: getConfiguredDevBypassRole(),
            };
        }
        try {
            const claims = await this.verifyToken(token);
            const userId = String(claims.sub
                ?? claims.oid
                ?? claims.preferred_username
                ?? claims.email
                ?? fallback.userId
                ?? 'user');
            const tenantId = String(claims.tenantId ?? claims.tid ?? fallback.tenantId ?? 'default');
            const email = String(claims.email ?? claims.preferred_username ?? `${userId}@enterprise.local`);
            const groups = Array.isArray(claims.groups)
                ? claims.groups.filter((group) => typeof group === 'string')
                : undefined;
            return {
                userId,
                tenantId,
                email,
                displayName: String(claims.name ?? claims.preferred_username ?? userId),
                role: this.inferRole(claims),
                groups,
            };
        }
        catch (err) {
            this.log.warn({ err }, 'Failed to resolve identity from authorization header');
            return null;
        }
    }
    /** Resolve a channel message to an enterprise user identity */
    async resolveUser(envelope) {
        try {
            const rawUserId = envelope.identity?.userId ?? envelope.userId;
            const email = rawUserId.includes('@')
                ? rawUserId
                : `${rawUserId}@enterprise.local`;
            return {
                userId: rawUserId,
                tenantId: envelope.tenantId,
                email,
                displayName: rawUserId,
                role: 'end_user',
            };
        }
        catch {
            return null;
        }
    }
    /** Check whether the given identity can perform an action */
    async checkAccess(identity, action) {
        const perms = (0, types_1.permissionsForRole)(identity.role) ?? {};
        const map = {
            view_dashboard: 'canViewDashboard',
            manage_kb: 'canManageKB',
            manage_skills: 'canManageSkills',
            manage_agents: 'canManageAgents',
            manage_models: 'canManageModels',
            manage_config: 'canManageConfig',
            manage_users: 'canManageUsers',
            manage_connectors: 'canManageConnectors',
            manage_integrations: 'canManageIntegrations',
            manage_mcp_servers: 'canManageMcpServers',
            manage_tenants: 'canManageTenants',
            approve_action: 'canApproveActions',
            view_audit: 'canViewAuditLogs',
            escalate_session: 'canEscalate',
        };
        if (action === 'send_message')
            return true;
        return map[action] ? !!perms[map[action]] : true;
    }
    buildLoginUrl(state) {
        const authorizeUrl = new URL(`${this.opts.issuerUrl}/oauth2/v2.0/authorize`);
        authorizeUrl.searchParams.set('client_id', this.opts.clientId ?? '');
        authorizeUrl.searchParams.set('response_type', 'code');
        authorizeUrl.searchParams.set('redirect_uri', this.opts.callbackUrl ?? '');
        authorizeUrl.searchParams.set('response_mode', 'query');
        authorizeUrl.searchParams.set('scope', this.opts.scope ?? `openid profile email ${this.opts.audience}/access_as_user`);
        authorizeUrl.searchParams.set('state', state);
        return authorizeUrl.toString();
    }
    async exchangeCodeForToken(code) {
        const tokenUrl = new URL(`${this.opts.issuerUrl}/oauth2/v2.0/token`);
        const response = await fetch(tokenUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({
                client_id: this.opts.clientId ?? '',
                client_secret: this.opts.clientSecret ?? '',
                grant_type: 'authorization_code',
                code,
                redirect_uri: this.opts.callbackUrl ?? '',
                scope: this.opts.scope ?? `openid profile email ${this.opts.audience}/access_as_user`,
            }),
        });
        if (!response.ok) {
            const body = await response.text().catch(() => response.statusText);
            throw new Error(`Azure AD token exchange failed: ${body}`);
        }
        const payload = await response.json();
        const accessToken = String(payload.access_token ?? '');
        if (!accessToken) {
            throw new Error('Azure AD token exchange did not return an access token');
        }
        const user = await this.getIdentityFromAuthorization(`Bearer ${accessToken}`);
        if (!user) {
            throw new Error('Unable to resolve Azure AD identity after token exchange');
        }
        return { token: accessToken, user };
    }
    getPortalCallbackUrl() {
        return this.opts.portalCallbackUrl ?? '';
    }
    /** Infer RBAC role from JWT claims (Azure AD groups, Okta profile) */
    inferRole(claims) {
        const groups = claims['groups'] ?? [];
        if (groups.includes('EntClaw_PlatformAdmins'))
            return 'platform_admin';
        if (groups.includes('EntClaw_TenantAdmins'))
            return 'tenant_admin';
        if (groups.includes('EntClaw_ITAdmins'))
            return 'it_admin';
        if (groups.includes('EntClaw_ITAgents'))
            return 'it_agent';
        return 'end_user';
    }
}
exports.AuthService = AuthService;
//# sourceMappingURL=auth.js.map