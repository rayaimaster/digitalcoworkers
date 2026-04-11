import crypto from 'node:crypto'
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import type { DatabaseService } from '@entclaw/db'
import type { MCPServerConfig, ManagedToolCatalogItem } from '@entclaw/types'
import type { AuthService } from '../services/auth.js'
import type { AuditService } from '../services/audit.js'
import type { AgentConfigStore } from '../services/agent-config-store.js'
import type { MCPAdminService } from '../services/mcp-admin-service.js'

function requestedTenant(req: FastifyRequest, fallbackTenantId: string) {
  const query = (req.query ?? {}) as Record<string, string>
  return String(query.tenantId ?? fallbackTenantId)
}

async function requireMcpAdmin(auth: AuthService, req: FastifyRequest, reply: FastifyReply) {
  const bootstrapTenantId = requestedTenant(req, 'default')
  const identity = await auth.getIdentityFromAuthorization(req.headers.authorization, { tenantId: bootstrapTenantId })
  if (!identity) {
    reply.status(401).send({ success: false, error: 'Unauthenticated' })
    return null
  }
  if (!await auth.checkAccess(identity, 'manage_mcp_servers')) {
    reply.status(403).send({ success: false, error: 'Forbidden' })
    return null
  }
  const canCrossTenant = await auth.checkAccess(identity, 'manage_tenants')
  return { identity, tenantId: canCrossTenant ? requestedTenant(req, identity.tenantId) : identity.tenantId }
}

function defaultCatalogItem(tool: { name: string; description: string; inputSchema?: Record<string, unknown>; namespace?: string }): Partial<ManagedToolCatalogItem> {
  return {
    name: tool.name,
    description: tool.description,
    enabled: true,
    runtimeAvailable: true,
    source: 'custom',
    inputSchema: tool.inputSchema,
    policy: {
      toolName: tool.name,
      category: 'workflow',
      requiredPermissions: [],
      requiresApproval: false,
      destructive: false,
      tenantScoped: true,
      timeoutMs: 20000,
      rateLimitPerMinute: 20,
      inputSensitivity: 'internal',
      mcpNamespace: tool.namespace ?? 'mcp',
      allowedChannels: ['web', 'slack', 'teams', 'email'],
      riskLevel: 'medium',
      auditEvents: ['tool.called'],
    },
  }
}

export async function registerMcpServerRoutes(deps: {
  fastify: FastifyInstance
  auth: AuthService
  audit: AuditService
  db: DatabaseService
  store: AgentConfigStore
  mcpAdmin: MCPAdminService
}) {
  const { fastify, auth, audit, db, store, mcpAdmin } = deps

  fastify.get('/api/v1/admin/mcp/servers', async (req, reply) => {
    const access = await requireMcpAdmin(auth, req, reply)
    if (!access) return
    return reply.send({ success: true, data: await db.mcpServers.list(access.tenantId) })
  })

  fastify.post('/api/v1/admin/mcp/servers', async (req, reply) => {
    const access = await requireMcpAdmin(auth, req, reply)
    if (!access) return
    const body = (req.body ?? {}) as Partial<MCPServerConfig>
    const saved = await db.mcpServers.upsert(access.tenantId, {
      id: body.id ?? crypto.randomUUID(),
      name: String(body.name ?? 'Untitled MCP Server'),
      transport: body.transport ?? 'http_sse',
      endpoint: typeof body.endpoint === 'string' ? body.endpoint : undefined,
      command: typeof body.command === 'string' ? body.command : undefined,
      args: Array.isArray(body.args) ? body.args.map(String) : [],
      env: typeof body.env === 'object' && body.env != null && !Array.isArray(body.env)
        ? Object.fromEntries(Object.entries(body.env).map(([key, value]) => [key, String(value)]))
        : {},
      authHeader: typeof body.authHeader === 'string' ? body.authHeader : undefined,
      authSecretRef: typeof body.authSecretRef === 'string' ? body.authSecretRef : undefined,
      allowedNamespaces: Array.isArray(body.allowedNamespaces) ? body.allowedNamespaces.map(String) : [],
      allowedTools: Array.isArray(body.allowedTools) ? body.allowedTools.map(String) : [],
      enabled: typeof body.enabled === 'boolean' ? body.enabled : true,
      healthStatus: body.healthStatus ?? 'unknown',
      lastSyncAt: body.lastSyncAt,
      lastError: typeof body.lastError === 'string' ? body.lastError : undefined,
      discoveredTools: Array.isArray(body.discoveredTools) ? body.discoveredTools : [],
      updatedBy: access.identity.email,
    })

    audit.log({
      eventType: 'mcp.server.updated',
      actor: 'admin',
      tenantId: access.tenantId,
      userId: access.identity.userId,
      eventData: { serverId: saved.id, updatedBy: access.identity.email },
    })

    return reply.send({ success: true, data: saved })
  })

  fastify.delete<{ Params: { id: string } }>('/api/v1/admin/mcp/servers/:id', async (req, reply) => {
    const access = await requireMcpAdmin(auth, req, reply)
    if (!access) return
    await db.mcpServers.delete(access.tenantId, req.params.id)
    audit.log({
      eventType: 'mcp.server.updated',
      actor: 'admin',
      tenantId: access.tenantId,
      userId: access.identity.userId,
      eventData: { serverId: req.params.id, deleted: true },
    })
    return reply.send({ success: true })
  })

  fastify.post<{ Params: { id: string } }>('/api/v1/admin/mcp/servers/:id/sync-tools', async (req, reply) => {
    const access = await requireMcpAdmin(auth, req, reply)
    if (!access) return
    const server = await db.mcpServers.get(access.tenantId, req.params.id)
    if (!server) {
      return reply.status(404).send({ success: false, error: 'MCP server not found' })
    }

    const discoveredTools = await mcpAdmin.discoverTools(server)
    const updatedServer = await db.mcpServers.upsert(access.tenantId, {
      ...server,
      discoveredTools,
      healthStatus: discoveredTools.length ? 'healthy' : 'degraded',
      lastError: discoveredTools.length ? undefined : 'No tools discovered from MCP server',
      lastSyncAt: new Date(),
      updatedBy: access.identity.email,
    })

    for (const tool of discoveredTools) {
      await store.upsertToolCatalogItem(access.tenantId, defaultCatalogItem(tool), access.identity.email)
      const existing = await db.toolBindings.getByTool(access.tenantId, tool.name)
      await db.toolBindings.upsert(access.tenantId, {
        id: existing?.id ?? `${access.tenantId}:${tool.name}`,
        toolName: tool.name,
        backendKind: 'mcp',
        mcpServerId: updatedServer.id,
        remoteToolName: tool.name,
        namespace: tool.namespace,
        enabled: existing?.enabled ?? true,
        healthStatus: updatedServer.healthStatus,
        readOnly: existing?.readOnly,
        updatedBy: access.identity.email,
      })
    }

    audit.log({
      eventType: 'mcp.sync.completed',
      actor: 'admin',
      tenantId: access.tenantId,
      userId: access.identity.userId,
      eventData: { serverId: updatedServer.id, importedTools: discoveredTools.map((tool) => tool.name) },
    })

    return reply.send({
      success: true,
      data: {
        server: updatedServer,
        tools: discoveredTools,
      },
    })
  })
}
