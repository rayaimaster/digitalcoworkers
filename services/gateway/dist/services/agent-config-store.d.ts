import type pino from 'pino';
import type { AgentType, ManagedAgentConfig, ManagedToolCatalogItem, ToolExecutionPolicy } from '@entclaw/types';
type AgentConfigPatch = Partial<Pick<ManagedAgentConfig, 'enabled' | 'systemPrompt' | 'modelProvider' | 'modelName' | 'fallbackChain' | 'allowedTools' | 'skills' | 'maxIterations' | 'confidenceThreshold' | 'loopConfig' | 'escalationRules'>>;
type ToolCatalogPatch = {
    name?: string;
    description?: string;
    enabled?: boolean;
    runtimeAvailable?: boolean;
    source?: ManagedToolCatalogItem['source'];
    inputSchema?: Record<string, unknown>;
    policy?: Partial<ToolExecutionPolicy>;
};
export declare class AgentConfigStore {
    private redis;
    private log;
    constructor(deps: {
        redisUrl: string;
        log: pino.Logger;
    });
    connect(): Promise<void>;
    disconnect(): Promise<void>;
    isHealthy(): boolean;
    listToolCatalog(tenantId: string): Promise<ManagedToolCatalogItem[]>;
    upsertToolCatalogItem(tenantId: string, patch: ToolCatalogPatch, updatedBy?: string): Promise<ManagedToolCatalogItem>;
    deleteToolCatalogItem(tenantId: string, toolName: string): Promise<{
        removed: boolean;
        item?: ManagedToolCatalogItem;
    }>;
    getAll(tenantId: string): Promise<ManagedAgentConfig[]>;
    get(tenantId: string, agentType: AgentType): Promise<ManagedAgentConfig>;
    update(tenantId: string, agentType: AgentType, patch: AgentConfigPatch, updatedBy?: string): Promise<ManagedAgentConfig>;
    reset(tenantId: string, agentType: AgentType, updatedBy?: string): Promise<ManagedAgentConfig>;
    private key;
    private toolCatalogKey;
    private readTenantConfigs;
    private saveTenantConfigs;
    private readToolCatalog;
    private saveToolCatalog;
}
export {};
//# sourceMappingURL=agent-config-store.d.ts.map