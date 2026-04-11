import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import crypto from 'node:crypto'
import { PrismaClient, Prisma } from '@prisma/client'
import { permissionsForRole } from '@entclaw/types'
import type {
  AdminTenant,
  AgentType,
  ApprovalRequest,
  ChannelId,
  ConnectorGovernance,
  IntegrationTarget,
  KBSearchQuery,
  KBSearchResult,
  MCPDiscoveredTool,
  MCPServerConfig,
  ManagedAgentConfig,
  ManagedUser,
  ModelRoutingRule,
  RoleName,
  Skill,
  TenantConfig,
  ToolBinding,
  ToolHealthStatus,
  UserIdentity,
} from '@entclaw/types'

export { PrismaClient, Prisma }

let prismaSingleton: PrismaClient | null = null
const externallyProvidedEnvKeys = new Set(
  Object.entries(process.env)
    .filter(([, value]) => value !== undefined)
    .map(([key]) => key)
)
const loadedEnvScopes = new Set<string>()

function parseEnvValue(rawValue: string) {
  const trimmed = rawValue.trim()
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"'))
    || (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1)
  }
  return trimmed
}

function parseEnvFile(contents: string) {
  const values: Record<string, string> = {}

  for (const rawLine of contents.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line || line.startsWith('#')) continue

    const normalized = line.startsWith('export ') ? line.slice(7).trim() : line
    const separatorIndex = normalized.indexOf('=')
    if (separatorIndex <= 0) continue

    const key = normalized.slice(0, separatorIndex).trim()
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue

    const value = normalized.slice(separatorIndex + 1)
    values[key] = parseEnvValue(value)
  }

  return values
}

function envCandidatePaths(cwd = process.cwd()) {
  return [
    resolve(cwd, '..', '..', '.env'),
    resolve(cwd, '..', '..', '.env.local'),
    resolve(cwd, '..', '.env'),
    resolve(cwd, '..', '.env.local'),
    resolve(cwd, '.env'),
    resolve(cwd, '.env.local'),
  ]
}

export function loadWorkspaceEnv({ cwd = process.cwd() }: { cwd?: string } = {}) {
  const scopeKey = resolve(cwd)
  if (loadedEnvScopes.has(scopeKey)) return

  const seen = new Set<string>()

  for (const envPath of envCandidatePaths(cwd)) {
    if (seen.has(envPath) || !existsSync(envPath)) continue
    seen.add(envPath)

    const parsed = parseEnvFile(readFileSync(envPath, 'utf8'))
    for (const [key, value] of Object.entries(parsed)) {
      if (externallyProvidedEnvKeys.has(key)) continue
      process.env[key] = value
    }
  }

  loadedEnvScopes.add(scopeKey)
}

export function getPrismaClient() {
  loadWorkspaceEnv()

  if (!process.env.DATABASE_URL) {
    throw new Error(
      'DATABASE_URL is not set. Add it to your service .env file, for example: '
      + 'postgresql://your-local-user@localhost:5432/entclaw?schema=public'
    )
  }

  if (!prismaSingleton) {
    prismaSingleton = new PrismaClient()
  }
  return prismaSingleton
}

type JsonRecord = Record<string, unknown>
type DbRow = Record<string, unknown>

function parseJson<T>(value: unknown, fallback: T): T {
  if (value == null) return fallback
  if (typeof value === 'string') {
    try {
      return JSON.parse(value) as T
    } catch {
      return fallback
    }
  }
  return value as T
}

function asDate(value: unknown): Date {
  return value instanceof Date ? value : new Date(String(value))
}

function slugifyTenantId(tenantId: string) {
  const base = tenantId
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || 'tenant'
  const suffix = crypto.createHash('sha1').update(tenantId).digest('hex').slice(0, 6)
  return `${base}-${suffix}`
}

function defaultTenantName(tenantId: string) {
  if (tenantId === 'default') return 'Default Tenant'
  return tenantId
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (char) => char.toUpperCase())
}

function syntheticEmail(userId: string, tenantId: string) {
  const local = userId
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '.')
    .replace(/^\.+|\.+$/g, '') || 'user'
  const tenant = tenantId
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-') || 'tenant'
  return `${local}@${tenant}.local`
}

function defaultAgentConfigs(): Record<AgentType, ManagedAgentConfig> {
  const updatedAt = new Date().toISOString()
  return {
    triage: {
      agentId: 'triage-agent',
      agentType: 'triage',
      displayName: 'Triage Agent',
      description: 'Classifies new issues, sets urgency, and routes work to the best next responder.',
      enabled: true,
      systemPrompt: 'Classify the issue, determine urgency, identify intent, and choose whether the resolver agent can safely continue.',
      modelProvider: 'openai',
      modelName: 'gpt-4o-mini',
      fallbackChain: ['gpt-4o-mini'],
      allowedTools: ['kb_search', 'user_lookup', 'infra_status'],
      skills: [],
      loopConfig: {
        genericRepeatThreshold: 3,
        pingPongCycles: 2,
        noProgressThreshold: 3,
        globalCircuitBreaker: 10,
      },
      maxIterations: 6,
      confidenceThreshold: 0.65,
      escalationRules: [
        {
          id: 'triage-p1',
          condition: 'priority == 1 || category == "security"',
          targetTeam: 'Major Incident',
          priority: 1,
          notificationChannel: 'pagerduty',
          autoCreateTicket: true,
        },
      ],
      updatedAt,
      updatedBy: 'system',
    },
    resolver: {
      agentId: 'resolver-agent',
      agentType: 'resolver',
      displayName: 'Resolver Agent',
      description: 'Investigates issues, uses tools, and attempts end-to-end resolution before escalation.',
      enabled: true,
      systemPrompt: 'Resolve the issue directly when safe, use knowledge and ITSM tooling, and explain the final answer clearly.',
      modelProvider: 'openai',
      modelName: 'gpt-4o',
      fallbackChain: ['gpt-4o-mini'],
      allowedTools: ['kb_search', 'ticket_search', 'ticket_update', 'password_reset', 'infra_status', 'group_membership'],
      skills: [],
      loopConfig: {
        genericRepeatThreshold: 3,
        pingPongCycles: 2,
        noProgressThreshold: 3,
        globalCircuitBreaker: 15,
      },
      maxIterations: 12,
      confidenceThreshold: 0.8,
      escalationRules: [
        {
          id: 'resolver-no-progress',
          condition: 'no_progress || confidence < 0.8',
          targetTeam: 'IT Support',
          priority: 2,
          notificationChannel: 'slack',
          autoCreateTicket: true,
        },
      ],
      updatedAt,
      updatedBy: 'system',
    },
    escalation: {
      agentId: 'escalation-agent',
      agentType: 'escalation',
      displayName: 'Escalation Agent',
      description: 'Packages unresolved work for humans, opens incidents, and routes cases to the right responder group.',
      enabled: true,
      systemPrompt: 'Escalate the issue to the best human queue, preserve context, and create the correct follow-up records.',
      modelProvider: 'openai',
      modelName: 'gpt-4o-mini',
      fallbackChain: ['gpt-4o-mini'],
      allowedTools: ['escalate_human', 'ticket_create', 'ticket_update', 'pagerduty_create_incident'],
      skills: [],
      loopConfig: {
        genericRepeatThreshold: 2,
        pingPongCycles: 1,
        noProgressThreshold: 2,
        globalCircuitBreaker: 6,
      },
      maxIterations: 4,
      confidenceThreshold: 0.5,
      escalationRules: [
        {
          id: 'escalation-major-incident',
          condition: 'priority == 1',
          targetTeam: 'Major Incident',
          priority: 1,
          notificationChannel: 'pagerduty',
          autoCreateTicket: true,
        },
      ],
      updatedAt,
      updatedBy: 'system',
    },
  }
}

