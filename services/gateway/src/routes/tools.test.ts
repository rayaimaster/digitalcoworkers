import Fastify from 'fastify'
import { describe, expect, it, vi } from 'vitest'
import type { ManagedToolCatalogItem, UserIdentity } from '@entclaw/types'
import { registerToolCatalogRoutes } from './tools.js'

const identity: UserIdentity = {
  userId: 'admin-1',
  tenantId: 'tenant-a',
  email: 'admin@example.com',
  displayName: 'Admin User',
  role: 'platform_admin',
}

describe('registerToolCatalogRoutes', () => {
  it('saves tool catalog policy changes through the admin API', async () => {
    const app = Fastify()
    const upsertToolCatalogItem = vi.fn(async (): Promise<ManagedToolCatalogItem> => ({
      name: 'kb_search',
      description: 'Updated description',
      enabled: true,
      source: 'builtin',
      runtimeAvailable: true,
      updatedAt: new Date().toISOString(),
      updatedBy: 'admin@example.com',
      policy: {
        toolName: 'kb_search',
        category: 'knowledge',
        requiredPermissions: [],
        requiresApproval: false,
        destructive: false,
        tenantScoped: true,
        timeoutMs: 10000,
        rateLimitPerMinute: 20,
        inputSensitivity: 'internal',
        mcpNamespace: 'knowledge',
        allowedChannels: ['web', 'slack'],
        riskLevel: 'low',
        auditEvents: ['tool.called'],
      },
    }))
    const auditLog = vi.fn()

    await registerToolCatalogRoutes({
      fastify: app,
      auth: {
        getIdentityFromAuthorization: vi.fn(async () => identity),
        checkAccess: vi.fn(async () => true),
      } as any,
      audit: { log: auditLog } as any,
      store: {
        listToolCatalog: vi.fn(async () => []),
        upsertToolCatalogItem,
        deleteToolCatalogItem: vi.fn(async () => ({ removed: false })),
      } as any,
    })

    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/tools?tenantId=tenant-a',
      headers: { authorization: 'Bearer dev-token' },
      payload: {
        name: 'kb_search',
        description: 'Updated description',
        enabled: true,
        policy: {
          toolName: 'kb_search',
          category: 'knowledge',
          requiredPermissions: [],
          requiresApproval: false,
          destructive: false,
          tenantScoped: true,
          timeoutMs: 10000,
          rateLimitPerMinute: 20,
          inputSensitivity: 'internal',
          mcpNamespace: 'knowledge',
          allowedChannels: ['web', 'slack'],
          riskLevel: 'low',
          auditEvents: ['tool.called'],
        },
      },
    })

    expect(response.statusCode).toBe(200)
    expect(upsertToolCatalogItem).toHaveBeenCalledWith('tenant-a', expect.objectContaining({
      name: 'kb_search',
      description: 'Updated description',
    }), 'admin@example.com')
    expect(auditLog).toHaveBeenCalledWith(expect.objectContaining({
      eventType: 'tool.catalog.updated',
      tenantId: 'tenant-a',
    }))

    await app.close()
  })
})
