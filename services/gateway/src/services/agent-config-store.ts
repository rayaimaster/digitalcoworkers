import Redis from 'ioredis';
import type pino from 'pino';
import type {
  AgentType,
  ChannelId,
  EscalationRule,
  ManagedAgentConfig,
  ManagedToolCatalogItem,
  ToolExecutionPolicy,
} from '@entclaw/types';
import {
  createDefaultToolCatalog,
  KNOWN_RUNTIME_TOOLS,
  sortToolCatalog,
} from './tool-catalog.js';

type RedisClient = any;

const AGENT_TYPES: AgentType[] = ['triage', 'resolver', 'escalation'];

type AgentConfigPatch = Partial<
  Pick<
    ManagedAgentConfig,
    | 'enabled'
    | 'systemPrompt'
    | 'modelProvider'
    | 'modelName'
    | 'fallbackChain'
    | 'allowedTools'
    | 'skills'
    | 'maxIterations'
    | 'confidenceThreshold'
    | 'loopConfig'
    | 'escalationRules'
  >
>;

type ToolCatalogPatch = {
  name?: string;
  description?: string;
  enabled?: boolean;
  runtimeAvailable?: boolean;
  source?: ManagedToolCatalogItem['source'];
  inputSchema?: Record<string, unknown>;
  policy?: Partial<ToolExecutionPolicy>;
};

function cloneConfig<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function isAgentType(value: unknown): value is AgentType {
  return typeof value === 'string' && AGENT_TYPES.includes(value as AgentType);
}

function toStringArray(value: unknown, fallback: string[]): string[] {
  if (!Array.isArray(value)) return fallback;
  const normalized = value
    .filter((item): item is string => typeof item === 'string')
    .map((item) => item.trim())
    .filter(Boolean);
  return normalized.length ? normalized : fallback;
}

function toNumber(value: unknown, fallback: number, min?: number, max?: number): number {
  const parsed = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  let result = parsed;
  if (typeof min === 'number') result = Math.max(min, result);
  if (typeof max === 'number') result = Math.min(max, result);
  return result;
}

function sanitizeEscalationRules(value: unknown, fallback: EscalationRule[]): EscalationRule[] {
  if (!Array.isArray(value)) return fallback;

  const rules = value.flatMap((item, index) => {
    const candidate = item as Record<string, unknown>;
    const condition = String(candidate.condition ?? '').trim();
    const targetTeam = String(candidate.targetTeam ?? '').trim();
    if (!condition || !targetTeam) {
      return [];
    }

    const notificationChannel = candidate.notificationChannel;
    const channel: EscalationRule['notificationChannel'] =
      notificationChannel === 'pagerduty' || notificationChannel === 'teams'
      || notificationChannel === 'slack' || notificationChannel === 'email'
      ? notificationChannel
      : 'slack';

    return [{
      id: String(candidate.id ?? `rule-${index + 1}`),
      condition,
      targetTeam,
      priority: toNumber(candidate.priority, 3, 1, 4) as 1 | 2 | 3 | 4,
      notificationChannel: channel,
      autoCreateTicket: Boolean(candidate.autoCreateTicket),
    }];
  });

  return rules.length ? rules : fallback;
}

function sanitizeChannels(value: unknown, fallback?: ChannelId[]) {
  if (!Array.isArray(value)) return fallback;
  const channels = value.flatMap((item) => (
    item === 'web' || item === 'slack' || item === 'teams' || item === 'email'
      ? [item]
      : []
  ));
  return channels.length ? channels : fallback;
}

function sanitizeInputSensitivity(
  value: unknown,
  fallback?: ToolExecutionPolicy['inputSensitivity']
): ToolExecutionPolicy['inputSensitivity'] {
  return value === 'public' || value === 'internal' || value === 'restricted'
    ? value
    : fallback;
}

function sanitizeRiskLevel(value: unknown, fallback: ToolExecutionPolicy['riskLevel']) {
  return value === 'low' || value === 'medium' || value === 'high' || value === 'critical'
    ? value
    : fallback;
}