const DEFAULT_CONNECTOR_GOVERNANCE: Record<ChannelId, ConnectorGovernance> = {
  web: {
    channelId: 'web',
    enabled: true,
    mode: 'bidirectional',
    authMode: 'bearer',
    status: 'configured',
    requiresApproval: false,
  },
  slack: {
    channelId: 'slack',
    enabled: false,
    mode: 'inbound',
    authMode: 'oauth2',
    status: 'pending',
    requiresApproval: false,
  },
  teams: {
    channelId: 'teams',
    enabled: false,
    mode: 'inbound',
    authMode: 'oauth2',
    status: 'pending',
    requiresApproval: false,
  },
  email: {
    channelId: 'email',
    enabled: false,
    mode: 'inbound',
    authMode: 'service_principal',
    status: 'pending',
    requiresApproval: false,
  },
}

function defaultConnectorGovernance(): ConnectorGovernance[] {
  return Object.values(DEFAULT_CONNECTOR_GOVERNANCE).map((item) => ({ ...item }))
}

function normalizeConnectorGovernance(value: unknown): ConnectorGovernance[] {
  const fallback = defaultConnectorGovernance()
  if (!Array.isArray(value)) return fallback

  const merged = new Map<ChannelId, ConnectorGovernance>(
    fallback.map((item) => [item.channelId, item])
  )

  for (const rawItem of value) {
    const item = rawItem as Record<string, unknown>
    const channelId = item.channelId
    if (channelId !== 'web' && channelId !== 'slack' && channelId !== 'teams' && channelId !== 'email') {
      continue
    }
    merged.set(channelId, {
      ...merged.get(channelId)!,
      channelId,
      enabled: typeof item.enabled === 'boolean' ? item.enabled : merged.get(channelId)!.enabled,
      mode: item.mode === 'disabled' || item.mode === 'inbound' || item.mode === 'outbound' || item.mode === 'bidirectional'
        ? item.mode
        : merged.get(channelId)!.mode,
      authMode: item.authMode === 'bearer' || item.authMode === 'oauth2' || item.authMode === 'service_principal'
        ? item.authMode
        : merged.get(channelId)!.authMode,
      status: item.status === 'configured' || item.status === 'pending' || item.status === 'error'
        ? item.status
        : merged.get(channelId)!.status,
      scopes: Array.isArray(item.scopes) ? item.scopes.map(String) : merged.get(channelId)!.scopes,
      allowedDomains: Array.isArray(item.allowedDomains) ? item.allowedDomains.map(String) : merged.get(channelId)!.allowedDomains,
      webhookUrl: typeof item.webhookUrl === 'string' ? item.webhookUrl : merged.get(channelId)!.webhookUrl,
      clientId: typeof item.clientId === 'string' ? item.clientId : merged.get(channelId)!.clientId,
      externalTenantId: typeof item.externalTenantId === 'string' ? item.externalTenantId : merged.get(channelId)!.externalTenantId,
      fromAddress: typeof item.fromAddress === 'string' ? item.fromAddress : merged.get(channelId)!.fromAddress,
      syncSchedule: typeof item.syncSchedule === 'string' ? item.syncSchedule : merged.get(channelId)!.syncSchedule,
      requiresApproval: typeof item.requiresApproval === 'boolean' ? item.requiresApproval : merged.get(channelId)!.requiresApproval,
      notes: typeof item.notes === 'string' ? item.notes : merged.get(channelId)!.notes,
      updatedAt: item.updatedAt ? asDate(item.updatedAt) : merged.get(channelId)!.updatedAt,
      updatedBy: typeof item.updatedBy === 'string' ? item.updatedBy : merged.get(channelId)!.updatedBy,
    })
  }

  return [...merged.values()]
}

function chunkToSearchResult(row: DbRow, rank: number): KBSearchResult {
  return {
    article: {
      id: String(row.article_id ?? row.id),
      tenantId: String(row.tenant_id),
      source: String(row.source) as KBSearchResult['article']['source'],
      sourceUrl: row.source_url ? String(row.source_url) : undefined,
      title: String(row.title),
      content: String(row.article_content ?? row.content ?? ''),
      chunkCount: row.chunk_count ? Number(row.chunk_count) : undefined,
      freshnessScore: row.freshness_score ? Number(row.freshness_score) : undefined,
      ingestedAt: asDate(row.ingested_at),
      sourceUpdatedAt: row.source_updated_at ? asDate(row.source_updated_at) : undefined,
    },
    chunk: row.chunk_content ? String(row.chunk_content) : undefined,
    score: Number(row.score ?? 0),
    rank,
  }
}

const DEFAULT_INTEGRATION_TARGET_IDS = {
  knowledge: 'knowledge-default',
  serviceNow: 'servicenow-default',
  entra: 'entra-graph-default',
  infraStatus: 'infra-status-default',
  cmdb: 'cmdb-default',
} as const

const DEFAULT_TOOL_BINDINGS: Array<Pick<ToolBinding, 'toolName' | 'backendKind'> & { integrationTargetId?: string }> = [
  { toolName: 'kb_search', backendKind: 'direct', integrationTargetId: DEFAULT_INTEGRATION_TARGET_IDS.knowledge },
  { toolName: 'doc_search', backendKind: 'direct', integrationTargetId: DEFAULT_INTEGRATION_TARGET_IDS.knowledge },
  { toolName: 'ticket_create', backendKind: 'direct', integrationTargetId: DEFAULT_INTEGRATION_TARGET_IDS.serviceNow },
  { toolName: 'ticket_update', backendKind: 'direct', integrationTargetId: DEFAULT_INTEGRATION_TARGET_IDS.serviceNow },
  { toolName: 'ticket_search', backendKind: 'direct', integrationTargetId: DEFAULT_INTEGRATION_TARGET_IDS.serviceNow },
  { toolName: 'ticket_close', backendKind: 'direct', integrationTargetId: DEFAULT_INTEGRATION_TARGET_IDS.serviceNow },
  { toolName: 'user_lookup', backendKind: 'direct', integrationTargetId: DEFAULT_INTEGRATION_TARGET_IDS.entra },
  { toolName: 'group_membership', backendKind: 'direct', integrationTargetId: DEFAULT_INTEGRATION_TARGET_IDS.entra },
  { toolName: 'password_reset', backendKind: 'direct', integrationTargetId: DEFAULT_INTEGRATION_TARGET_IDS.entra },
  { toolName: 'infra_status', backendKind: 'direct', integrationTargetId: DEFAULT_INTEGRATION_TARGET_IDS.infraStatus },
  { toolName: 'cmdb_lookup', backendKind: 'direct', integrationTargetId: DEFAULT_INTEGRATION_TARGET_IDS.cmdb },
  { toolName: 'approval_request', backendKind: 'direct' },
  { toolName: 'escalate_human', backendKind: 'direct' },
  { toolName: 'notify_channel', backendKind: 'direct' },
  { toolName: 'pagerduty_create_incident', backendKind: 'direct' },
  { toolName: 'runbook_execute', backendKind: 'direct' },
]

