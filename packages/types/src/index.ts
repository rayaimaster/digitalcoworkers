// ============================================================
// EntClaw — Shared TypeScript Types
// ============================================================

export type TenantId = string;
export type UserId = string;
export type SessionId = string;
export type MessageId = string;
export type ToolCallId = string;
export type TicketId = string;

// ─── Channels ────────────────────────────────────────────────
export type ChannelId = 'teams' | 'slack' | 'email' | 'web';

export interface ChannelMeta {
  channelId: ChannelId;
  platformMsgId?: string;
  platformUserId?: string;
  threadRef?: string;
  isFollowUp?: boolean;
  rawPayload?: unknown;
}

// ─── Identity ────────────────────────────────────────────────
export type RoleName = 'platform_admin' | 'tenant_admin' | 'it_admin' | 'it_agent' | 'end_user';

export interface UserIdentity {
  userId: UserId;
  tenantId: TenantId;
  email: string;
  displayName: string;
  department?: string;
  role: RoleName;
  externalId?: string;
  groups?: string[];
  manager?: string;
  isVip?: boolean;
  isOnCall?: boolean;
}

export interface AdminTenant {
  id: TenantId;
  name: string;
  slug: string;
  createdAt: Date;
  updatedAt: Date;
  userCount?: number;
}

export interface ManagedUser {
  id: UserId;
  tenantId: TenantId;
  email: string;
  displayName: string;
  department?: string;
  role: RoleName;
  externalId?: string;
  createdAt: Date;
}

export interface RBACPermissions {
  canManageKB: boolean;
  canManageSkills: boolean;
  canManageAgents: boolean;
  canManageModels: boolean;
  canManageConfig: boolean;
  canManageUsers: boolean;
  canManageConnectors: boolean;
  canManageIntegrations: boolean;
  canManageMcpServers: boolean;
  canApproveActions: boolean;
  canViewAuditLogs: boolean;
  canManageTenants: boolean;
  canEscalate: boolean;
  canViewDashboard: boolean;
}

export const ROLE_PERMISSION_MATRIX: Record<RoleName, RBACPermissions> = {
  platform_admin: {
    canManageKB: true,
    canManageSkills: true,
    canManageAgents: true,
    canManageModels: true,
    canManageConfig: true,
    canManageUsers: true,
    canManageConnectors: true,
    canManageIntegrations: true,
    canManageMcpServers: true,
    canApproveActions: true,
    canViewAuditLogs: true,
    canManageTenants: true,
    canEscalate: true,
    canViewDashboard: true,
  },
  tenant_admin: {
    canManageKB: true,
    canManageSkills: true,
    canManageAgents: true,
    canManageModels: true,
    canManageConfig: true,
    canManageUsers: true,
    canManageConnectors: true,
    canManageIntegrations: true,
    canManageMcpServers: true,
    canApproveActions: true,
    canViewAuditLogs: true,
    canManageTenants: false,
    canEscalate: true,
    canViewDashboard: true,
  },
  it_admin: {
    canManageKB: true,
    canManageSkills: true,
    canManageAgents: false,
    canManageModels: true,
    canManageConfig: false,
    canManageUsers: false,
    canManageConnectors: false,
    canManageIntegrations: false,
    canManageMcpServers: false,
    canApproveActions: true,
    canViewAuditLogs: true,
    canManageTenants: false,
    canEscalate: true,
    canViewDashboard: true,
  },
  it_agent: {
    canManageKB: false,
    canManageSkills: false,
    canManageAgents: false,
    canManageModels: false,
    canManageConfig: false,
    canManageUsers: false,
    canManageConnectors: false,
    canManageIntegrations: false,
    canManageMcpServers: false,
    canApproveActions: false,
    canViewAuditLogs: false,
    canManageTenants: false,
    canEscalate: true,
    canViewDashboard: true,
  },
  end_user: {
    canManageKB: false,
    canManageSkills: false,
    canManageAgents: false,
    canManageModels: false,
    canManageConfig: false,
    canManageUsers: false,
    canManageConnectors: false,
    canManageIntegrations: false,
    canManageMcpServers: false,
    canApproveActions: false,
    canViewAuditLogs: false,
    canManageTenants: false,
    canEscalate: false,
    canViewDashboard: false,
  },
}

export function permissionsForRole(role: RoleName): RBACPermissions {
  return ROLE_PERMISSION_MATRIX[role]
}

