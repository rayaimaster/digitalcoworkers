import type pino from 'pino';
import type { ChannelId } from '@entclaw/types';
import type { DatabaseService } from '@entclaw/db';
import type { AgentType, ApprovalRequest, ToolExecutionPolicy, UserIdentity } from '@entclaw/types';
import type { NATSBus } from './nats-bus.js';
export declare class ApprovalService {
    private readonly db;
    private readonly nats;
    private readonly log;
    constructor(db: DatabaseService, nats: NATSBus, log: pino.Logger);
    requestApproval(input: {
        tenantId: string;
        sessionId: string;
        toolName: string;
        requestedByAgent: AgentType;
        channelId?: ChannelId;
        justification: string;
        payload: Record<string, unknown>;
        riskLevel: ToolExecutionPolicy['riskLevel'];
        user?: UserIdentity;
    }): Promise<ApprovalRequest>;
}
//# sourceMappingURL=approval-service.d.ts.map