function normalizeHealthStatus(value: unknown, fallback: ToolHealthStatus): ToolHealthStatus {
  return value === 'healthy'
    || value === 'degraded'
    || value === 'down'
    || value === 'unknown'
    || value === 'catalog_only'
    ? value
    : fallback
}

function defaultIntegrationTargets(tenantId: string): IntegrationTarget[] {
  const now = new Date()
  const serviceNowConfigured = Boolean(process.env.SN_INSTANCE_URL && process.env.SN_USERNAME && process.env.SN_PASSWORD)
  const entraConfigured = Boolean(process.env.ENTRA_TENANT_ID && process.env.ENTRA_CLIENT_ID && process.env.ENTRA_CLIENT_SECRET)
  const infraConfigured = Boolean(process.env.INFRA_STATUS_API_URL)
  const cmdbConfigured = Boolean(process.env.CMDB_API_URL || process.env.INFRA_STATUS_API_URL)

  return [
    {
      id: DEFAULT_INTEGRATION_TARGET_IDS.knowledge,
      tenantId,
      name: 'Knowledge Retrieval',
      kind: 'knowledge_retrieval',
      enabled: true,
      description: 'Built-in PostgreSQL-backed chunk retrieval',
      config: { backend: 'postgres-fts' },
      healthStatus: 'healthy',
      updatedAt: now,
      updatedBy: 'system',
    },
    {
      id: DEFAULT_INTEGRATION_TARGET_IDS.serviceNow,
      tenantId,
      name: 'ServiceNow',
      kind: 'servicenow',
      enabled: serviceNowConfigured,
      description: 'Direct ServiceNow incident operations',
      config: { instanceUrl: process.env.SN_INSTANCE_URL ?? '' },
      secretRef: serviceNowConfigured ? 'env:SN_PASSWORD' : undefined,
      healthStatus: serviceNowConfigured ? 'unknown' : 'catalog_only',
      updatedAt: now,
      updatedBy: 'system',
    },
    {
      id: DEFAULT_INTEGRATION_TARGET_IDS.entra,
      tenantId,
      name: 'Entra Graph',
      kind: 'entra_graph',
      enabled: entraConfigured,
      description: 'Microsoft Graph directory lookups and group membership',
      config: {
        tenantId: process.env.ENTRA_TENANT_ID ?? '',
        clientId: process.env.ENTRA_CLIENT_ID ?? '',
      },
      secretRef: entraConfigured ? 'env:ENTRA_CLIENT_SECRET' : undefined,
      healthStatus: entraConfigured ? 'unknown' : 'catalog_only',
      updatedAt: now,
      updatedBy: 'system',
    },
    {
      id: DEFAULT_INTEGRATION_TARGET_IDS.infraStatus,
      tenantId,
      name: 'Infrastructure Status API',
      kind: 'infra_status_api',
      enabled: infraConfigured,
      description: 'Generic HTTP-backed infrastructure health checks',
      config: {
        baseUrl: process.env.INFRA_STATUS_API_URL ?? '',
        authHeader: process.env.INFRA_STATUS_API_AUTH_HEADER ?? '',
      },
      healthStatus: infraConfigured ? 'unknown' : 'catalog_only',
      updatedAt: now,
      updatedBy: 'system',
    },
    {
      id: DEFAULT_INTEGRATION_TARGET_IDS.cmdb,
      tenantId,
      name: 'CMDB API',
      kind: 'cmdb_api',
      enabled: cmdbConfigured,
      description: 'Generic HTTP-backed CMDB lookups',
      config: {
        baseUrl: process.env.CMDB_API_URL ?? process.env.INFRA_STATUS_API_URL ?? '',
        authHeader: process.env.CMDB_API_AUTH_HEADER ?? process.env.INFRA_STATUS_API_AUTH_HEADER ?? '',
      },
      healthStatus: cmdbConfigured ? 'unknown' : 'catalog_only',
      updatedAt: now,
      updatedBy: 'system',
    },
  ]
}

function defaultToolBindings(tenantId: string): ToolBinding[] {
  const now = new Date()
  return DEFAULT_TOOL_BINDINGS.map((binding) => ({
    id: `${tenantId}:${binding.toolName}`,
    tenantId,
    toolName: binding.toolName,
    backendKind: binding.backendKind,
    integrationTargetId: binding.integrationTargetId,
    enabled: true,
    healthStatus: 'unknown',
    updatedAt: now,
    updatedBy: 'system',
  }))
}

function mergeById<T extends { id: string }>(defaults: T[], incoming: T[]) {
  const merged = new Map(defaults.map((item) => [item.id, item] as const))
  for (const item of incoming) {
    merged.set(item.id, item)
  }
  return [...merged.values()]
}

function mapStringRecord(value: unknown): Record<string, string> | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>)
      .filter(([, entry]) => typeof entry === 'string')
      .map(([key, entry]) => [key, String(entry)])
  )
}

async function readTenantConfigJson<T>(
  prisma: PrismaClient,
  tenantId: string,
  key: string,
  fallback: T
): Promise<T> {
  const rows = await prisma.$queryRaw<Array<Record<string, unknown>>>`
    SELECT value
    FROM configs
    WHERE tenant_id = ${tenantId} AND key = ${key}
    LIMIT 1
  `
  return rows[0] ? parseJson<T>(rows[0].value, fallback) : fallback
}

async function writeTenantConfigJson(
  prisma: PrismaClient,
  tenantId: string,
  key: string,
  value: unknown
) {
  const tenants = new TenantRepository(prisma)
  await tenants.upsert({
    id: tenantId,
    name: defaultTenantName(tenantId),
    slug: slugifyTenantId(tenantId),
  })
  await prisma.$executeRaw`
    INSERT INTO configs (id, tenant_id, key, value, updated_at)
    VALUES (gen_random_uuid()::text, ${tenantId}, ${key}, CAST(${JSON.stringify(value)} AS jsonb), NOW())
    ON CONFLICT (tenant_id, key)
    DO UPDATE SET value = EXCLUDED.value, updated_at = EXCLUDED.updated_at
  `
}

function mapIntegrationTarget(row: Record<string, unknown>, tenantId: string): IntegrationTarget | null {
  const id = typeof row.id === 'string' ? row.id : ''
  const kind = row.kind
  if (
    !id
    || (kind !== 'infra_status_api'
      && kind !== 'cmdb_api'
      && kind !== 'servicenow'
      && kind !== 'entra_graph'
      && kind !== 'knowledge_retrieval'
      && kind !== 'generic_http')
  ) {
    return null
  }

  return {
    id,
    tenantId,
    name: typeof row.name === 'string' ? row.name : id,
    kind,
    enabled: typeof row.enabled === 'boolean' ? row.enabled : true,
    description: typeof row.description === 'string' ? row.description : undefined,
    config: typeof row.config === 'object' && row.config != null && !Array.isArray(row.config)
      ? row.config as Record<string, unknown>
      : {},
    secretRef: typeof row.secretRef === 'string' ? row.secretRef : undefined,
    healthStatus: normalizeHealthStatus(row.healthStatus, 'unknown'),
    lastCheckedAt: row.lastCheckedAt ? asDate(row.lastCheckedAt) : undefined,
    lastError: typeof row.lastError === 'string' ? row.lastError : undefined,
    updatedAt: row.updatedAt ? asDate(row.updatedAt) : new Date(),
    updatedBy: typeof row.updatedBy === 'string' ? row.updatedBy : undefined,
  }
}