function normalizeToolPolicy(
  toolName: string,
  base: ToolExecutionPolicy,
  patch?: Partial<ToolExecutionPolicy>
): ToolExecutionPolicy {
  return {
    ...base,
    toolName,
    category:
      patch?.category === 'knowledge'
      || patch?.category === 'itsm'
      || patch?.category === 'directory'
      || patch?.category === 'infra'
      || patch?.category === 'workflow'
        ? patch.category
        : base.category,
    requiredPermissions: toStringArray(patch?.requiredPermissions, base.requiredPermissions),
    requiresApproval: typeof patch?.requiresApproval === 'boolean' ? patch.requiresApproval : base.requiresApproval,
    destructive: typeof patch?.destructive === 'boolean' ? patch.destructive : base.destructive,
    tenantScoped: typeof patch?.tenantScoped === 'boolean' ? patch.tenantScoped : base.tenantScoped,
    timeoutMs: toNumber(patch?.timeoutMs, base.timeoutMs, 1000, 300000),
    rateLimitPerMinute: typeof patch?.rateLimitPerMinute === 'number' || typeof patch?.rateLimitPerMinute === 'string'
      ? toNumber(patch.rateLimitPerMinute, base.rateLimitPerMinute ?? 10, 1, 1000)
      : base.rateLimitPerMinute,
    inputSensitivity: sanitizeInputSensitivity(patch?.inputSensitivity, base.inputSensitivity),
    mcpNamespace: typeof patch?.mcpNamespace === 'string'
      ? patch.mcpNamespace.trim() || undefined
      : base.mcpNamespace,
    allowedChannels: sanitizeChannels(patch?.allowedChannels, base.allowedChannels),
    riskLevel: sanitizeRiskLevel(patch?.riskLevel, base.riskLevel),
    auditEvents: toStringArray(patch?.auditEvents, base.auditEvents),
  };
}

function normalizeToolCatalogItem(
  base: ManagedToolCatalogItem | undefined,
  patch: ToolCatalogPatch,
  updatedBy?: string
): ManagedToolCatalogItem {
  const name = typeof patch.name === 'string' ? patch.name.trim() : '';
  const normalizedName = name || base?.name || '';
  if (!normalizedName) {
    throw new Error('Tool name is required');
  }

  const now = new Date().toISOString();
  const runtimeAvailable = typeof patch.runtimeAvailable === 'boolean'
    ? patch.runtimeAvailable
    : (base?.runtimeAvailable ?? KNOWN_RUNTIME_TOOLS.has(normalizedName));
  const fallbackPolicy: ToolExecutionPolicy = {
    toolName: normalizedName,
    category: 'workflow',
    requiredPermissions: [],
    requiresApproval: false,
    destructive: false,
    tenantScoped: true,
    timeoutMs: 10000,
    rateLimitPerMinute: 10,
    inputSensitivity: 'internal',
    mcpNamespace: 'custom',
    allowedChannels: ['web', 'slack', 'teams', 'email'],
    riskLevel: 'low',
    auditEvents: ['tool.called'],
  };

  const policy = normalizeToolPolicy(normalizedName, base?.policy ?? fallbackPolicy, patch.policy);

  return {
    name: normalizedName,
    description: typeof patch.description === 'string'
      ? patch.description.trim() || base?.description || normalizedName
      : (base?.description ?? normalizedName),
    enabled: typeof patch.enabled === 'boolean' ? patch.enabled : (base?.enabled ?? true),
    source: patch.source ?? base?.source ?? (runtimeAvailable ? 'builtin' : 'custom'),
    runtimeAvailable,
    inputSchema: typeof patch.inputSchema === 'object' && patch.inputSchema != null && !Array.isArray(patch.inputSchema)
      ? cloneConfig(patch.inputSchema)
      : base?.inputSchema,
    policy,
    updatedAt: now,
    updatedBy: updatedBy ?? base?.updatedBy,
  };
}

