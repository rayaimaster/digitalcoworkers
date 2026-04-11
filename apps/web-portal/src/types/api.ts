import type {
  AdminTenant,
  UserIdentity,
  ChannelId,
  SessionState,
  Priority,
  AgentType,
  ManagedAgentConfig,
  ManagedToolCatalogItem,
  ManagedUser,
  Skill,
  TenantConfig,
  ModelRoutingRule,
  ApprovalRequest,
  ConnectorGovernance,
  IntegrationTarget,
  MCPServerConfig,
  ToolBinding,
} from '@entclaw/types'

// ── Chat API ──────────────────────────────────────────────────
export interface SessionListItem {
  id: string; tenantId: string; channel: ChannelId
  state: SessionState; priority: Priority; agentType?: string
  createdAt: string; updatedAt: string
}
export interface PostMessageRequest { text: string; sessionId?: string; tenantId?: string }
export interface PostMessageResponse { success: boolean; sessionId: string }

// ── Dashboard ─────────────────────────────────────────────────
export interface DashboardSummary {
  deflectionRate: number; avgResponseMs: number; resolvedToday: number
  activeSessions: number; slaCompliance: number
  topCategories: Array<{ category: string; count: number }>
  sessionsByDay: Array<{ date: string; count: number }>
}

export interface AgentConfigUpdateRequest {
  enabled: boolean
  systemPrompt: string
  modelProvider: string
  modelName: string
  fallbackChain: string[]
  allowedTools: string[]
  skills?: string[]
  maxIterations: number
  confidenceThreshold: number
  loopConfig: ManagedAgentConfig['loopConfig']
}

// ── Auth ──────────────────────────────────────────────────────
export interface LoginRequest { email: string; password: string }
export interface AuthResponse { token: string; user: UserIdentity }

export interface SkillUpsertRequest extends Pick<Skill, 'id' | 'name' | 'description' | 'systemPrompt' | 'additionalInstructions' | 'allowedTools' | 'enabled' | 'isPublic' | 'triggerType' | 'triggerConfig'> {}

export interface TenantConfigUpdateRequest extends Partial<Pick<TenantConfig, 'channels' | 'features' | 'slaDefaults' | 'securityPolicies'>> {}

export interface ModelRoutingUpsertRequest extends Partial<Pick<ModelRoutingRule, 'id' | 'scope' | 'agentType' | 'provider' | 'model' | 'fallbackChain' | 'conditions' | 'enabled'>> {}

export interface ApprovalResolveRequest {
  id: string
  status: 'approved' | 'denied' | 'expired'
  notes?: string
}

export interface ToolCatalogUpsertRequest extends Partial<ManagedToolCatalogItem> {
  name: string
}

export interface IntegrationUpsertRequest extends Partial<IntegrationTarget> {
  name: string
  kind: IntegrationTarget['kind']
}

export interface MCPServerUpsertRequest extends Partial<MCPServerConfig> {
  name: string
  transport: MCPServerConfig['transport']
}

export interface ToolBindingUpsertRequest extends Partial<ToolBinding> {
  toolName: string
  backendKind: ToolBinding['backendKind']
}

export type {
  AdminTenant,
  ManagedToolCatalogItem,
  ManagedUser,
  Skill,
  TenantConfig,
  ModelRoutingRule,
  ApprovalRequest,
  ConnectorGovernance,
  IntegrationTarget,
  MCPServerConfig,
  ToolBinding,
}

// ── WebSocket ─────────────────────────────────────────────────
export interface WSIncoming {
  type: 'connected' | 'message.received' | 'agent.thinking' | 'agent.tool_call'
       | 'agent.tool_result' | 'agent.stream' | 'agent.done' | 'error'
  sessionId?: string; payload?: Record<string, unknown>
}
