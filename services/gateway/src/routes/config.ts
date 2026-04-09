import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import type { DatabaseService } from '@entclaw/db'
import type { AuthService } from '../services/auth.js'
import type { AuditService } from '../services/audit.js'

async function requireConfigAdmin(auth: AuthService, req: FastifyRequest, reply: FastifyReply) {
  const query = (req.query ?? {}) as Record<string, string>
  const tenantId = String(query.tenantId ?? 'default')
  const identity = await auth.getIdentityFromAuthorization(req.headers.authorization, { tenantId })
  if (!identity) {
    reply.status(401).send({ success: false, error: 'Unauthenticated' })
    return null
  }
  if (!await auth.checkAccess(identity, 'manage_config')) {
    reply.status(403).send({ success: false, error: 'Forbidden' })
    return null
  }
  return { identity, tenantId }
}

export async function registerTenantConfigRoutes(deps: {
  fastify: FastifyInstance
  auth: AuthService
  audit: AuditService
  db: DatabaseService
}) {
  const { fastify, auth, audit, db } = deps

  fastify.get('/api/v1/admin/config', async (req, reply) => {
    const access = await requireConfigAdmin(auth, req, reply)
    if (!access) return
    const config = await db.tenantConfigs.get(access.tenantId)
    return reply.send({ success: true, data: config })
  })

  fastify.put('/api/v1/admin/config', async (req, reply) => {
    const access = await requireConfigAdmin(auth, req, reply)
    if (!access) return

    const body = (req.body ?? {}) as Record<string, unknown>
    if (body.channels !== undefined) await db.tenantConfigs.put(access.tenantId, 'channel_bindings', body.channels)
    if (body.features !== undefined) await db.tenantConfigs.put(access.tenantId, 'feature_flags', body.features)
    if (body.slaDefaults !== undefined) await db.tenantConfigs.put(access.tenantId, 'sla_defaults', body.slaDefaults)
    if (body.securityPolicies !== undefined) await db.tenantConfigs.put(access.tenantId, 'security_policies', body.securityPolicies)

    audit.log({
      eventType: 'tenant.config.updated',
      actor: 'admin',
      tenantId: access.tenantId,
      userId: access.identity.userId,
      eventData: { updatedBy: access.identity.email, keys: Object.keys(body) },
    })

    const config = await db.tenantConfigs.get(access.tenantId)
    return reply.send({ success: true, data: config })
  })
}
