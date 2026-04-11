"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.ToolCatalogStore = void 0;
const ioredis_1 = __importDefault(require("ioredis"));
function clone(value) {
    return JSON.parse(JSON.stringify(value));
}
class ToolCatalogStore {
    redis;
    log;
    constructor(deps) {
        this.redis = new ioredis_1.default(deps.redisUrl, { lazyConnect: true, maxRetriesPerRequest: 3 });
        this.log = deps.log;
    }
    async connect() {
        await this.redis.connect();
    }
    async disconnect() {
        await this.redis.quit();
    }
    async getAll(tenantId) {
        const raw = await this.redis.get(this.key(tenantId));
        if (!raw) {
            return [];
        }
        try {
            const parsed = JSON.parse(raw);
            if (!Array.isArray(parsed)) {
                return [];
            }
            return parsed.flatMap((candidate) => {
                const tool = candidate;
                const name = typeof tool.name === 'string' ? tool.name.trim() : '';
                if (!name)
                    return [];
                const policy = typeof tool.policy === 'object' && tool.policy != null
                    ? tool.policy
                    : null;
                if (!policy)
                    return [];
                return [{
                        name,
                        description: typeof tool.description === 'string' ? tool.description : name,
                        enabled: typeof tool.enabled === 'boolean' ? tool.enabled : true,
                        source: tool.source === 'custom' ? 'custom' : 'builtin',
                        runtimeAvailable: typeof tool.runtimeAvailable === 'boolean' ? tool.runtimeAvailable : true,
                        inputSchema: typeof tool.inputSchema === 'object' && tool.inputSchema != null && !Array.isArray(tool.inputSchema)
                            ? tool.inputSchema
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
                    }];
            }).map((tool) => clone(tool));
        }
        catch (err) {
            this.log.warn({ err, tenantId }, 'Failed to parse tool catalog overrides');
            return [];
        }
    }
    key(tenantId) {
        return `tool-catalog:${tenantId}`;
    }
}
exports.ToolCatalogStore = ToolCatalogStore;
//# sourceMappingURL=tool-catalog-store.js.map