function mapMcpDiscoveredTool(candidate: unknown): MCPDiscoveredTool | null {
  const row = candidate as Record<string, unknown>
  const name = typeof row.name === 'string' ? row.name.trim() : ''
  if (!name) return null
  return {
    name,
    description: typeof row.description === 'string' ? row.description : name,
    inputSchema: typeof row.inputSchema === 'object' && row.inputSchema != null && !Array.isArray(row.inputSchema)
      ? row.inputSchema as Record<string, unknown>
      : undefined,
    namespace: typeof row.namespace === 'string' ? row.namespace : undefined,
    syncedAt: row.syncedAt ? asDate(row.syncedAt) : new Date(),
  }
}

function mapMcpServer(row: Record<string, unknown>, tenantId: string): MCPServerConfig | null {
  const id = typeof row.id === 'string' ? row.id : ''
  const transport = row.transport
  if (!id || (transport !== 'http_sse' && transport !== 'stdio')) {
    return null
  }

  return {
    id,
    tenantId,
    name: typeof row.name === 'string' ? row.name : id,
    transport,
    endpoint: typeof row.endpoint === 'string' ? row.endpoint : undefined,
    command: typeof row.command === 'string' ? row.command : undefined,
    args: Array.isArray(row.args) ? row.args.map(String) : undefined,
    env: mapStringRecord(row.env),
    authHeader: typeof row.authHeader === 'string' ? row.authHeader : undefined,
    authSecretRef: typeof row.authSecretRef === 'string' ? row.authSecretRef : undefined,
    allowedNamespaces: Array.isArray(row.allowedNamespaces) ? row.allowedNamespaces.map(String) : [],
    allowedTools: Array.isArray(row.allowedTools) ? row.allowedTools.map(String) : [],
    enabled: typeof row.enabled === 'boolean' ? row.enabled : true,
    healthStatus: normalizeHealthStatus(row.healthStatus, 'unknown'),
    lastSyncAt: row.lastSyncAt ? asDate(row.lastSyncAt) : undefined,
    lastError: typeof row.lastError === 'string' ? row.lastError : undefined,
    discoveredTools: Array.isArray(row.discoveredTools)
      ? row.discoveredTools.flatMap((tool) => {
          const mapped = mapMcpDiscoveredTool(tool)
          return mapped ? [mapped] : []
        })
      : [],
    updatedAt: row.updatedAt ? asDate(row.updatedAt) : new Date(),
    updatedBy: typeof row.updatedBy === 'string' ? row.updatedBy : undefined,
  }
}

function mapToolBinding(row: Record<string, unknown>, tenantId: string): ToolBinding | null {
  const id = typeof row.id === 'string' ? row.id : ''
  const toolName = typeof row.toolName === 'string' ? row.toolName.trim() : ''
  const backendKind = row.backendKind
  if (!id || !toolName || (backendKind !== 'direct' && backendKind !== 'mcp')) {
    return null
  }

  return {
    id,
    tenantId,
    toolName,
    backendKind,
    integrationTargetId: typeof row.integrationTargetId === 'string' ? row.integrationTargetId : undefined,
    mcpServerId: typeof row.mcpServerId === 'string' ? row.mcpServerId : undefined,
    remoteToolName: typeof row.remoteToolName === 'string' ? row.remoteToolName : undefined,
    namespace: typeof row.namespace === 'string' ? row.namespace : undefined,
    enabled: typeof row.enabled === 'boolean' ? row.enabled : true,
    healthStatus: normalizeHealthStatus(row.healthStatus, 'unknown'),
    readOnly: typeof row.readOnly === 'boolean' ? row.readOnly : undefined,
    updatedAt: row.updatedAt ? asDate(row.updatedAt) : new Date(),
    updatedBy: typeof row.updatedBy === 'string' ? row.updatedBy : undefined,
  }
}

export class SkillRepository {
  constructor(private readonly prisma = getPrismaClient()) {}

  async listVisible(tenantId: string) {
    const rows = await this.prisma.$queryRaw<Array<Record<string, unknown>>>`
      SELECT *
      FROM skills
      WHERE tenant_id = ${tenantId} OR is_public = true
      ORDER BY updated_at DESC
    `
    return rows.map((row: DbRow) => this.mapSkill(row))
  }

  async listByIds(tenantId: string, ids: string[]) {
    const visible = await this.listVisible(tenantId)
    const wanted = new Set(ids)
    return visible.filter((skill) => wanted.has(skill.id))
  }

  async get(id: string) {
    const rows = await this.prisma.$queryRaw<Array<Record<string, unknown>>>`
      SELECT *
      FROM skills
      WHERE id = ${id}
      LIMIT 1
    `
    return rows[0] ? this.mapSkill(rows[0]) : null
  }

  async upsert(input: Omit<Skill, 'updatedAt'> & { updatedAt?: Date }) {
    const updatedAt = input.updatedAt ?? new Date()
    const enabled = input.enabled ?? true
    const isPublic = Boolean(input.isPublic)
    await this.prisma.$executeRaw`
      INSERT INTO skills (
        id, tenant_id, name, description, version, author, trigger, trigger_config,
        actions, required_permissions, is_public, created_at, updated_at
      )
      VALUES (
        ${input.id},
        ${input.tenantId ?? null},
        ${input.name},
        ${input.description},
        ${'1.0.0'},
        ${input.updatedBy ?? 'system'},
        ${input.triggerType ?? 'event'},
        CAST(${JSON.stringify(input.triggerConfig ?? {})} AS jsonb),
        CAST(${JSON.stringify([{ systemPrompt: input.systemPrompt, additionalInstructions: input.additionalInstructions, allowedTools: input.allowedTools, enabled }])} AS jsonb),
        CAST(${JSON.stringify([])} AS jsonb),
        ${isPublic},
        NOW(),
        ${updatedAt}
      )
      ON CONFLICT (id)
      DO UPDATE SET
        tenant_id = EXCLUDED.tenant_id,
        name = EXCLUDED.name,
        description = EXCLUDED.description,
        author = EXCLUDED.author,
        trigger = EXCLUDED.trigger,
        trigger_config = EXCLUDED.trigger_config,
        actions = EXCLUDED.actions,
        is_public = EXCLUDED.is_public,
        updated_at = EXCLUDED.updated_at
    `
    return await this.get(input.id)
  }

  async delete(id: string, tenantId: string) {
    await this.prisma.$executeRaw`
      DELETE FROM skills
      WHERE id = ${id} AND (tenant_id = ${tenantId} OR tenant_id IS NULL)
    `
  }