function normalizeConfig(
  agentType: AgentType,
  base: ManagedAgentConfig,
  patch: AgentConfigPatch,
  updatedBy?: string
): ManagedAgentConfig {
  return {
    ...base,
    agentType,
    agentId: `${agentType}-agent`,
    enabled: typeof patch.enabled === 'boolean' ? patch.enabled : base.enabled,
    systemPrompt: typeof patch.systemPrompt === 'string' ? patch.systemPrompt.trim() || base.systemPrompt : base.systemPrompt,
    modelProvider: typeof patch.modelProvider === 'string' ? patch.modelProvider.trim() || base.modelProvider : base.modelProvider,
    modelName: typeof patch.modelName === 'string' ? patch.modelName.trim() || base.modelName : base.modelName,
    fallbackChain: toStringArray(patch.fallbackChain, base.fallbackChain),
    allowedTools: toStringArray(patch.allowedTools, base.allowedTools),
    skills: toStringArray(patch.skills, base.skills ?? []),
    maxIterations: toNumber(patch.maxIterations, base.maxIterations, 1, 50),
    confidenceThreshold: toNumber(patch.confidenceThreshold, base.confidenceThreshold, 0, 1),
    loopConfig: {
      genericRepeatThreshold: toNumber(patch.loopConfig?.genericRepeatThreshold, base.loopConfig.genericRepeatThreshold, 1, 10),
      pingPongCycles: toNumber(patch.loopConfig?.pingPongCycles, base.loopConfig.pingPongCycles, 1, 10),
      noProgressThreshold: toNumber(patch.loopConfig?.noProgressThreshold, base.loopConfig.noProgressThreshold, 1, 10),
      globalCircuitBreaker: toNumber(patch.loopConfig?.globalCircuitBreaker, base.loopConfig.globalCircuitBreaker, 1, 50),
    },
    escalationRules: sanitizeEscalationRules(patch.escalationRules, base.escalationRules),
    updatedAt: new Date().toISOString(),
    updatedBy: updatedBy ?? base.updatedBy,
  };
}

function defaultAgentConfigs(): Record<AgentType, ManagedAgentConfig> {
  const updatedAt = new Date().toISOString();

  return {
    triage: {
      agentId: 'triage-agent',
      agentType: 'triage',
      displayName: 'Triage Agent',
      description: 'Classifies new issues, sets urgency, and routes work to the best next responder.',
      enabled: true,
      systemPrompt: 'Classify the issue, determine urgency, identify intent, and choose whether the resolver agent can safely continue.',
      modelProvider: 'openai',
      modelName: 'gpt-4o-mini',
      fallbackChain: ['gpt-4o-mini'],
      allowedTools: ['kb_search', 'user_lookup', 'infra_status'],
      skills: [],
      loopConfig: {
        genericRepeatThreshold: 3,
        pingPongCycles: 2,
        noProgressThreshold: 3,
        globalCircuitBreaker: 10,
      },
      maxIterations: 6,
      confidenceThreshold: 0.65,
      escalationRules: [
        {
          id: 'triage-p1',
          condition: 'priority == 1 || category == "security"',
          targetTeam: 'Major Incident',
          priority: 1,
          notificationChannel: 'pagerduty',
          autoCreateTicket: true,
        },
      ],
      updatedAt,
      updatedBy: 'system',
    },
    resolver: {
      agentId: 'resolver-agent',
      agentType: 'resolver',
      displayName: 'Resolver Agent',
      description: 'Investigates issues, uses tools, and attempts end-to-end resolution before escalation.',
      enabled: true,
      systemPrompt: 'Resolve the issue directly when safe, use knowledge and ITSM tooling, and explain the final answer clearly.',
      modelProvider: 'openai',
      modelName: 'gpt-4o',
      fallbackChain: ['gpt-4o-mini'],
      allowedTools: ['kb_search', 'ticket_search', 'ticket_update', 'password_reset', 'infra_status', 'group_membership'],
      skills: [],
      loopConfig: {
        genericRepeatThreshold: 3,
        pingPongCycles: 2,
        noProgressThreshold: 3,
        globalCircuitBreaker: 15,
      },
      maxIterations: 12,
      confidenceThreshold: 0.8,
      escalationRules: [
        {
          id: 'resolver-no-progress',
          condition: 'no_progress || confidence < 0.8',
          targetTeam: 'IT Support',
          priority: 2,
          notificationChannel: 'slack',
          autoCreateTicket: true,
        },
      ],
      updatedAt,
      updatedBy: 'system',
    },
    escalation: {
      agentId: 'escalation-agent',
      agentType: 'escalation',
      displayName: 'Escalation Agent',
      description: 'Packages unresolved work for humans, opens incidents, and routes cases to the right responder group.',
      enabled: true,
      systemPrompt: 'Escalate the issue to the best human queue, preserve context, and create the correct follow-up records.',
      modelProvider: 'openai',
      modelName: 'gpt-4o-mini',
      fallbackChain: ['gpt-4o-mini'],
      allowedTools: ['escalate_human', 'ticket_create', 'ticket_update', 'pagerduty_create_incident'],
      skills: [],
      loopConfig: {
        genericRepeatThreshold: 2,
        pingPongCycles: 1,
        noProgressThreshold: 2,
        globalCircuitBreaker: 6,
      },
      maxIterations: 4,
      confidenceThreshold: 0.5,
      escalationRules: [
        {
          id: 'escalation-major-incident',
          condition: 'priority == 1',
          targetTeam: 'Major Incident',
          priority: 1,
          notificationChannel: 'pagerduty',
          autoCreateTicket: true,
        },
      ],
      updatedAt,
      updatedBy: 'system',
    },
  };
}