// ─── Messages ────────────────────────────────────────────────
export type MessageRole = 'user' | 'assistant' | 'tool' | 'system';

export interface Attachment {
  id: string;
  name: string;
  mimeType: string;
  sizeBytes?: number;
  url?: string;
}

export interface MessageContent {
  text: string;
  structured?: Record<string, unknown>;
}

export interface Message {
  id: MessageId;
  sessionId: SessionId;
  role: MessageRole;
  content: MessageContent;
  attachments?: Attachment[];
  toolCallId?: ToolCallId;
  toolName?: string;
  createdAt: Date;
}

// ─── Sessions ────────────────────────────────────────────────
export type SessionState = 'created' | 'active' | 'awaiting_tool' | 'awaiting_human' | 'human_active' | 'resolved' | 'closed' | 'expired';
export type Priority = 1 | 2 | 3 | 4;
export type AgentType = 'triage' | 'resolver' | 'escalation';

export interface SLAConfig {
  responseBy?: Date;
  resolveBy?: Date;
  breached?: boolean;
}

export interface AgentContext {
  intent?: string;
  category?: string;
  confidence?: number;
  toolsInvoked?: ToolCallId[];
  kbArticleIds?: string[];
}

export interface Session {
  id: SessionId;
  tenantId: TenantId;
  userId: UserId;
  channel: ChannelId;
  threadId: string;
  state: SessionState;
  priority: Priority;
  agentType?: AgentType;
  messages: Message[];
  context: AgentContext;
  sla?: SLAConfig;
  createdAt: Date;
  updatedAt: Date;
  ttl?: number;
}

// ─── Envelopes ──────────────────────────────────────────────
export interface InboundEnvelope {
  channelId: ChannelId;
  tenantId: TenantId;
  userId: string;
  threadId: string;
  content: MessageContent;
  attachments?: Attachment[];
  metadata?: ChannelMeta;
  timestamp: Date;
  identity?: UserIdentity;
}

export interface OutboundEnvelope {
  channelId: ChannelId;
  threadId: string;
  content: MessageContent;
  richContent?: RichContent;
  suggestedActions?: SuggestedAction[];
}

export interface RichContent {
  markdown?: string;
  adaptiveCard?: unknown;
  slackBlocks?: unknown;
  htmlBody?: string;
}

export interface SuggestedAction {
  id: string;
  label: string;
  action: 'escalate' | 'resolve' | 'new_ticket' | 'rate' | 'link';
  payload?: Record<string, unknown>;
}

// ─── Agent Types ─────────────────────────────────────────────
export interface ToolDefinition {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  outputSchema?: Record<string, unknown>;
  requiredPermissions?: string[];
  requiresApproval?: boolean;
  destructive?: boolean;
  tenantScoped?: boolean;
  auditEvents?: string[];
  timeoutMs?: number;
  category?: 'knowledge' | 'itsm' | 'directory' | 'infra' | 'workflow';
}

export type ToolStatus = 'success' | 'failure' | 'timeout' | 'denied';

export interface ToolCall {
  id: ToolCallId;
  sessionId: SessionId;
  toolName: string;
  inputParams: Record<string, unknown>;
  outputResult?: unknown;
  status: ToolStatus;
  latencyMs?: number;
  calledAt: Date;
}

export interface LoopDetectionConfig {
  genericRepeatThreshold: number;
  pingPongCycles: number;
  noProgressThreshold: number;
  globalCircuitBreaker: number;
}

export interface EscalationRule {
  id: string;
  condition: string;
  targetTeam: string;
  priority: Priority;
  notificationChannel: 'pagerduty' | 'teams' | 'slack' | 'email';
  autoCreateTicket?: boolean;
}

export interface AgentConfig {
  agentId: string;
  agentType: AgentType;
  systemPrompt: string;
  modelProvider: string;
  modelName: string;
  fallbackChain: string[];
  allowedTools: string[];
  executionMode?: 'triage' | 'resolve' | 'escalate';
  responseMode?: 'text' | 'structured_json';
  skills?: string[];
  loopConfig: LoopDetectionConfig;
  maxIterations: number;
  confidenceThreshold: number;
  escalationRules: EscalationRule[];
}

export interface ManagedAgentConfig extends AgentConfig {
  enabled: boolean;
  displayName: string;
  description: string;
  updatedAt: string;
  updatedBy?: string;
}