  private mapSkill(row: Record<string, unknown>): Skill {
    const actions = parseJson<Array<Record<string, unknown>>>(row.actions, [])
    const action = actions[0] ?? {}
    return {
      id: String(row.id),
      tenantId: row.tenant_id ? String(row.tenant_id) : undefined,
      name: String(row.name),
      description: String(row.description),
      systemPrompt: typeof action.systemPrompt === 'string' ? action.systemPrompt : undefined,
      additionalInstructions: typeof action.additionalInstructions === 'string' ? action.additionalInstructions : undefined,
      allowedTools: Array.isArray(action.allowedTools) ? action.allowedTools.map(String) : [],
      triggerType: String(row.trigger ?? 'event') as Skill['triggerType'],
      triggerConfig: parseJson<JsonRecord>(row.trigger_config, {}),
      enabled: typeof action.enabled === 'boolean' ? action.enabled : true,
      isPublic: Boolean(row.is_public),
      updatedAt: asDate(row.updated_at ?? row.created_at),
      updatedBy: row.author ? String(row.author) : undefined,
    }
  }
}

export class ModelRoutingRepository {
  constructor(private readonly prisma = getPrismaClient()) {}

  async list(tenantId?: string) {
    const rows = tenantId
      ? await this.prisma.$queryRaw<Array<Record<string, unknown>>>`
          SELECT *
          FROM model_routing_rules
          WHERE tenant_id IS NULL OR tenant_id = ${tenantId}
          ORDER BY updated_at DESC
        `
      : await this.prisma.$queryRaw<Array<Record<string, unknown>>>`
          SELECT *
          FROM model_routing_rules
          ORDER BY updated_at DESC
        `
    return rows.map((row: DbRow) => this.mapRule(row))
  }

  async upsert(rule: Omit<ModelRoutingRule, 'updatedAt'> & { updatedAt?: Date }) {
    const updatedAt = rule.updatedAt ?? new Date()
    await this.prisma.$executeRaw`
      INSERT INTO model_routing_rules (
        id, tenant_id, scope, agent_type, provider, model, fallback_chain, conditions,
        enabled, updated_at, updated_by
      )
      VALUES (
        ${rule.id},
        ${rule.tenantId ?? null},
        ${rule.scope},
        ${rule.agentType ?? null},
        ${rule.provider},
        ${rule.model},
        CAST(${JSON.stringify(rule.fallbackChain)} AS jsonb),
        CAST(${JSON.stringify(rule.conditions ?? {})} AS jsonb),
        ${rule.enabled},
        ${updatedAt},
        ${rule.updatedBy ?? 'system'}
      )
      ON CONFLICT (id)
      DO UPDATE SET
        tenant_id = EXCLUDED.tenant_id,
        scope = EXCLUDED.scope,
        agent_type = EXCLUDED.agent_type,
        provider = EXCLUDED.provider,
        model = EXCLUDED.model,
        fallback_chain = EXCLUDED.fallback_chain,
        conditions = EXCLUDED.conditions,
        enabled = EXCLUDED.enabled,
        updated_at = EXCLUDED.updated_at,
        updated_by = EXCLUDED.updated_by
    `
    const rows = await this.prisma.$queryRaw<Array<Record<string, unknown>>>`
      SELECT *
      FROM model_routing_rules
      WHERE id = ${rule.id}
      LIMIT 1
    `
    return rows[0] ? this.mapRule(rows[0]) : null
  }

  private mapRule(row: Record<string, unknown>): ModelRoutingRule {
    return {
      id: String(row.id),
      tenantId: row.tenant_id ? String(row.tenant_id) : undefined,
      scope: String(row.scope) as ModelRoutingRule['scope'],
      agentType: row.agent_type ? String(row.agent_type) as ModelRoutingRule['agentType'] : undefined,
      provider: String(row.provider),
      model: String(row.model),
      fallbackChain: parseJson<string[]>(row.fallback_chain, []),
      conditions: parseJson<JsonRecord>(row.conditions, {}),
      enabled: Boolean(row.enabled),
      updatedAt: asDate(row.updated_at),
      updatedBy: row.updated_by ? String(row.updated_by) : undefined,
    }
  }
}

export class ApprovalRepository {
  constructor(private readonly prisma = getPrismaClient()) {}

  async list(tenantId: string, status?: ApprovalRequest['status']) {
    const rows = status
      ? await this.prisma.$queryRaw<Array<Record<string, unknown>>>`
          SELECT *
          FROM approval_requests
          WHERE tenant_id = ${tenantId} AND status = ${status}
          ORDER BY requested_at DESC
        `
      : await this.prisma.$queryRaw<Array<Record<string, unknown>>>`
          SELECT *
          FROM approval_requests
          WHERE tenant_id = ${tenantId}
          ORDER BY requested_at DESC
        `
    return rows.map((row: DbRow) => this.mapApproval(row))
  }

  async create(input: ApprovalRequest, context?: { channelId?: ChannelId; user?: UserIdentity }) {
    await this.ensureApprovalReferences(input, context)

    await this.prisma.$executeRaw`
      INSERT INTO approval_requests (
        id, tenant_id, session_id, tool_name, requested_by_agent, user_id,
        requested_by_email, risk_level, justification, payload, status, requested_at,
        expires_at, resolved_at, resolved_by, resolution_notes
      )
      VALUES (
        ${input.id},
        ${input.tenantId},
        ${input.sessionId},
        ${input.toolName},
        ${input.requestedByAgent},
        ${input.requestedByUserId ?? null},
        ${input.requestedByEmail ?? null},
        ${input.riskLevel},
        ${input.justification},
        CAST(${JSON.stringify(input.payload)} AS jsonb),
        ${input.status},
        ${input.requestedAt},
        ${input.expiresAt ?? null},
        ${input.resolvedAt ?? null},
        ${input.resolvedBy ?? null},
        ${input.resolutionNotes ?? null}
      )
    `
    return input
  }

  async resolve(id: string, status: 'approved' | 'denied' | 'expired', resolvedBy: string, resolutionNotes?: string) {
    await this.prisma.$executeRaw`
      UPDATE approval_requests
      SET status = ${status},
          resolved_at = NOW(),
          resolved_by = ${resolvedBy},
          resolution_notes = ${resolutionNotes ?? null}
      WHERE id = ${id}
    `
    const rows = await this.prisma.$queryRaw<Array<Record<string, unknown>>>`
      SELECT *
      FROM approval_requests
      WHERE id = ${id}
      LIMIT 1
    `
    return rows[0] ? this.mapApproval(rows[0]) : null
  }

  private mapApproval(row: Record<string, unknown>): ApprovalRequest {
    return {
      id: String(row.id),
      tenantId: String(row.tenant_id),
      sessionId: String(row.session_id),
      toolName: String(row.tool_name),
      requestedByAgent: String(row.requested_by_agent) as ApprovalRequest['requestedByAgent'],
      requestedByUserId: row.user_id ? String(row.user_id) : undefined,
      requestedByEmail: row.requested_by_email ? String(row.requested_by_email) : undefined,
      riskLevel: String(row.risk_level) as ApprovalRequest['riskLevel'],
      justification: String(row.justification),
      payload: parseJson<JsonRecord>(row.payload, {}),
      status: String(row.status) as ApprovalRequest['status'],
      requestedAt: asDate(row.requested_at),
      expiresAt: row.expires_at ? asDate(row.expires_at) : undefined,
      resolvedAt: row.resolved_at ? asDate(row.resolved_at) : undefined,
      resolvedBy: row.resolved_by ? String(row.resolved_by) : undefined,
      resolutionNotes: row.resolution_notes ? String(row.resolution_notes) : undefined,
    }
  }

