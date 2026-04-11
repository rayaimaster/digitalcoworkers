/**
 * Active Directory Tools - MS Graph API directory operations
 */
import type pino from "pino";
interface ADConfig {
    tenantId: string;
    clientId: string;
    clientSecret: string;
}
export declare class ADTools {
    #private;
    private cfg;
    private log;
    private accessToken;
    private tokenExpiry;
    constructor(cfg: ADConfig, log: pino.Logger);
    isConfigured(): boolean;
    userLookup(emailOrUpn: string): Promise<unknown>;
    groupMembership(emailOrUpn: string): Promise<unknown>;
    requestPasswordReset(emailOrUpn: string): Promise<unknown>;
}
export {};
//# sourceMappingURL=ad-tools.d.ts.map