export interface ToolExecutionPolicy {
  toolName: string;
  category: NonNullable<ToolDefinition['category']>;
  requiredPermissions: string[];
  requiresApproval: boolean;
  destructive: boolean;
  tenantScoped: boolean;
  timeoutMs: number;
  rateLimitPerMinute?: number;
  inputSensitivity?: 'public' | 'internal' | 'restricted';
  mcpNamespace?: string;
  allowedChannels?: ChannelId[];
  riskLevel: 'low' | 'medium' | 'high' | 'critical';
  auditEvents: string[];
}

export type ToolCatalogSource = 'builtin' | 'custom';

export interface ManagedToolCatalogItem {
  name: string;
  description: string;
  enabled: boolean;
  source: ToolCatalogSource;
  runtimeAvailable: boolean;
  inputSchema?: Record<string, unknown>;
  policy: ToolExecutionPolicy;
  updatedAt: string;
  updatedBy?: string;
}

export type ToolBackendKind = 'direct' | 'mcp';
export type ToolHealthStatus = 'healthy' | 'degraded' | 'down' | 'unknown' | 'catalog_only';
export type MCPTransport = 'http_sse' | 'stdio';
export type IntegrationTargetKind =
  | 'infra_status_api'
  | 'cmdb_api'
  | 'servicenow'
  | 'entra_graph'
  | 'knowledge_retrieval'
  | 'generic_http';

export interface IntegrationTarget {
  id: string;
  tenantId: TenantId;
  name: string;
  kind: IntegrationTargetKind;
  enabled: boolean;
  description?: string;
  config: Record<string, unknown>;
  secretRef?: string;
  healthStatus: ToolHealthStatus;
  lastCheckedAt?: Date;
  lastError?: string;
  updatedAt: Date;
  updatedBy?: string;
}

export interface MCPDiscoveredTool {
  name: string;
  description: string;
  inputSchema?: Record<string, unknown>;
  namespace?: string;
  syncedAt: Date;
}

export interface MCPServerConfig {
  id: string;
  tenantId: TenantId;
  name: string;
  transport: MCPTransport;
  endpoint?: string;
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  authHeader?: string;
  authSecretRef?: string;
  allowedNamespaces: string[];
  allowedTools: string[];
  enabled: boolean;
  healthStatus: ToolHealthStatus;
  lastSyncAt?: Date;
  lastError?: string;
  discoveredTools?: MCPDiscoveredTool[];
  updatedAt: Date;
  updatedBy?: string;
}

export interface ToolBinding {
  id: string;
  tenantId: TenantId;
  toolName: string;
  backendKind: ToolBackendKind;
  integrationTargetId?: string;
  mcpServerId?: string;
  remoteToolName?: string;
  namespace?: string;
  enabled: boolean;
  healthStatus: ToolHealthStatus;
  readOnly?: boolean;
  updatedAt: Date;
  updatedBy?: string;
}

export interface NormalizedInfraIncident {
  id?: string;
  title: string;
  severity?: string;
  startedAt?: string;
  url?: string;
}

export interface NormalizedInfraStatus {
  system: string;
  status: 'operational' | 'degraded' | 'major_outage' | 'unknown';
  source: string;
  checkedAt: string;
  since?: string;
  message?: string;
  incidents: NormalizedInfraIncident[];
  raw?: Record<string, unknown>;
}

export interface NormalizedTicketResult {
  id: string;
  externalId?: string;
  action: 'create' | 'update' | 'search' | 'close';
  source: 'servicenow' | 'jira' | 'unconfigured';
  status: string;
  summary?: string;
  url?: string;
  count?: number;
  results?: Array<Record<string, unknown>>;
  updatedAt: string;
  raw?: Record<string, unknown>;
}

export interface NormalizedDirectoryResult {
  source: 'entra_graph' | 'unconfigured';
  principal: string;
  displayName?: string;
  email?: string;
  department?: string;
  jobTitle?: string;
  location?: string;
  groups?: Array<Record<string, unknown>>;
  message?: string;
  checkedAt: string;
  raw?: Record<string, unknown>;
}

