import type { AgentType, ChannelId, EscalationRule, ManagedAgentConfig, ModelRoutingRule, Priority, UserIdentity } from "@entclaw/types";
export type AgentTask = "triage" | "resolve" | "escalate";
export interface TriageDecision {
    category: string;
    priority: Priority;
    routing: "resolve" | "escalate";
    confidence: number;
    summary?: string;
    requiredTools?: string[];
    escalationReason?: string;
}
export interface AgentRunOutcome {
    agentType: AgentType;
    status: "completed" | "approval_required" | "escalated" | "failed" | "denied";
    message: string;
    approvalId?: string;
    triageDecision?: TriageDecision;
    routeReason?: string;
    metadata?: Record<string, unknown>;
}
export interface DeclarativeAgentDefinition {
    agentType: AgentType;
    task: AgentTask;
    emitEvents: boolean;
    responseMode: "text" | "structured_json";
    config: ManagedAgentConfig;
    modelRouting?: ModelRoutingRule | null;
    allowedTools: string[];
    escalationRules: EscalationRule[];
}
export interface ConversationHistoryItem {
    role: string;
    content: string;
}
export interface ReActLoopStateSnapshot {
    iterations: number;
    toolCallsInTurn: number;
    lastToolName: string | null;
    lastToolArgs: string | null;
    noProgressCount: number;
}
export interface ApprovalContinuationState {
    sessionId: string;
    envelope: {
        tenantId?: string;
        channelId?: ChannelId;
        content?: {
            text?: string;
        };
        identity?: UserIdentity;
    };
    agentTask: AgentTask;
    agentConfig: ManagedAgentConfig;
    context?: Record<string, unknown>;
    responseMode: "text" | "structured_json";
    emitEvents: boolean;
    history: ConversationHistoryItem[];
    loopState: ReActLoopStateSnapshot;
}
export interface ApprovalResumePayload {
    toolName: string;
    toolArgs: Record<string, unknown>;
    governance?: Record<string, unknown>;
    continuation: ApprovalContinuationState;
}
export declare function parseTriageDecision(rawMessage: string, text: string): TriageDecision;
export declare function evaluateEscalationRules(rules: EscalationRule[], context: Record<string, unknown>): EscalationRule | null;
export declare function buildDeclarativeAgentDefinition(agentType: AgentType, config: ManagedAgentConfig, modelRouting?: ModelRoutingRule | null): DeclarativeAgentDefinition;
//# sourceMappingURL=definitions.d.ts.map