import Redis from 'ioredis'
import type pino from 'pino'
import type { ManagedToolCatalogItem, ToolExecutionPolicy } from '@entclaw/types'

type RedisClient = any

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

export class ToolCatalogStore {
  private redis: RedisClient
  private log: pino.Logger

  constructor(deps: { redisUrl: string; log: pino.Logger }) {
    this.redis = new Redis(deps.redisUrl, { lazyConnect: true, maxRetriesPerRequest: 3 })
    this.log = deps.log
  }

  async connect() {
    await this.redis.connect()
  }

  async disconnect() {
    await this.redis.quit()
  }

  async getAll(tenantId: string): Promise<ManagedToolCatalogItem[]> {
    const raw = await this.redis.get(this.key(tenantId))
    if (!raw) {
      return []
    }

    try {
      const parsed = JSON.parse(raw) as unknown
      if (!Array.isArray(parsed)) {
        return []
      }

      return parsed.flatMap((candidate) => {
        const tool = candidate as Record<string, unknown>
        const name = typeof tool.name === 'string' ? tool.name.trim() : ''
        if (!name) return []

        const policy = typeof tool.policy === 'object' && tool.policy != null
          ? tool.policy as ToolExecutionPolicy
          : null

        if (!policy) return []

        return [{
          name,
          description: typeof tool.description === 'string' ? tool.description : name,
          enabled: typeof tool.enabled === 'boolean' ? tool.enabled : true,
          source: tool.source === 'custom' ? 'custom' : 'builtin',
          runtimeAvailable: typeof tool.runtimeAvailable === 'boolean' ? tool.runtimeAvailable : true,
          inputSchema: typeof tool.inputSchema === 'object' && tool.inputSchema != null && !Array.isArray(tool.inputSchema)
            ? tool.inputSchema as Record<string, unknown>
            : undefined,
          policy: {
            ...policy,
            toolName: name,
            requiredPermissions: Array.isArray(policy.requiredPermissions) ? policy.requiredPermissions.map(String) : [],
            allowedChannels: Array.isArray(policy.allowedChannels) ? policy.allowedChannels : undefined,
            auditEvents: Array.isArray(policy.auditEvents) ? policy.auditEvents.map(String) : [],
          },
          updatedAt: typeof tool.updatedAt === 'string' ? tool.updatedAt : new Date().toISOString(),
          updatedBy: typeof tool.updatedBy === 'string' ? tool.updatedBy : undefined,
        } satisfies ManagedToolCatalogItem]
      }).map((tool) => clone(tool))
    } catch (err) {
      this.log.warn({ err, tenantId }, 'Failed to parse tool catalog overrides')
      return []
    }
  }

  private key(tenantId: string) {
    return `tool-catalog:${tenantId}`
  }
}
