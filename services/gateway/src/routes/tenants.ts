import crypto from 'crypto'
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import type { DatabaseService } from '@entclaw/db'
import type { AdminTenant } from '@entclaw/types'
import type { AuthService } from '../services/auth.js'
import type { AuditService } from '../services/audit.js'

async function requireTenantAdmin(auth: AuthService, req: FastifyRequest, reply: FastifyReply) {
  const identity = await auth.getIdentityFromAuthorization(req.headers.authorization, { tenantId: 'default' })
  if (!identity) {
    reply.status(401).send({ success: false, error: 'Unauthenticated' })
    return null
  }
  if (!await auth.checkAccess(identity, 'manage_tenants')) {
    reply.status(403).send({ success: false, error: 'Forbidden' })
    return null
  }
  return { identity }
}

export async function registerTenantRoutes(deps: {
  fastify: FastifyInstance
  auth: AuthService
  audit: AuditService
  db: DatabaseService
}) {
  const { fastify, auth, audit, db } = deps

  fastify.get('/api/v1/admin/tenants', async (req, reply) => {
    const access = await requireTenantAdmin(auth, req, reply)
    if (!access) return
    const items = await db.tenants.list()
    return reply.send({ success: true, data: items })
  })

  fastify.post('/api/v1/admin/tenants', async (req, reply) => {
    const access = await requireTenantAdmin(auth, req, reply)
    if (!access) return

    const body = (req.body ?? {}) as Partial<AdminTenant>
    const tenant = await db.tenants.upsert({
      id: body.id ?? crypto.randomUUID(),
      name: String(body.name ?? 'New Tenant'),
      slug: String(body.slug ?? `tenant-${Date.now().toString(36)}`),
    })

    audit.log({
      eventType: body.id ? 'tenant.updated' : 'tenant.created',
      actor: 'admin',
      tenantId: tenant?.id,
      userId: access.identity.userId,
      eventData: { tenantId: tenant?.id, updatedBy: access.identity.email },
    })

    return reply.send({ success: true, data: tenant })
  })
}
