import crypto from 'crypto'
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import type { DatabaseService } from '@entclaw/db'
import type { ModelRoutingRule } from '@entclaw/types'
import type { AuthService } from '../services/auth.js'
import type { AuditService } from '../services/audit.js'

async function requireModelAdmin(auth: AuthService, req: FastifyRequest, reply: FastifyReply) {
  const query = (req.query ?? {}) as Record<string, string>
  const tenantId = String(query.tenantId ?? 'default')
  const identity = await auth.getIdentityFromAuthorization(req.headers.authorization, { tenantId })
  if (!identity) {
    reply.status(401).send({ success: false, error: 'Unauthenticated' })
    return null
  }
  if (!await auth.checkAccess(identity, 'manage_models')) {
    reply.status(403).send({ success: false, error: 'Forbidden' })
    return null
  }
  return { identity, tenantId }
}

export async function registerModelRoutes(deps: {
  fastify: FastifyInstance
  auth: AuthService
  audit: AuditService
  db: DatabaseService
}) {
  const { fastify, auth, audit, db } = deps

  fastify.get('/api/v1/admin/models', async (req, reply) => {
    const access = await requireModelAdmin(auth, req, reply)
    if (!access) return
    const rules = await db.models.list(access.tenantId)
    return reply.send({ success: true, data: rules })
  })

  fastify.put('/api/v1/admin/models', async (req, reply) => {
    const access = await requireModelAdmin(auth, req, reply)
    if (!access) return

    const body = (req.body ?? {}) as { rules?: Partial<ModelRoutingRule>[] } & Partial<ModelRoutingRule>
    const payload = Array.isArray(body.rules) ? body.rules : [body]
    const saved = []

    for (const rule of payload) {
      const result = await db.models.upsert({
        id: rule.id ?? crypto.randomUUID(),
        tenantId: rule.scope === 'global' ? undefined : access.tenantId,
        scope: rule.scope ?? 'tenant',
        agentType: rule.agentType,
        provider: rule.provider ?? 'azure-openai',
        model: rule.model ?? 'gpt-4o',
        fallbackChain: Array.isArray(rule.fallbackChain) ? rule.fallbackChain.map(String) : ['gpt-4o-mini'],
        conditions: rule.conditions ?? {},
        enabled: typeof rule.enabled === 'boolean' ? rule.enabled : true,
        updatedBy: access.identity.email,
      })
      if (result) saved.push(result)
    }

    audit.log({
      eventType: 'model.routing.updated',
      actor: 'admin',
      tenantId: access.tenantId,
      userId: access.identity.userId,
      eventData: { updatedBy: access.identity.email, count: saved.length },
    })

    return reply.send({ success: true, data: saved })
  })
}
