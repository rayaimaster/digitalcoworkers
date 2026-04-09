import { describe, expect, it } from 'vitest'
import type { DatabaseService } from '@entclaw/db'
import type { ModelRoutingRule } from '@entclaw/types'
import { ModelRoutingService } from './model-routing.js'

function makeRule(partial: Partial<ModelRoutingRule>): ModelRoutingRule {
  return {
    id: partial.id ?? 'rule-1',
    scope: partial.scope ?? 'global',
    provider: partial.provider ?? 'openai',
    model: partial.model ?? 'gpt-4o-mini',
    fallbackChain: partial.fallbackChain ?? [],
    enabled: partial.enabled ?? true,
    updatedAt: partial.updatedAt ?? new Date(),
    tenantId: partial.tenantId,
    agentType: partial.agentType,
    conditions: partial.conditions,
    updatedBy: partial.updatedBy,
  }
}

describe('ModelRoutingService', () => {
  it('prefers exact agent rules over tenant and global rules', async () => {
    const rules = [
      makeRule({ id: 'global', scope: 'global', model: 'gpt-4o-mini' }),
      makeRule({ id: 'tenant', scope: 'tenant', tenantId: 'tenant-a', model: 'gpt-4.1-mini' }),
      makeRule({ id: 'agent', scope: 'agent', tenantId: 'tenant-a', agentType: 'resolver', model: 'gpt-4.1' }),
    ]

    const db = {
      models: {
        list: async () => rules,
      },
    } as unknown as DatabaseService

    const service = new ModelRoutingService(db)
    const result = await service.resolve('tenant-a', 'resolver')

    expect(result?.id).toBe('agent')
    expect(result?.model).toBe('gpt-4.1')
  })

  it('falls back from tenant to global when there is no agent-specific rule', async () => {
    const rules = [
      makeRule({ id: 'global', scope: 'global', model: 'gpt-4o-mini' }),
      makeRule({ id: 'tenant', scope: 'tenant', tenantId: 'tenant-a', model: 'gpt-4.1-mini' }),
    ]

    const db = {
      models: {
        list: async () => rules,
      },
    } as unknown as DatabaseService

    const service = new ModelRoutingService(db)
    const result = await service.resolve('tenant-a', 'escalation')

    expect(result?.id).toBe('tenant')
    expect(result?.model).toBe('gpt-4.1-mini')
  })
})
