import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import type { ManagedToolCatalogItem } from '@entclaw/types'
import type { AgentConfigStore } from '../services/agent-config-store.js'
import type { AuthService } from '../services/auth.js'
import type { AuditService } from '../services/audit.js'

async function resolveToolAdmin(
  auth: AuthService,
  req: FastifyRequest,
  reply: FastifyReply,
  action: 'manage_agents' | 'view_dashboard'
) {
  const query = (req.query ?? {}) as Record<string, string>
  const tenantId = String(query.tenantId ?? 'default')
  const identity = await auth.getIdentityFromAuthorization(req.headers.authorization, { tenantId })

  if (!identity) {
    reply.status(401).send({ success: false, error: 'Unauthenticated' })
    return null
  }

  const allowed = await auth.checkAccess(identity, action)
  if (!allowed) {
    reply.status(403).send({ success: false, error: 'Forbidden' })
    return null
  }

  return { identity, tenantId }
}

export async function registerToolCatalogRoutes(deps: {
  fastify: FastifyInstance
  auth: AuthService
  audit: AuditService
  store: AgentConfigStore
}) {
  const { fastify, auth, audit, store } = deps

  fastify.get('/api/v1/admin/tools', async (req, reply) => {
    const access = await resolveToolAdmin(auth, req, reply, 'view_dashboard')
    if (!access) return
    return reply.send({ success: true, data: await store.listToolCatalog(access.tenantId) })
  })

  fastify.post('/api/v1/admin/tools', async (req, reply) => {
    const access = await resolveToolAdmin(auth, req, reply, 'manage_agents')
    if (!access) return

    const body = (req.body ?? {}) as Partial<ManagedToolCatalogItem>
    const updated = await store.upsertToolCatalogItem(access.tenantId, {
      name: body.name,
      description: body.description,
      enabled: body.enabled,
      runtimeAvailable: body.runtimeAvailable,
      source: body.source,
      inputSchema: body.inputSchema,
      policy: body.policy,
    }, access.identity.email)

    audit.log({
      eventType: 'tool.catalog.updated',
      actor: 'admin',
      tenantId: access.tenantId,
      userId: access.identity.userId,
      eventData: { toolName: updated.name, updatedBy: access.identity.email },
    })

    return reply.send({ success: true, data: updated })
  })

  fastify.delete<{ Params: { name: string } }>('/api/v1/admin/tools/:name', async (req, reply) => {
    const access = await resolveToolAdmin(auth, req, reply, 'manage_agents')
    if (!access) return

    const result = await store.deleteToolCatalogItem(access.tenantId, req.params.name)
    if (!result.removed) {
      return reply.status(404).send({ success: false, error: 'Tool not found' })
    }

    audit.log({
      eventType: 'tool.catalog.deleted',
      actor: 'admin',
      tenantId: access.tenantId,
      userId: access.identity.userId,
      eventData: { toolName: req.params.name, updatedBy: access.identity.email },
    })

    return reply.send({ success: true, data: result.item ?? null })
  })
}
