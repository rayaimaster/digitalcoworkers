import { PrismaClient, Prisma } from '@prisma/client';
import type { AdminTenant, ApprovalRequest, ChannelId, ConnectorGovernance, IntegrationTarget, KBSearchQuery, KBSearchResult, MCPServerConfig, ManagedUser, ModelRoutingRule, Skill, TenantConfig, ToolBinding, UserIdentity } from '@entclaw/types';
export { PrismaClient, Prisma };
export declare function loadWorkspaceEnv({ cwd }?: {
    cwd?: string;
}): void;
export declare function getPrismaClient(): PrismaClient<Prisma.PrismaClientOptions, never, import("@prisma/client/runtime/library").DefaultArgs>;
export declare class SkillRepository {
    private readonly prisma;
    constructor(prisma?: PrismaClient<Prisma.PrismaClientOptions, never, import("@prisma/client/runtime/library").DefaultArgs>);
    listVisible(tenantId: string): Promise<Skill[]>;
    listByIds(tenantId: string, ids: string[]): Promise<Skill[]>;
    get(id: string): Promise<Skill | null>;
    upsert(input: Omit<Skill, 'updatedAt'> & {
        updatedAt?: Date;
    }): Promise<Skill | null>;
    delete(id: string, tenantId: string): Promise<void>;
    private mapSkill;
}
export declare class ModelRoutingRepository {
    private readonly prisma;
    constructor(prisma?: PrismaClient<Prisma.PrismaClientOptions, never, import("@prisma/client/runtime/library").DefaultArgs>);
    list(tenantId?: string): Promise<ModelRoutingRule[]>;
    upsert(rule: Omit<ModelRoutingRule, 'updatedAt'> & {
        updatedAt?: Date;
    }): Promise<ModelRoutingRule | null>;
    private mapRule;
}
export declare class ApprovalRepository {
    private readonly prisma;
    constructor(prisma?: PrismaClient<Prisma.PrismaClientOptions, never, import("@prisma/client/runtime/library").DefaultArgs>);
    list(tenantId: string, status?: ApprovalRequest['status']): Promise<ApprovalRequest[]>;
    create(input: ApprovalRequest, context?: {
        channelId?: ChannelId;
        user?: UserIdentity;
    }): Promise<ApprovalRequest>;
    resolve(id: string, status: 'approved' | 'denied' | 'expired', resolvedBy: string, resolutionNotes?: string): Promise<ApprovalRequest | null>;
    private mapApproval;
    private ensureApprovalReferences;
    private ensureTenantRecord;
    private ensureUserRecord;
    private ensureSessionRecord;
}
export declare class IntegrationRepository {
    private readonly prisma;
    constructor(prisma?: PrismaClient<Prisma.PrismaClientOptions, never, import("@prisma/client/runtime/library").DefaultArgs>);
    list(tenantId: string): Promise<IntegrationTarget[]>;
    get(tenantId: string, id: string): Promise<IntegrationTarget | null>;
    upsert(tenantId: string, input: Omit<IntegrationTarget, 'tenantId' | 'updatedAt'> & {
        updatedAt?: Date;
    }): Promise<IntegrationTarget>;
    delete(tenantId: string, id: string): Promise<IntegrationTarget | null>;
}
export declare class MCPServerRepository {
    private readonly prisma;
    constructor(prisma?: PrismaClient<Prisma.PrismaClientOptions, never, import("@prisma/client/runtime/library").DefaultArgs>);
    list(tenantId: string): Promise<MCPServerConfig[]>;
    get(tenantId: string, id: string): Promise<MCPServerConfig | null>;
    upsert(tenantId: string, input: Omit<MCPServerConfig, 'tenantId' | 'updatedAt'> & {
        updatedAt?: Date;
    }): Promise<MCPServerConfig>;
    delete(tenantId: string, id: string): Promise<void>;
}
export declare class ToolBindingRepository {
    private readonly prisma;
    constructor(prisma?: PrismaClient<Prisma.PrismaClientOptions, never, import("@prisma/client/runtime/library").DefaultArgs>);
    list(tenantId: string): Promise<ToolBinding[]>;
    getByTool(tenantId: string, toolName: string): Promise<ToolBinding | null>;
    upsert(tenantId: string, input: Omit<ToolBinding, 'tenantId' | 'updatedAt'> & {
        updatedAt?: Date;
    }): Promise<ToolBinding>;
}
export declare class TenantRepository {
    private readonly prisma;
    constructor(prisma?: PrismaClient<Prisma.PrismaClientOptions, never, import("@prisma/client/runtime/library").DefaultArgs>);
    list(): Promise<AdminTenant[]>;
    get(id: string): Promise<AdminTenant | null>;
    upsert(input: {
        id?: string;
        name: string;
        slug: string;
    }): Promise<AdminTenant | null>;
    private mapTenant;
}
export declare class UserRepository {
    private readonly prisma;
    constructor(prisma?: PrismaClient<Prisma.PrismaClientOptions, never, import("@prisma/client/runtime/library").DefaultArgs>);
    listByTenant(tenantId: string): Promise<ManagedUser[]>;
    get(id: string, tenantId: string): Promise<ManagedUser | null>;
    upsert(input: Omit<ManagedUser, 'createdAt'> & {
        createdAt?: Date;
    }): Promise<ManagedUser | null>;
    private ensureRole;
    private mapUser;
}
export declare class ConnectorGovernanceRepository {
    private readonly prisma;
    constructor(prisma?: PrismaClient<Prisma.PrismaClientOptions, never, import("@prisma/client/runtime/library").DefaultArgs>);
    get(tenantId: string): Promise<ConnectorGovernance[]>;
    put(tenantId: string, connectors: ConnectorGovernance[]): Promise<ConnectorGovernance[]>;
}
export declare class TenantConfigRepository {
    private readonly prisma;
    constructor(prisma?: PrismaClient<Prisma.PrismaClientOptions, never, import("@prisma/client/runtime/library").DefaultArgs>);
    get(tenantId: string): Promise<TenantConfig | null>;
    put(tenantId: string, key: string, value: unknown): Promise<void>;
}
export declare class KnowledgeRepository {
    private readonly prisma;
    constructor(prisma?: PrismaClient<Prisma.PrismaClientOptions, never, import("@prisma/client/runtime/library").DefaultArgs>);
    search(query: KBSearchQuery): Promise<KBSearchResult[]>;
    listSources(tenantId: string): Promise<Record<string, unknown>[]>;
}
export declare class DatabaseService {
    readonly prisma: PrismaClient<Prisma.PrismaClientOptions, never, import("@prisma/client/runtime/library").DefaultArgs>;
    readonly tenants: TenantRepository;
    readonly users: UserRepository;
    readonly skills: SkillRepository;
    readonly models: ModelRoutingRepository;
    readonly approvals: ApprovalRepository;
    readonly connectors: ConnectorGovernanceRepository;
    readonly integrations: IntegrationRepository;
    readonly mcpServers: MCPServerRepository;
    readonly toolBindings: ToolBindingRepository;
    readonly tenantConfigs: TenantConfigRepository;
    readonly knowledge: KnowledgeRepository;
}
export declare function createDatabaseService(): DatabaseService;
//# sourceMappingURL=index.d.ts.map