export class AgentConfigStore {
  private redis: RedisClient;
  private log: pino.Logger;

  constructor(deps: { redisUrl: string; log: pino.Logger }) {
    this.redis = new Redis(deps.redisUrl, { lazyConnect: true, maxRetriesPerRequest: 3 });
    this.log = deps.log;
  }

  async connect() {
    await this.redis.connect();
  }

  async disconnect() {
    await this.redis.quit();
  }

  isHealthy() {
    return this.redis.status === 'ready';
  }

  async listToolCatalog(tenantId: string): Promise<ManagedToolCatalogItem[]> {
    const catalog = await this.readToolCatalog(tenantId);
    return sortToolCatalog(catalog).map((tool) => cloneConfig(tool));
  }

  async upsertToolCatalogItem(
    tenantId: string,
    patch: ToolCatalogPatch,
    updatedBy?: string
  ): Promise<ManagedToolCatalogItem> {
    const toolName = typeof patch.name === 'string' ? patch.name.trim() : '';
    if (!toolName) {
      throw new Error('Tool name is required');
    }

    const current = await this.readToolCatalog(tenantId);
    const existing = current.find((tool) => tool.name === toolName);
    const next = normalizeToolCatalogItem(existing, patch, updatedBy);
    const remaining = current.filter((tool) => tool.name !== toolName);
    const catalog = sortToolCatalog([...remaining, next]);
    await this.saveToolCatalog(tenantId, catalog);
    this.log.info({ tenantId, toolName, updatedBy }, 'Tool catalog item saved');
    return cloneConfig(next);
  }

  async deleteToolCatalogItem(
    tenantId: string,
    toolName: string
  ): Promise<{ removed: boolean; item?: ManagedToolCatalogItem }> {
    const normalizedName = toolName.trim();
    const current = await this.readToolCatalog(tenantId);
    const existing = current.find((tool) => tool.name === normalizedName);
    if (!existing) {
      return { removed: false };
    }

    const defaults = createDefaultToolCatalog();
    const defaultItem = defaults.find((tool) => tool.name === normalizedName);
    if (defaultItem) {
      const catalog = sortToolCatalog([
        ...current.filter((tool) => tool.name !== normalizedName),
        defaultItem,
      ]);
      await this.saveToolCatalog(tenantId, catalog);
      this.log.info({ tenantId, toolName: normalizedName }, 'Tool catalog item reset to default');
      return { removed: true, item: cloneConfig(defaultItem) };
    }

    const catalog = current.filter((tool) => tool.name !== normalizedName);
    await this.saveToolCatalog(tenantId, catalog);
    this.log.info({ tenantId, toolName: normalizedName }, 'Custom tool catalog item deleted');
    return { removed: true };
  }

  async getAll(tenantId: string): Promise<ManagedAgentConfig[]> {
    const configs = await this.readTenantConfigs(tenantId);
    return AGENT_TYPES.map((agentType) => cloneConfig(configs[agentType]));
  }

  async get(tenantId: string, agentType: AgentType): Promise<ManagedAgentConfig> {
    const configs = await this.readTenantConfigs(tenantId);
    return cloneConfig(configs[agentType]);
  }

  async update(
    tenantId: string,
    agentType: AgentType,
    patch: AgentConfigPatch,
    updatedBy?: string
  ): Promise<ManagedAgentConfig> {
    const configs = await this.readTenantConfigs(tenantId);
    const next = normalizeConfig(agentType, configs[agentType], patch, updatedBy);
    configs[agentType] = next;
    await this.saveTenantConfigs(tenantId, configs);
    this.log.info({ tenantId, agentType, updatedBy }, 'Agent config updated');
    return cloneConfig(next);
  }

