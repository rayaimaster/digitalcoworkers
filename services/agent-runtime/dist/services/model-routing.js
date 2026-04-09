"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ModelRoutingService = void 0;
class ModelRoutingService {
    db;
    constructor(db) {
        this.db = db;
    }
    async resolve(tenantId, agentType) {
        const rules = await this.db.models.list(tenantId);
        const exact = rules.find((rule) => rule.enabled && rule.scope === 'agent' && rule.agentType === agentType);
        if (exact)
            return exact;
        const tenantRule = rules.find((rule) => rule.enabled && rule.scope === 'tenant' && !rule.agentType);
        if (tenantRule)
            return tenantRule;
        return rules.find((rule) => rule.enabled && rule.scope === 'global') ?? null;
    }
}
exports.ModelRoutingService = ModelRoutingService;
//# sourceMappingURL=model-routing.js.map