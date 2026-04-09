import type { DatabaseService } from '@entclaw/db';
import type { AgentType, ModelRoutingRule } from '@entclaw/types';
export declare class ModelRoutingService {
    private readonly db;
    constructor(db: DatabaseService);
    resolve(tenantId: string, agentType: AgentType): Promise<ModelRoutingRule | null>;
}
//# sourceMappingURL=model-routing.d.ts.map