  async reset(tenantId: string, agentType: AgentType, updatedBy?: string): Promise<ManagedAgentConfig> {
    const configs = await this.readTenantConfigs(tenantId);
    const defaults = defaultAgentConfigs();
    const next = {
      ...defaults[agentType],
      updatedAt: new Date().toISOString(),
      updatedBy: updatedBy ?? 'system',
    };
    configs[agentType] = next;
    await this.saveTenantConfigs(tenantId, configs);
    this.log.info({ tenantId, agentType, updatedBy }, 'Agent config reset to defaults');
    return cloneConfig(next);
  }

  private key(tenantId: string) {
    return `agent-configs:${tenantId}`;
  }

  private toolCatalogKey(tenantId: string) {
    return `tool-catalog:${tenantId}`;
  }

  private async readTenantConfigs(tenantId: string): Promise<Record<AgentType, ManagedAgentConfig>> {
    const raw = await this.redis.get(this.key(tenantId));
    if (!raw) {
      const defaults = defaultAgentConfigs();
      await this.saveTenantConfigs(tenantId, defaults);
      return defaults;
    }

    const parsed = JSON.parse(raw) as Record<string, ManagedAgentConfig>;
    const normalized = defaultAgentConfigs();

    for (const agentType of AGENT_TYPES) {
      const candidate = parsed[agentType];
      if (!candidate || !isAgentType(candidate.agentType)) {
        continue;
      }
      normalized[agentType] = normalizeConfig(
        agentType,
        normalized[agentType],
        candidate,
        candidate.updatedBy
      );
      normalized[agentType].updatedAt = typeof candidate.updatedAt === 'string'
        ? candidate.updatedAt
        : normalized[agentType].updatedAt;
    }

    return normalized;
  }

  private async saveTenantConfigs(
    tenantId: string,
    configs: Record<AgentType, ManagedAgentConfig>
  ): Promise<void> {
    await this.redis.set(this.key(tenantId), JSON.stringify(configs));
  }

  private async readToolCatalog(tenantId: string): Promise<ManagedToolCatalogItem[]> {
    const raw = await this.redis.get(this.toolCatalogKey(tenantId));
    const defaults = createDefaultToolCatalog();
    if (!raw) {
      await this.saveToolCatalog(tenantId, defaults);
      return defaults;
    }

    try {
      const parsed = JSON.parse(raw) as unknown;
      if (!Array.isArray(parsed)) {
        throw new Error('tool catalog payload must be an array');
      }

      const merged = new Map(defaults.map((tool) => [tool.name, tool] as const));
      for (const candidate of parsed) {
        const item = candidate as Record<string, unknown>;
        const name = typeof item.name === 'string' ? item.name.trim() : '';
        if (!name) continue;
        const normalized = normalizeToolCatalogItem(
          merged.get(name),
          {
            name,
            description: typeof item.description === 'string' ? item.description : undefined,
            enabled: typeof item.enabled === 'boolean' ? item.enabled : undefined,
            policy: typeof item.policy === 'object' && item.policy != null
              ? item.policy as Partial<ToolExecutionPolicy>
              : undefined,
          },
          typeof item.updatedBy === 'string' ? item.updatedBy : undefined
        );
        if (typeof item.updatedAt === 'string') {
          normalized.updatedAt = item.updatedAt;
        }
        if (!merged.has(name) && !KNOWN_RUNTIME_TOOLS.has(name)) {
          normalized.source = 'custom';
          normalized.runtimeAvailable = false;
        }
        merged.set(name, normalized);
      }

      return sortToolCatalog([...merged.values()]);
    } catch (err) {
      this.log.warn({ err, tenantId }, 'Failed to parse tool catalog; resetting to defaults');
      await this.saveToolCatalog(tenantId, defaults);
      return defaults;
    }
  }

  private async saveToolCatalog(
    tenantId: string,
    catalog: ManagedToolCatalogItem[]
  ): Promise<void> {
    await this.redis.set(this.toolCatalogKey(tenantId), JSON.stringify(sortToolCatalog(catalog)));
  }
}
