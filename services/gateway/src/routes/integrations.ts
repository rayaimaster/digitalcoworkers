import crypto from 'node:crypto'
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import type { DatabaseService } from '@entclaw/db'
import type { IntegrationTarget } from '@entclaw/types'
import type { AuthService } from '../services/auth.js'
import type { AuditService } from '../services/audit.js'

function requestedTenant(req: FastifyRequest, fallbackTenantId: string) {
  const query = (req.query ?? {}) as Record<string, string>
  return String(query.tenantId ?? fallbackTenantId)
}

async function requireIntegrationAdmin(auth: AuthService, req: FastifyRequest, reply: FastifyReply) {
  const bootstrapTenantId = requestedTenant(req, 'default')
  const identity = await auth.getIdentityFromAuthorization(req.headers.authorization, { tenantId: bootstrapTenantId })
  if (!identity) {
    reply.status(401).send({ success: false, error: 'Unauthenticated' })
    return null
  }
  if (!await auth.checkAccess(identity, 'manage_integrations')) {
    reply.status(403).send({ success: false, error: 'Forbidden' })
    return null
  }
  const canCrossTenant = await auth.checkAccess(identity, 'manage_tenants')
  return { identity, tenantId: canCrossTenant ? requestedTenant(req, identity.tenantId) : identity.tenantId }
}

export async function registerIntegrationRoutes(deps: {
  fastify: FastifyInstance
  auth: AuthService
  audit: AuditService
  db: DatabaseService
}) {
  const { fastify, auth, audit, db } = deps

  fastify.get('/api/v1/admin/integrations', async (req, reply) => {
    const access = await requireIntegrationAdmin(auth, req, reply)
    if (!access) return
    return reply.send({ success: true, data: await db.integrations.list(access.tenantId) })
  })

  fastify.post('/api/v1/admin/integrations', async (req, reply) => {
    const access = await requireIntegrationAdmin(auth, req, reply)
    if (!access) return
    const body = (req.body ?? {}) as Partial<IntegrationTarget>
    const saved = await db.integrations.upsert(access.tenantId, {
      id: body.id ?? crypto.randomUUID(),
      name: String(body.name ?? 'Untitled Integration'),
      kind: body.kind ?? 'generic_http',
      enabled: typeof body.enabled === 'boolean' ? body.enabled : true,
      description: typeof body.description === 'string' ? body.description : undefined,
      config: typeof body.config === 'object' && body.config != null && !Array.isArray(body.config)
        ? body.config
        : {},
      secretRef: typeof body.secretRef === 'string' ? body.secretRef : undefined,
      healthStatus: body.healthStatus ?? 'unknown',
      lastCheckedAt: body.lastCheckedAt,
      lastError: typeof body.lastError === 'string' ? body.lastError : undefined,
      updatedBy: access.identity.email,
    })

    audit.log({
      eventType: 'integration.updated',
      actor: 'admin',
      tenantId: access.tenantId,
      userId: access.identity.userId,
      eventData: { integrationId: saved.id, updatedBy: access.identity.email },
    })

    return reply.send({ success: true, data: saved })
  })

  fastify.delete<{ Params: { id: string } }>('/api/v1/admin/integrations/:id', async (req, reply) => {
    const access = await requireIntegrationAdmin(auth, req, reply)
    if (!access) return
    const deleted = await db.integrations.delete(access.tenantId, req.params.id)

    audit.log({
      eventType: 'integration.updated',
      actor: 'admin',
      tenantId: access.tenantId,
      userId: access.identity.userId,
      eventData: { integrationId: req.params.id, deleted: true, restoredDefault: Boolean(deleted) },
    })

    return reply.send({ success: true, data: deleted })
  })
}
