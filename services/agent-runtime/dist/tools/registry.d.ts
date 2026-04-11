import type { AgentType, ChannelId, ToolExecutionPolicy, UserIdentity } from "@entclaw/types";
import type { DatabaseService } from "@entclaw/db";
import type pino from "pino";
import type { NATSBus } from "../services/nats-bus.js";
import type { ApprovalService } from "../services/approval-service.js";
import type { ApprovalContinuationState } from "../agents/definitions.js";
import type { ToolCatalogStore } from "../services/tool-catalog-store.js";
import { RunbookExecutor } from "./runbook-executor.js";
import { InfraTools } from "./infra-tools.js";
import { MCPBridge } from "../services/mcp-bridge.js";
interface ToolExecutor {
    name: string;
    description: string;
    inputSchema?: Record<string, unknown>;
    policy: ToolExecutionPolicy;
    execute(args: Record<string, unknown>, context: ToolExecutionContext): Promise<unknown>;
}
interface ToolExecutionContext {
    tenantId?: string;
    sessionId: string;
    channelId?: ChannelId;
    agentType?: AgentType;
    identity?: UserIdentity;
}
type ExecutionResult = {
    success: true;
    result: unknown;
} | {
    success: false;
    error: string;
    denied?: boolean;
    approvalRequired?: boolean;
    approvalId?: string;
};
export declare class ToolRegistry {
    #private;
    readonly log: pino.Logger;
    readonly db?: DatabaseService;
    readonly approvals?: ApprovalService;
    readonly nats?: NATSBus;
    readonly catalogStore?: ToolCatalogStore;
    readonly runbooks: RunbookExecutor;
    readonly infraTools: InfraTools;
    readonly mcpBridge: MCPBridge;
    constructor(log: pino.Logger, deps?: {
        db?: DatabaseService;
        approvals?: ApprovalService;
        nats?: NATSBus;
        catalogStore?: ToolCatalogStore;
    });
    hydrateTenantCatalog(tenantId?: string): Promise<void>;
    hydrateTenantExecutionBindings(tenantId?: string): Promise<void>;
    execute(opts: {
        name: string;
        args: Record<string, unknown>;
        sessionId: string;
        allowedTools?: string[];
        tenantId?: string;
        channelId?: ChannelId;
        agentType?: AgentType;
        identity?: UserIdentity;
        approvalContext?: ApprovalContinuationState;
        skipApproval?: boolean;
    }): Promise<ExecutionResult>;
    listTools(allowedTools?: string[], tenantId?: string): {
        name: string;
        description: string;
        inputSchema: Record<string, unknown>;
        policy: ToolExecutionPolicy;
    }[];
    registerTool(executor: ToolExecutor): void;
}
/**
 * Load all built-in and external tools into the registry.
 * Called during startup from index.ts.
 */
export declare function loadTools(registry: ToolRegistry): Promise<void>;
export {};
//# sourceMappingURL=registry.d.ts.map