export interface ApprovalRequest {
  id: string;
  tenantId: TenantId;
  sessionId: SessionId;
  toolName: string;
  requestedByAgent: AgentType;
  requestedByUserId?: UserId;
  requestedByEmail?: string;
  riskLevel: ToolExecutionPolicy['riskLevel'];
  justification: string;
  payload: Record<string, unknown>;
  status: 'pending' | 'approved' | 'denied' | 'expired';
  requestedAt: Date;
  expiresAt?: Date;
  resolvedAt?: Date;
  resolvedBy?: string;
  resolutionNotes?: string;
}

export interface ModelRoutingRule {
  id: string;
  tenantId?: TenantId;
  scope: 'global' | 'tenant' | 'agent';
  agentType?: AgentType;
  provider: string;
  model: string;
  fallbackChain: string[];
  conditions?: Record<string, unknown>;
  maxLatencyMs?: number;
  maxCostPerRequest?: number;
  dataSensitivity?: 'public' | 'internal' | 'restricted';
  enabled: boolean;
  updatedAt: Date;
  updatedBy?: string;
}

export interface Skill {
  id: string;
  tenantId?: TenantId;
  name: string;
  description: string;
  systemPrompt?: string;
  additionalInstructions?: string;
  allowedTools: string[];
  triggerType?: 'keyword' | 'intent' | 'schedule' | 'event';
  triggerConfig?: Record<string, unknown>;
  enabled: boolean;
  isPublic?: boolean;
  updatedAt: Date;
  updatedBy?: string;
}

export interface ConnectorGovernance {
  channelId: ChannelId;
  enabled: boolean;
  mode: 'disabled' | 'inbound' | 'outbound' | 'bidirectional';
  authMode?: 'bearer' | 'oauth2' | 'service_principal';
  status?: 'configured' | 'pending' | 'error';
  scopes?: string[];
  allowedDomains?: string[];
  webhookUrl?: string;
  clientId?: string;
  externalTenantId?: string;
  fromAddress?: string;
  syncSchedule?: string;
  requiresApproval?: boolean;
  notes?: string;
  updatedAt?: Date;
  updatedBy?: string;
}

// ─── Knowledge Layer ─────────────────────────────────────────
export interface KBArticle {
  id: string;
  tenantId: TenantId;
  source: 'confluence' | 'sharepoint' | 'manual' | 'resolved_ticket';
  sourceUrl?: string;
  title: string;
  content: string;
  chunkCount?: number;
  freshnessScore?: number;
  ingestedAt: Date;
  sourceUpdatedAt?: Date;
}

export interface KBSearchResult {
  article: KBArticle;
  chunk?: string;
  score: number;
  rank: number;
}

export interface KBSearchQuery {
  tenantId: TenantId;
  query: string;
  topK?: number;
  categoryFilter?: string[];
}

export interface KBChunk {
  id: string;
  tenantId: TenantId;
  articleId: string;
  chunkIndex: number;
  content: string;
  embedding?: number[];
  keywordScore?: number;
  vectorScore?: number;
  freshnessScore?: number;
  createdAt: Date;
}

// ─── ITSM ───────────────────────────────────────────────────
export type TicketStatus = 'open' | 'in_progress' | 'resolved' | 'closed';
export type TicketPriority = 1 | 2 | 3 | 4 | 5;

export interface Ticket {
  id: TicketId;
  sessionId?: SessionId;
  tenantId: TenantId;
  externalId?: string;
  summary: string;
  description?: string;
  status: TicketStatus;
  priority: TicketPriority;
  assignedTeam?: string;
  assignedAgent?: string;
  satisfactionScore?: number;
  createdAt: Date;
  resolvedAt?: Date;
}

// ─── Audit ───────────────────────────────────────────────────
export type AuditEventType =
  | 'session.created' | 'session.updated' | 'session.escalated' | 'session.resolved'
  | 'tool.called' | 'tool.denied' | 'tool.failed' | 'tool.approved'
  | 'tool.catalog.updated' | 'tool.catalog.deleted'
  | 'pii.detected' | 'pii.redacted'
  | 'auth.denied' | 'auth.login.started' | 'auth.login.completed' | 'message.sent' | 'message.received'
  | 'ticket.created' | 'sla.breached'
  | 'agent.config.updated' | 'agent.config.reset'
  | 'approval.requested' | 'approval.resolved'
  | 'skill.created' | 'skill.updated' | 'skill.deleted'
  | 'tenant.created' | 'tenant.updated'
  | 'user.created' | 'user.updated'
  | 'connector.governance.updated'
  | 'integration.updated'
  | 'mcp.server.updated'
  | 'mcp.sync.completed'
  | 'tool.binding.updated'
  | 'tenant.config.updated'
  | 'model.routing.updated'
  | 'kb.source.updated' | 'kb.ingestion.completed';
