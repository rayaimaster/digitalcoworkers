"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const vitest_1 = require("vitest");
const model_routing_js_1 = require("./model-routing.js");
function makeRule(partial) {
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
    };
}
(0, vitest_1.describe)('ModelRoutingService', () => {
    (0, vitest_1.it)('prefers exact agent rules over tenant and global rules', async () => {
        const rules = [
            makeRule({ id: 'global', scope: 'global', model: 'gpt-4o-mini' }),
            makeRule({ id: 'tenant', scope: 'tenant', tenantId: 'tenant-a', model: 'gpt-4.1-mini' }),
            makeRule({ id: 'agent', scope: 'agent', tenantId: 'tenant-a', agentType: 'resolver', model: 'gpt-4.1' }),
        ];
        const db = {
            models: {
                list: async () => rules,
            },
        };
        const service = new model_routing_js_1.ModelRoutingService(db);
        const result = await service.resolve('tenant-a', 'resolver');
        (0, vitest_1.expect)(result?.id).toBe('agent');
        (0, vitest_1.expect)(result?.model).toBe('gpt-4.1');
    });
    (0, vitest_1.it)('falls back from tenant to global when there is no agent-specific rule', async () => {
        const rules = [
            makeRule({ id: 'global', scope: 'global', model: 'gpt-4o-mini' }),
            makeRule({ id: 'tenant', scope: 'tenant', tenantId: 'tenant-a', model: 'gpt-4.1-mini' }),
        ];
        const db = {
            models: {
                list: async () => rules,
            },
        };
        const service = new model_routing_js_1.ModelRoutingService(db);
        const result = await service.resolve('tenant-a', 'escalation');
        (0, vitest_1.expect)(result?.id).toBe('tenant');
        (0, vitest_1.expect)(result?.model).toBe('gpt-4.1-mini');
    });
});
//# sourceMappingURL=model-routing.test.js.map