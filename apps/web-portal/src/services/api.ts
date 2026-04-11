const BASE = import.meta.env.VITE_API_URL ?? ''
import type { AgentType, ManagedAgentConfig } from '@entclaw/types'
import type {
  AgentConfigUpdateRequest,
  ManagedToolCatalogItem,
  SkillUpsertRequest,
  TenantConfigUpdateRequest,
  ModelRoutingUpsertRequest,
  ApprovalResolveRequest,
  ConnectorGovernance,
  AdminTenant,
  ManagedUser,
  ToolCatalogUpsertRequest,
  IntegrationTarget,
  MCPServerConfig,
  ToolBinding,
  IntegrationUpsertRequest,
  MCPServerUpsertRequest,
  ToolBindingUpsertRequest,
} from '../types/api'

function readStoredToken() {
  const directToken = localStorage.getItem('token')
  if (directToken) return directToken

  const persistedAuth = localStorage.getItem('entclaw-auth')
  if (!persistedAuth) return null

  try {
    const parsed = JSON.parse(persistedAuth) as { state?: { token?: string | null } }
    return parsed.state?.token ?? null
  } catch {
    return null
  }
}

async function request<T>(path: string, opts?: RequestInit): Promise<T> {
  const token = readStoredToken()
  const res = await fetch(`${BASE}${path}`, {
    ...opts,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(opts?.headers as Record<string,string> ?? {}),
    },
  })
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText })) as { error?: string }
    throw new Error(err.error ?? res.statusText)
  }
  return res.json() as Promise<T>
}