export type AuditActor = 'user' | 'agent' | 'system' | 'admin';

export interface AuditLog {
  id: string;
  tenantId?: TenantId;
  sessionId?: SessionId;
  userId?: UserId;
  eventType: AuditEventType;
  actor: AuditActor;
  eventData: Record<string, unknown>;
  ipAddress?: string;
  createdAt: Date;
}

// ─── Events (NATS) ──────────────────────────────────────────
export interface SessionEvent {
  type: 'session.created' | 'session.updated' | 'session.escalated' | 'session.resolved';
  sessionId: SessionId;
  tenantId: TenantId;
  payload: Partial<Session>;
  timestamp: Date;
}

export interface AgentEvent {
  type:
    | 'agent.thinking'
    | 'agent.tool_call'
    | 'agent.tool_result'
    | 'agent.done'
    | 'agent.error'
    | 'approval.required'
    | 'approval.resolved'
    | 'tool.denied'
    | 'tool.approved';
  sessionId: SessionId;
  payload: Record<string, unknown>;
  timestamp: Date;
}

// ─── Config ─────────────────────────────────────────────────
export interface TenantConfig {
  tenantId: TenantId;
  name: string;
  slug: string;
  channels: ChannelConfig[];
  agentConfigs: Record<AgentType, ManagedAgentConfig>;
  modelRoutingRules: ModelRoutingRule[];
  slaDefaults: Record<Priority, { responseMinutes: number; resolveHours: number }>;
  features: FeatureFlags;
  securityPolicies?: TenantSecurityPolicy;
}

export interface ChannelConfig {
  channelId: ChannelId;
  enabled: boolean;
  webhookUrl?: string;
  botToken?: string;
  appId?: string;
  clientId?: string;
  clientSecret?: string;
  externalTenantId?: string;
  fromAddress?: string;
  authMode?: 'bearer' | 'oauth2' | 'service_principal';
}

export interface FeatureFlags {
  kbEnabled: boolean;
  autoEscalation: boolean;
  sentimentAnalysis: boolean;
  proactiveMonitoring: boolean;
  emailPollingMinutes: number;
  approvalsEnabled?: boolean;
  skillRegistryEnabled?: boolean;
  modelRoutingEnabled?: boolean;
}

export interface TenantSecurityPolicy {
  ssoProvider: 'azure-ad' | 'okta' | 'custom-oidc';
  requireApprovalForDestructiveTools: boolean;
  allowedEmailDomains?: string[];
  sessionTtlMinutes?: number;
  enforcedPermissions?: string[];
}

export interface ResolvedIdentity extends UserIdentity {
  channelId?: ChannelId;
  source: 'jwt' | 'slack' | 'teams' | 'email' | 'web' | 'dev-bypass';
  externalTenantId?: string;
  authProvider?: 'azure-ad' | 'okta' | 'custom-oidc' | 'local-dev';
}

// ─── WebSocket ──────────────────────────────────────────────
export type WSMessageType =
  | 'connected'
  | 'message.send'
  | 'message.received'
  | 'agent.thinking'
  | 'agent.tool_call'
  | 'agent.tool_result'
  | 'agent.stream'
  | 'agent.done'
  | 'approval.required'
  | 'approval.resolved'
  | 'tool.denied'
  | 'tool.approved'
  | 'error';

export interface WSClientMessage {
  type: 'message.send';
  text: string;
  attachments?: Attachment[];
  sessionId?: SessionId;
}

export interface WSServerMessage {
  type: WSMessageType;
  sessionId?: SessionId;
  payload: Record<string, unknown>;
  timestamp: Date;
}

// ─── API ────────────────────────────────────────────────────
export interface ApiResponse<T = unknown> {
  success: boolean;
  data?: T;
  error?: string;
  requestId?: string;
}

export interface PaginatedResponse<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  hasMore: boolean;
}

// ─── Observability ──────────────────────────────────────────
export interface HealthStatus {
  service: string;
  status: 'healthy' | 'degraded' | 'unhealthy';
  version: string;
  uptimeMs: number;
  checks?: Record<string, 'ok' | 'error'>;
  timestamp: Date;
}
