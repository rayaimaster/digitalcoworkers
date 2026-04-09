import type pino from "pino";
import type { AgentType, ManagedAgentConfig } from "@entclaw/types";
export declare class AgentConfigStore {
    private redis;
    private log;
    constructor(deps: {
        redisUrl: string;
        log: pino.Logger;
    });
    connect(): Promise<void>;
    disconnect(): Promise<void>;
    getAll(tenantId: string): Promise<Record<AgentType, ManagedAgentConfig>>;
    get(tenantId: string, agentType: AgentType): Promise<ManagedAgentConfig>;
    private key;
}
//# sourceMappingURL=agent-config-store.d.ts.map