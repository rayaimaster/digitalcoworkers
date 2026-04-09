import type pino from 'pino';
import type { InboundEnvelope, UserIdentity, RoleName } from '@entclaw/types';
interface AuthOptions {
    issuerUrl: string;
    audience: string;
    clientId?: string;
    clientSecret?: string;
    scope?: string;
    callbackUrl?: string;
    portalCallbackUrl?: string;
}
type TokenClaims = Record<string, unknown>;
export declare function getConfiguredDevBypassRole(): RoleName;
export declare class AuthService {
    private opts;
    private log;
    constructor(opts: AuthOptions, log: pino.Logger);
    extractBearerToken(authorization?: string | string[]): string;
    /** Verify a Bearer JWT against the OIDC provider's JWKS endpoint */
    verifyToken(token: string): Promise<TokenClaims>;
    getIdentityFromAuthorization(authorization: string | string[] | undefined, fallback?: Partial<Pick<UserIdentity, 'tenantId' | 'userId'>>): Promise<UserIdentity | null>;
    /** Resolve a channel message to an enterprise user identity */
    resolveUser(envelope: InboundEnvelope): Promise<UserIdentity | null>;
    /** Check whether the given identity can perform an action */
    checkAccess(identity: UserIdentity, action: string): Promise<boolean>;
    buildLoginUrl(state: string): string;
    exchangeCodeForToken(code: string): Promise<{
        token: string;
        user: UserIdentity;
    }>;
    getPortalCallbackUrl(): string;
    /** Infer RBAC role from JWT claims (Azure AD groups, Okta profile) */
    inferRole(claims: TokenClaims): RoleName;
}
export {};
//# sourceMappingURL=auth.d.ts.map