import type { DatabaseService } from '@entclaw/db'
import type { AgentType, ModelRoutingRule } from '@entclaw/types'

export class ModelRoutingService {
  constructor(private readonly db: DatabaseService) {}

  async resolve(tenantId: string, agentType: AgentType): Promise<ModelRoutingRule | null> {
    const rules = await this.db.models.list(tenantId)
    const exact = rules.find((rule) => rule.enabled && rule.scope === 'agent' && rule.agentType === agentType)
    if (exact) return exact

    const tenantRule = rules.find((rule) => rule.enabled && rule.scope === 'tenant' && !rule.agentType)
    if (tenantRule) return tenantRule

    return rules.find((rule) => rule.enabled && rule.scope === 'global') ?? null
  }
}