  private async ensureApprovalReferences(
    input: ApprovalRequest,
    context?: { channelId?: ChannelId; user?: UserIdentity }
  ) {
    await this.ensureTenantRecord(input.tenantId)

    const userId = await this.ensureUserRecord(input, context?.user)
    await this.ensureSessionRecord(input, {
      userId,
      channelId: context?.channelId ?? 'web',
    })
  }

  private async ensureTenantRecord(tenantId: string) {
    const tenants = new TenantRepository(this.prisma)
    await tenants.upsert({
      id: tenantId,
      name: defaultTenantName(tenantId),
      slug: slugifyTenantId(tenantId),
    })
  }

  private async ensureUserRecord(input: ApprovalRequest, user?: UserIdentity) {
    const userId = user?.userId ?? input.requestedByUserId ?? `system-${input.tenantId}`
    const users = new UserRepository(this.prisma)
    const record = await users.upsert({
      id: userId,
      tenantId: input.tenantId,
      email: user?.email ?? input.requestedByEmail ?? syntheticEmail(userId, input.tenantId),
      displayName: user?.displayName ?? input.requestedByEmail ?? userId,
      department: user?.department,
      role: user?.role ?? 'end_user',
      externalId: user?.externalId,
    })
    return record?.id ?? userId
  }

  private async ensureSessionRecord(
    input: ApprovalRequest,
    context: { userId: string; channelId: ChannelId }
  ) {
    await this.prisma.$executeRaw`
      INSERT INTO sessions (
        id, tenant_id, user_id, channel, thread_id, state, priority, agent_type,
        context, created_at, updated_at, closed_at
      )
      VALUES (
        ${input.sessionId},
        ${input.tenantId},
        ${context.userId},
        ${context.channelId},
        ${input.sessionId},
        CAST(${'awaiting_human'} AS "SessionState"),
        ${3},
        ${input.requestedByAgent},
        CAST(${JSON.stringify({ bootstrapSource: 'approval_repository' })} AS jsonb),
        NOW(),
        NOW(),
        ${null}
      )
      ON CONFLICT (id)
      DO UPDATE SET
        tenant_id = EXCLUDED.tenant_id,
        user_id = EXCLUDED.user_id,
        channel = EXCLUDED.channel,
        thread_id = EXCLUDED.thread_id,
        agent_type = COALESCE(sessions.agent_type, EXCLUDED.agent_type),
        state = EXCLUDED.state,
        updated_at = NOW()
    `
  }
}

export class IntegrationRepository {
  constructor(private readonly prisma = getPrismaClient()) {}

  async list(tenantId: string): Promise<IntegrationTarget[]> {
    const defaults = defaultIntegrationTargets(tenantId)
    const stored = await readTenantConfigJson<Array<Record<string, unknown>>>(
      this.prisma,
      tenantId,
      'integration_targets',
      []
    )
    const parsed = stored.flatMap((candidate) => {
      const item = mapIntegrationTarget(candidate, tenantId)
      return item ? [item] : []
    })
    return mergeById(defaults, parsed).sort((left, right) => left.name.localeCompare(right.name))
  }

  async get(tenantId: string, id: string): Promise<IntegrationTarget | null> {
    const items = await this.list(tenantId)
    return items.find((item) => item.id === id) ?? null
  }

  async upsert(
    tenantId: string,
    input: Omit<IntegrationTarget, 'tenantId' | 'updatedAt'> & { updatedAt?: Date }
  ) {
    const items = await this.list(tenantId)
    const updatedAt = input.updatedAt ?? new Date()
    const next: IntegrationTarget = {
      ...input,
      tenantId,
      updatedAt,
    }
    const merged = [...items.filter((item) => item.id !== input.id), next]
    await writeTenantConfigJson(this.prisma, tenantId, 'integration_targets', merged)
    return next
  }

  async delete(tenantId: string, id: string) {
    const items = await this.list(tenantId)
    const next = items.filter((item) => item.id !== id && !Object.values(DEFAULT_INTEGRATION_TARGET_IDS).includes(item.id as typeof DEFAULT_INTEGRATION_TARGET_IDS[keyof typeof DEFAULT_INTEGRATION_TARGET_IDS]))
    if (items.some((item) => item.id === id && Object.values(DEFAULT_INTEGRATION_TARGET_IDS).includes(item.id as typeof DEFAULT_INTEGRATION_TARGET_IDS[keyof typeof DEFAULT_INTEGRATION_TARGET_IDS]))) {
      const defaults = defaultIntegrationTargets(tenantId)
      const restored = defaults.find((item) => item.id === id)
      if (restored) {
        await writeTenantConfigJson(
          this.prisma,
          tenantId,
          'integration_targets',
          mergeById(next, [restored])
        )
        return restored
      }
    }
    await writeTenantConfigJson(this.prisma, tenantId, 'integration_targets', next)
    return null
  }
}

export class MCPServerRepository {
  constructor(private readonly prisma = getPrismaClient()) {}

  async list(tenantId: string): Promise<MCPServerConfig[]> {
    const stored = await readTenantConfigJson<Array<Record<string, unknown>>>(
      this.prisma,
      tenantId,
      'mcp_servers',
      []
    )
    return stored.flatMap((candidate) => {
      const item = mapMcpServer(candidate, tenantId)
      return item ? [item] : []
    }).sort((left, right) => left.name.localeCompare(right.name))
  }

  async get(tenantId: string, id: string): Promise<MCPServerConfig | null> {
    const items = await this.list(tenantId)
    return items.find((item) => item.id === id) ?? null
  }

  async upsert(
    tenantId: string,
    input: Omit<MCPServerConfig, 'tenantId' | 'updatedAt'> & { updatedAt?: Date }
  ) {
    const items = await this.list(tenantId)
    const next: MCPServerConfig = {
      ...input,
      tenantId,
      updatedAt: input.updatedAt ?? new Date(),
    }
    await writeTenantConfigJson(
      this.prisma,
      tenantId,
      'mcp_servers',
      [...items.filter((item) => item.id !== input.id), next]
    )
    return next
  }

  async delete(tenantId: string, id: string) {
    const items = await this.list(tenantId)
    await writeTenantConfigJson(
      this.prisma,
      tenantId,
      'mcp_servers',
      items.filter((item) => item.id !== id)
    )
  }
}

export class ToolBindingRepository {
  constructor(private readonly prisma = getPrismaClient()) {}

  async list(tenantId: string): Promise<ToolBinding[]> {
    const defaults = defaultToolBindings(tenantId)
    const stored = await readTenantConfigJson<Array<Record<string, unknown>>>(
      this.prisma,
      tenantId,
      'tool_bindings',
      []
    )
    const parsed = stored.flatMap((candidate) => {
      const item = mapToolBinding(candidate, tenantId)
      return item ? [item] : []
    })
    return mergeById(defaults, parsed).sort((left, right) => left.toolName.localeCompare(right.toolName))
  }

