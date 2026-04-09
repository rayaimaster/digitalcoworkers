import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import type { DatabaseService } from '@entclaw/db'
import type { ConnectorGovernance } from '@entclaw/types'
import type { AuthService } from '../services/auth.js'
import type { AuditService } from '../services/audit.js'

function requestedTenant(req: FastifyRequest, fallbackTenantId: string) {
  const query = (req.query ?? {}) as Record<string, string>
  return String(query.tenantId ?? fallbackTenantId)
}

async function requireConnectorAdmin(auth: AuthService, req: FastifyRequest, reply: FastifyReply) {
  const bootstrapTenantId = requestedTenant(req, 'default')
  const identity = await auth.getIdentityFromAuthorization(req.headers.authorization, { tenantId: bootstrapTenantId })
  if (!identity) {
    reply.status(401).send({ success: false, error: 'Unauthenticated' })
    return null
  }
  if (!await auth.checkAccess(identity, 'manage_connectors')) {
    reply.status(403).send({ success: false, error: 'Forbidden' })
    return null
  }
  const canCrossTenant = await auth.checkAccess(identity, 'manage_tenants')
  return { identity, canCrossTenant }
}

export async function registerConnectorRoutes(deps: {
  fastify: FastifyInstance
  auth: AuthService
  audit: AuditService
  db: DatabaseService
}) {
  const { fastify, auth, audit, db } = deps

  fastify.get('/api/v1/admin/connectors', async (req, reply) => {
    const access = await requireConnectorAdmin(auth, req, reply)
    if (!access) return
    const tenantId = access.canCrossTenant ? requestedTenant(req, access.identity.tenantId) : access.identity.tenantId
    const items = await db.connectors.get(tenantId)
    return reply.send({ success: true, data: items })
  })

  fastify.put('/api/v1/admin/connectors', async (req, reply) => {
    const access = await requireConnectorAdmin(auth, req, reply)
    if (!access) return
    const body = (req.body ?? {}) as { connectors?: ConnectorGovernance[] }
    const tenantId = access.canCrossTenant ? requestedTenant(req, access.identity.tenantId) : access.identity.tenantId
    const saved = await db.connectors.put(tenantId, Array.isArray(body.connectors) ? body.connectors : [])

    audit.log({
      eventType: 'connector.governance.updated',
      actor: 'admin',
      tenantId,
      userId: access.identity.userId,
      eventData: { updatedBy: access.identity.email, count: saved.length },
    })

    return reply.send({ success: true, data: saved })
  })
}