export const api = {
  login: (email: string, password: string) =>
    request<{ token: string; user: unknown }>('/api/v1/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) }),
  sendMessage: (body: { text: string; sessionId?: string; tenantId?: string }) =>
    request<{ success: boolean; sessionId: string }>('/api/v1/chat/message', { method: 'POST', body: JSON.stringify(body) }),
  getSessions: (tenantId?: string) =>
    request<{ success: boolean; data: unknown[] }>('/api/v1/chat/sessions' + (tenantId ? `?tenantId=${tenantId}` : '')),
  getSession: (id: string) =>
    request<{ success: boolean; data: unknown }>(`/api/v1/chat/sessions/${id}`),
  escalateSession: (id: string) =>
    request<{ success: boolean }>(`/api/v1/chat/sessions/${id}/escalate`, { method: 'POST' }),
  feedbackSession: (id: string, score: number) =>
    request<{ success: boolean }>(`/api/v1/chat/sessions/${id}/feedback`, { method: 'POST', body: JSON.stringify({ score }) }),
  getDashboard: () => request<{ success: boolean; data: unknown }>('/api/v1/admin/analytics/summary'),
  getAgentConfigs: () =>
    request<{ success: boolean; data: ManagedAgentConfig[] }>('/api/v1/admin/agents'),
  getAgentTools: () =>
    request<{ success: boolean; data: ManagedToolCatalogItem[] }>('/api/v1/admin/agents/tools'),
  getToolCatalog: () =>
    request<{ success: boolean; data: ManagedToolCatalogItem[] }>('/api/v1/admin/tools'),
  upsertToolCatalogItem: (body: ToolCatalogUpsertRequest) =>
    request<{ success: boolean; data: ManagedToolCatalogItem }>('/api/v1/admin/tools', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  deleteToolCatalogItem: (name: string) =>
    request<{ success: boolean; data: ManagedToolCatalogItem | null }>(`/api/v1/admin/tools/${encodeURIComponent(name)}`, {
      method: 'DELETE',
    }),
  updateAgentConfig: (agentType: AgentType, body: AgentConfigUpdateRequest) =>
    request<{ success: boolean; data: ManagedAgentConfig }>(`/api/v1/admin/agents/${agentType}`, {
      method: 'PUT',
      body: JSON.stringify(body),
    }),
  resetAgentConfig: (agentType: AgentType) =>
    request<{ success: boolean; data: ManagedAgentConfig }>(`/api/v1/admin/agents/${agentType}/reset`, {
      method: 'POST',
    }),
  getAuditLogs: (params?: Record<string, string>) => {
    const qs = params ? '?' + new URLSearchParams(params).toString() : ''
    return request<{ success: boolean; items: unknown[]; total: number }>(`/api/v1/admin/audit${qs}`)
  },
  getKBSources: () => request<{ success: boolean; items: unknown[] }>('/api/v1/admin/kb/sources'),
  createKBSource: (body: { source_type: string; connection_config: Record<string, unknown>; sync_schedule?: string }) =>
    request<{ success: boolean; data: { id: string } }>('/api/v1/admin/kb/sources', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  triggerKBSourceSync: (sourceId: string) =>
    request<{ success: boolean; data: unknown }>(`/api/v1/admin/kb/sources/${sourceId}/ingest`, {
      method: 'POST',
    }),
  deleteKBSource: (sourceId: string) =>
    request<{ success: boolean; data: unknown }>(`/api/v1/admin/kb/sources/${sourceId}`, {
      method: 'DELETE',
    }),
  getSkills: () => request<{ success: boolean; data: unknown[] }>('/api/v1/admin/skills'),
  upsertSkill: (body: SkillUpsertRequest) =>
    request<{ success: boolean; data: unknown }>('/api/v1/admin/skills', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  deleteSkill: (id: string) =>
    request<{ success: boolean }>(`/api/v1/admin/skills/${id}`, {
      method: 'DELETE',
    }),
  getTenantConfig: () =>
    request<{ success: boolean; data: unknown }>('/api/v1/admin/config'),
  updateTenantConfig: (body: TenantConfigUpdateRequest) =>
    request<{ success: boolean; data: unknown }>('/api/v1/admin/config', {
      method: 'PUT',
      body: JSON.stringify(body),
    }),
  getModelRoutingRules: () =>
    request<{ success: boolean; data: unknown[] }>('/api/v1/admin/models'),
  updateModelRoutingRules: (rules: ModelRoutingUpsertRequest[]) =>
    request<{ success: boolean; data: unknown[] }>('/api/v1/admin/models', {
      method: 'PUT',
      body: JSON.stringify({ rules }),
    }),
  getApprovals: (status?: string) =>
    request<{ success: boolean; data: unknown[] }>(`/api/v1/admin/approvals${status ? `?status=${encodeURIComponent(status)}` : ''}`),
  resolveApproval: (body: ApprovalResolveRequest) =>
    request<{ success: boolean; data: unknown }>('/api/v1/admin/approvals', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  getTenants: () =>
    request<{ success: boolean; data: AdminTenant[] }>('/api/v1/admin/tenants'),
  upsertTenant: (body: Partial<AdminTenant>) =>
    request<{ success: boolean; data: AdminTenant }>('/api/v1/admin/tenants', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  getUsers: (tenantId?: string) =>
    request<{ success: boolean; data: ManagedUser[] }>(`/api/v1/admin/users${tenantId ? `?tenantId=${encodeURIComponent(tenantId)}` : ''}`),
  upsertUser: (body: Partial<ManagedUser>) =>
    request<{ success: boolean; data: ManagedUser }>('/api/v1/admin/users', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  getConnectors: (tenantId?: string) =>
    request<{ success: boolean; data: ConnectorGovernance[] }>(`/api/v1/admin/connectors${tenantId ? `?tenantId=${encodeURIComponent(tenantId)}` : ''}`),
  updateConnectors: (connectors: ConnectorGovernance[], tenantId?: string) =>
    request<{ success: boolean; data: ConnectorGovernance[] }>(`/api/v1/admin/connectors${tenantId ? `?tenantId=${encodeURIComponent(tenantId)}` : ''}`, {
      method: 'PUT',
      body: JSON.stringify({ connectors }),
    }),
  getIntegrations: (tenantId?: string) =>
    request<{ success: boolean; data: IntegrationTarget[] }>(`/api/v1/admin/integrations${tenantId ? `?tenantId=${encodeURIComponent(tenantId)}` : ''}`),
  upsertIntegration: (body: IntegrationUpsertRequest, tenantId?: string) =>
    request<{ success: boolean; data: IntegrationTarget }>(`/api/v1/admin/integrations${tenantId ? `?tenantId=${encodeURIComponent(tenantId)}` : ''}`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  deleteIntegration: (id: string, tenantId?: string) =>
    request<{ success: boolean; data: IntegrationTarget | null }>(`/api/v1/admin/integrations/${encodeURIComponent(id)}${tenantId ? `?tenantId=${encodeURIComponent(tenantId)}` : ''}`, {
      method: 'DELETE',
    }),
  getMcpServers: (tenantId?: string) =>
    request<{ success: boolean; data: MCPServerConfig[] }>(`/api/v1/admin/mcp/servers${tenantId ? `?tenantId=${encodeURIComponent(tenantId)}` : ''}`),
  upsertMcpServer: (body: MCPServerUpsertRequest, tenantId?: string) =>
    request<{ success: boolean; data: MCPServerConfig }>(`/api/v1/admin/mcp/servers${tenantId ? `?tenantId=${encodeURIComponent(tenantId)}` : ''}`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  deleteMcpServer: (id: string, tenantId?: string) =>
    request<{ success: boolean }>(`/api/v1/admin/mcp/servers/${encodeURIComponent(id)}${tenantId ? `?tenantId=${encodeURIComponent(tenantId)}` : ''}`, {
      method: 'DELETE',
    }),
  syncMcpServerTools: (id: string, tenantId?: string) =>
    request<{ success: boolean; data: { server: MCPServerConfig; tools: Array<Record<string, unknown>> } }>(`/api/v1/admin/mcp/servers/${encodeURIComponent(id)}/sync-tools${tenantId ? `?tenantId=${encodeURIComponent(tenantId)}` : ''}`, {
      method: 'POST',
    }),
  getToolBindings: (tenantId?: string) =>
    request<{ success: boolean; data: ToolBinding[] }>(`/api/v1/admin/tools/bindings${tenantId ? `?tenantId=${encodeURIComponent(tenantId)}` : ''}`),
  updateToolBindings: (bindings: ToolBindingUpsertRequest[], tenantId?: string) =>
    request<{ success: boolean; data: ToolBinding[] }>(`/api/v1/admin/tools/bindings${tenantId ? `?tenantId=${encodeURIComponent(tenantId)}` : ''}`, {
      method: 'PUT',
      body: JSON.stringify({ bindings }),
    }),
}