  async getByTool(tenantId: string, toolName: string): Promise<ToolBinding | null> {
    const items = await this.list(tenantId)
    return items.find((item) => item.toolName === toolName) ?? null
  }

  async upsert(
    tenantId: string,
    input: Omit<ToolBinding, 'tenantId' | 'updatedAt'> & { updatedAt?: Date }
  ) {
    const items = await this.list(tenantId)
    const next: ToolBinding = {
      ...input,
      tenantId,
      updatedAt: input.updatedAt ?? new Date(),
    }
    await writeTenantConfigJson(
      this.prisma,
      tenantId,
      'tool_bindings',
      [...items.filter((item) => item.id !== next.id && item.toolName !== next.toolName), next]
    )
    return next
  }
}

export class TenantRepository {
  constructor(private readonly prisma = getPrismaClient()) {}

  async list(): Promise<AdminTenant[]> {
    const rows = await this.prisma.$queryRaw<Array<Record<string, unknown>>>`
      SELECT
        t.id,
        t.name,
        t.slug,
        t.created_at,
        t.updated_at,
        COUNT(u.id)::int AS user_count
      FROM tenants t
      LEFT JOIN users u ON u.tenant_id = t.id
      GROUP BY t.id, t.name, t.slug, t.created_at, t.updated_at
      ORDER BY t.updated_at DESC
    `
    return rows.map((row) => this.mapTenant(row))
  }

  async get(id: string): Promise<AdminTenant | null> {
    const rows = await this.prisma.$queryRaw<Array<Record<string, unknown>>>`
      SELECT
        t.id,
        t.name,
        t.slug,
        t.created_at,
        t.updated_at,
        COUNT(u.id)::int AS user_count
      FROM tenants t
      LEFT JOIN users u ON u.tenant_id = t.id
      WHERE t.id = ${id}
      GROUP BY t.id, t.name, t.slug, t.created_at, t.updated_at
      LIMIT 1
    `
    return rows[0] ? this.mapTenant(rows[0]) : null
  }

  async upsert(input: { id?: string; name: string; slug: string }) {
    const id = input.id ?? crypto.randomUUID()
    await this.prisma.$executeRaw`
      INSERT INTO tenants (id, name, slug, config, created_at, updated_at)
      VALUES (${id}, ${input.name}, ${input.slug}, CAST(${'{}'} AS jsonb), NOW(), NOW())
      ON CONFLICT (id)
      DO UPDATE SET
        name = EXCLUDED.name,
        slug = EXCLUDED.slug,
        updated_at = EXCLUDED.updated_at
    `
    return await this.get(id)
  }

  private mapTenant(row: Record<string, unknown>): AdminTenant {
    return {
      id: String(row.id),
      name: String(row.name),
      slug: String(row.slug),
      createdAt: asDate(row.created_at),
      updatedAt: asDate(row.updated_at),
      userCount: row.user_count != null ? Number(row.user_count) : undefined,
    }
  }
}

export class UserRepository {
  constructor(private readonly prisma = getPrismaClient()) {}

  async listByTenant(tenantId: string): Promise<ManagedUser[]> {
    const rows = await this.prisma.$queryRaw<Array<Record<string, unknown>>>`
      SELECT
        u.id,
        u.tenant_id,
        u.email,
        u.display_name,
        u.department,
        u.external_id,
        u.created_at,
        r.name AS role_name
      FROM users u
      JOIN roles r ON r.id = u.role_id
      WHERE u.tenant_id = ${tenantId}
      ORDER BY u.created_at DESC
    `
    return rows.map((row) => this.mapUser(row))
  }

  async get(id: string, tenantId: string): Promise<ManagedUser | null> {
    const rows = await this.prisma.$queryRaw<Array<Record<string, unknown>>>`
      SELECT
        u.id,
        u.tenant_id,
        u.email,
        u.display_name,
        u.department,
        u.external_id,
        u.created_at,
        r.name AS role_name
      FROM users u
      JOIN roles r ON r.id = u.role_id
      WHERE u.id = ${id} AND u.tenant_id = ${tenantId}
      LIMIT 1
    `
    return rows[0] ? this.mapUser(rows[0]) : null
  }

  async upsert(input: Omit<ManagedUser, 'createdAt'> & { createdAt?: Date }) {
    const roleId = await this.ensureRole(input.role)
    await this.prisma.$executeRaw`
      INSERT INTO users (
        id, tenant_id, external_id, email, display_name, department, role_id, created_at
      )
      VALUES (
        ${input.id},
        ${input.tenantId},
        ${input.externalId ?? null},
        ${input.email},
        ${input.displayName},
        ${input.department ?? null},
        ${roleId},
        ${input.createdAt ?? new Date()}
      )
      ON CONFLICT (tenant_id, email)
      DO UPDATE SET
        id = EXCLUDED.id,
        tenant_id = EXCLUDED.tenant_id,
        external_id = EXCLUDED.external_id,
        email = EXCLUDED.email,
        display_name = EXCLUDED.display_name,
        department = EXCLUDED.department,
        role_id = EXCLUDED.role_id
    `
    const rows = await this.prisma.$queryRaw<Array<Record<string, unknown>>>`
      SELECT
        u.id,
        u.tenant_id,
        u.email,
        u.display_name,
        u.department,
        u.external_id,
        u.created_at,
        r.name AS role_name
      FROM users u
      JOIN roles r ON r.id = u.role_id
      WHERE u.tenant_id = ${input.tenantId} AND u.email = ${input.email}
      LIMIT 1
    `
    return rows[0] ? this.mapUser(rows[0]) : null
  }

  private async ensureRole(role: RoleName): Promise<string> {
    const existing = await this.prisma.$queryRaw<Array<Record<string, unknown>>>`
      SELECT id
      FROM roles
      WHERE name = ${role}
      LIMIT 1
    `
    if (existing[0]?.id) {
      return String(existing[0].id)
    }

    const id = crypto.randomUUID()
    await this.prisma.$executeRaw`
      INSERT INTO roles (id, name, permissions)
      VALUES (${id}, ${role}, CAST(${JSON.stringify(permissionsForRole(role))} AS jsonb))
      ON CONFLICT (name)
      DO NOTHING
    `
    const rows = await this.prisma.$queryRaw<Array<Record<string, unknown>>>`
      SELECT id
      FROM roles
      WHERE name = ${role}
      LIMIT 1
    `
    return String(rows[0]?.id ?? id)
  }

  private mapUser(row: Record<string, unknown>): ManagedUser {
    return {
      id: String(row.id),
      tenantId: String(row.tenant_id),
      email: String(row.email),
      displayName: String(row.display_name),
      department: row.department ? String(row.department) : undefined,
      role: String(row.role_name) as RoleName,
      externalId: row.external_id ? String(row.external_id) : undefined,
      createdAt: asDate(row.created_at),
    }
  }
}

export class ConnectorGovernanceRepository {
  constructor(private readonly prisma = getPrismaClient()) {}

  async get(tenantId: string): Promise<ConnectorGovernance[]> {
    const configRows = await this.prisma.$queryRaw<Array<Record<string, unknown>>>`
      SELECT key, value
      FROM configs
      WHERE tenant_id = ${tenantId}
        AND key IN ('connector_governance', 'channel_bindings')
    `
    const configMap = new Map(configRows.map((row) => [String(row.key), row.value]))
    const governance = normalizeConnectorGovernance(configMap.get('connector_governance'))
    const channelBindings = parseJson<Array<Record<string, unknown>>>(configMap.get('channel_bindings'), [])

    return governance.map((item) => {
      const binding = channelBindings.find((candidate) => candidate.channelId === item.channelId) ?? {}
      return {
        ...item,
        enabled: typeof binding.enabled === 'boolean' ? Boolean(binding.enabled) : item.enabled,
        authMode: typeof binding.authMode === 'string' ? String(binding.authMode) as ConnectorGovernance['authMode'] : item.authMode,
        webhookUrl: typeof binding.webhookUrl === 'string' ? String(binding.webhookUrl) : item.webhookUrl,
        clientId: typeof binding.clientId === 'string' ? String(binding.clientId) : item.clientId,
        externalTenantId: typeof binding.externalTenantId === 'string' ? String(binding.externalTenantId) : item.externalTenantId,
        fromAddress: typeof binding.fromAddress === 'string' ? String(binding.fromAddress) : item.fromAddress,
      }
    })
  }

  async put(tenantId: string, connectors: ConnectorGovernance[]) {
    const normalized = normalizeConnectorGovernance(connectors)
    await this.prisma.$executeRaw`
      INSERT INTO configs (id, tenant_id, key, value, updated_at)
      VALUES (gen_random_uuid()::text, ${tenantId}, 'connector_governance', CAST(${JSON.stringify(normalized)} AS jsonb), NOW())
      ON CONFLICT (tenant_id, key)
      DO UPDATE SET value = EXCLUDED.value, updated_at = EXCLUDED.updated_at
    `

    const channelBindings = normalized.map((connector) => ({
      channelId: connector.channelId,
      enabled: connector.enabled,
      authMode: connector.authMode,
      webhookUrl: connector.webhookUrl,
      clientId: connector.clientId,
      externalTenantId: connector.externalTenantId,
      fromAddress: connector.fromAddress,
    }))
    await this.prisma.$executeRaw`
      INSERT INTO configs (id, tenant_id, key, value, updated_at)
      VALUES (gen_random_uuid()::text, ${tenantId}, 'channel_bindings', CAST(${JSON.stringify(channelBindings)} AS jsonb), NOW())
      ON CONFLICT (tenant_id, key)
      DO UPDATE SET value = EXCLUDED.value, updated_at = EXCLUDED.updated_at
    `

    return normalized
  }
}

export class TenantConfigRepository {
  constructor(private readonly prisma = getPrismaClient()) {}

  async get(tenantId: string): Promise<TenantConfig | null> {
    const tenantRows = await this.prisma.$queryRaw<Array<Record<string, unknown>>>`
      SELECT *
      FROM tenants
      WHERE id = ${tenantId}
      LIMIT 1
    `
    const tenant = tenantRows[0]
    if (!tenant) return null

    const configRows = await this.prisma.$queryRaw<Array<Record<string, unknown>>>`
      SELECT key, value
      FROM configs
      WHERE tenant_id = ${tenantId}
    `
    const configMap = new Map(configRows.map((row) => [String(row.key), row.value]))

    return {
      tenantId,
      name: String(tenant.name),
      slug: String(tenant.slug),
      channels: parseJson(configMap.get('channel_bindings'), []),
      agentConfigs: parseJson(configMap.get('agent_configs'), defaultAgentConfigs()),
      modelRoutingRules: parseJson(configMap.get('model_routing_rules'), []),
      slaDefaults: parseJson(configMap.get('sla_defaults'), {
        1: { responseMinutes: 15, resolveHours: 1 },
        2: { responseMinutes: 60, resolveHours: 4 },
        3: { responseMinutes: 240, resolveHours: 24 },
        4: { responseMinutes: 480, resolveHours: 72 },
      }),
      features: parseJson(configMap.get('feature_flags'), {
        kbEnabled: true,
        autoEscalation: true,
        sentimentAnalysis: false,
        proactiveMonitoring: false,
        emailPollingMinutes: 5,
        approvalsEnabled: true,
        skillRegistryEnabled: true,
        modelRoutingEnabled: true,
      }),
      securityPolicies: parseJson(configMap.get('security_policies'), {
        ssoProvider: 'azure-ad',
        requireApprovalForDestructiveTools: true,
      }),
    }
  }

  async put(tenantId: string, key: string, value: unknown) {
    await this.prisma.$executeRaw`
      INSERT INTO configs (id, tenant_id, key, value, updated_at)
      VALUES (gen_random_uuid()::text, ${tenantId}, ${key}, CAST(${JSON.stringify(value)} AS jsonb), NOW())
      ON CONFLICT (tenant_id, key)
      DO UPDATE SET value = EXCLUDED.value, updated_at = EXCLUDED.updated_at
    `
  }
}

export class KnowledgeRepository {
  constructor(private readonly prisma = getPrismaClient()) {}

  async search(query: KBSearchQuery): Promise<KBSearchResult[]> {
    const topK = query.topK ?? 10
    const rows = await this.prisma.$queryRaw<Array<Record<string, unknown>>>`
      SELECT
        c.id,
        c.article_id,
        c.content AS chunk_content,
        a.tenant_id,
        a.source,
        a.source_url,
        a.title,
        a.content AS article_content,
        a.freshness_score,
        a.ingested_at,
        a.source_updated_at,
        ts_rank_cd(to_tsvector('english', c.content), plainto_tsquery('english', ${query.query})) AS score
      FROM kb_chunks c
      JOIN kb_articles a ON a.id = c.article_id
      WHERE a.tenant_id = ${query.tenantId}
        AND (
          c.content ILIKE ${`%${query.query}%`}
          OR to_tsvector('english', c.content) @@ plainto_tsquery('english', ${query.query})
        )
      ORDER BY score DESC NULLS LAST, a.freshness_score DESC, a.ingested_at DESC
      LIMIT ${topK}
    `
    return rows.map((row: DbRow, index: number) => chunkToSearchResult(row, index + 1))
  }

  async listSources(tenantId: string) {
    const rows = await this.prisma.$queryRaw<Array<Record<string, unknown>>>`
      SELECT *
      FROM kb_sources
      WHERE tenant_id = ${tenantId}
      ORDER BY last_sync_at DESC NULLS LAST
    `
    return rows
  }
}

export class DatabaseService {
  readonly prisma = getPrismaClient()
  readonly tenants = new TenantRepository(this.prisma)
  readonly users = new UserRepository(this.prisma)
  readonly skills = new SkillRepository(this.prisma)
  readonly models = new ModelRoutingRepository(this.prisma)
  readonly approvals = new ApprovalRepository(this.prisma)
  readonly connectors = new ConnectorGovernanceRepository(this.prisma)
  readonly integrations = new IntegrationRepository(this.prisma)
  readonly mcpServers = new MCPServerRepository(this.prisma)
  readonly toolBindings = new ToolBindingRepository(this.prisma)
  readonly tenantConfigs = new TenantConfigRepository(this.prisma)
  readonly knowledge = new KnowledgeRepository(this.prisma)
}

export function createDatabaseService() {
  return new DatabaseService()
}
