"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const vitest_1 = require("vitest");
const registry_js_1 = require("./registry.js");
const log = {
    info: vitest_1.vi.fn(),
    warn: vitest_1.vi.fn(),
    error: vitest_1.vi.fn(),
    debug: vitest_1.vi.fn(),
};
const identity = {
    userId: 'user-1',
    tenantId: 'tenant-a',
    email: 'user@example.com',
    displayName: 'User Example',
    role: 'end_user',
};
(0, vitest_1.describe)('ToolRegistry', () => {
    (0, vitest_1.it)('queues approval instead of executing high-risk tools directly', async () => {
        const requestApproval = vitest_1.vi.fn(async () => ({
            id: 'approval-1',
            tenantId: 'tenant-a',
            sessionId: 'session-1',
            toolName: 'password_reset',
            requestedByAgent: 'resolver',
            requestedByUserId: 'user-1',
            requestedByEmail: 'user@example.com',
            riskLevel: 'high',
            justification: 'Password reset requires approval',
            payload: { email: 'user@example.com' },
            status: 'pending',
            requestedAt: new Date(),
        }));
        const registry = new registry_js_1.ToolRegistry(log, {
            approvals: { requestApproval },
        });
        const result = await registry.execute({
            name: 'password_reset',
            args: { email: 'user@example.com' },
            sessionId: 'session-1',
            tenantId: 'tenant-a',
            agentType: 'resolver',
            identity,
        });
        (0, vitest_1.expect)(requestApproval).toHaveBeenCalledOnce();
        (0, vitest_1.expect)(result).toMatchObject({
            success: false,
            approvalRequired: true,
            approvalId: 'approval-1',
        });
    });
    (0, vitest_1.it)('uses the DB-backed KB search when a tenant-scoped knowledge repository is available', async () => {
        const search = vitest_1.vi.fn(async () => [
            {
                article: {
                    id: 'kb-1',
                    tenantId: 'tenant-a',
                    source: 'manual',
                    title: 'VPN Guide',
                    content: 'Reset your VPN by reconnecting.',
                    ingestedAt: new Date(),
                },
                chunk: 'Reset your VPN by reconnecting.',
                score: 0.91,
                rank: 1,
            },
        ]);
        const db = {
            knowledge: { search },
        };
        const registry = new registry_js_1.ToolRegistry(log, { db });
        const result = await registry.execute({
            name: 'kb_search',
            args: { query: 'vpn reset' },
            sessionId: 'session-1',
            tenantId: 'tenant-a',
            agentType: 'resolver',
            identity,
        });
        (0, vitest_1.expect)(search).toHaveBeenCalledWith({
            tenantId: 'tenant-a',
            query: 'vpn reset',
            topK: undefined,
            categoryFilter: undefined,
        });
        (0, vitest_1.expect)(JSON.stringify(result)).toContain('VPN Guide');
    });
    (0, vitest_1.it)('denies tool execution when input sensitivity exceeds the declared policy', async () => {
        const registry = new registry_js_1.ToolRegistry(log);
        const result = await registry.execute({
            name: 'kb_search',
            args: { query: 'Reset password for alice@example.com and use secret token 1234567890123456' },
            sessionId: 'session-1',
            tenantId: 'tenant-a',
            agentType: 'resolver',
            identity,
        });
        (0, vitest_1.expect)(result).toMatchObject({
            success: false,
            denied: true,
        });
        (0, vitest_1.expect)(String('error' in result ? result.error : '')).toContain('sensitivity');
    });
    (0, vitest_1.it)('honors tenant tool catalog overrides for list and execution', async () => {
        const registry = new registry_js_1.ToolRegistry(log, {
            catalogStore: {
                getAll: vitest_1.vi.fn(async () => [{
                        name: 'kb_search',
                        description: 'Tenant specific KB search',
                        enabled: false,
                        source: 'builtin',
                        runtimeAvailable: true,
                        updatedAt: new Date().toISOString(),
                        policy: {
                            toolName: 'kb_search',
                            category: 'knowledge',
                            requiredPermissions: [],
                            requiresApproval: false,
                            destructive: false,
                            tenantScoped: true,
                            timeoutMs: 10000,
                            rateLimitPerMinute: 24,
                            inputSensitivity: 'internal',
                            mcpNamespace: 'knowledge',
                            allowedChannels: ['web'],
                            riskLevel: 'low',
                            auditEvents: ['tool.called'],
                        },
                    }]),
            },
        });
        await registry.hydrateTenantCatalog('tenant-a');
        (0, vitest_1.expect)(registry.listTools(undefined, 'tenant-a').some((tool) => tool.name === 'kb_search')).toBe(false);
        const result = await registry.execute({
            name: 'kb_search',
            args: { query: 'vpn reset' },
            sessionId: 'session-1',
            tenantId: 'tenant-a',
            agentType: 'resolver',
            identity,
        });
        (0, vitest_1.expect)(result).toMatchObject({
            success: false,
            denied: false,
        });
        (0, vitest_1.expect)(String('error' in result ? result.error : '')).toContain('disabled');
    });
});
//# sourceMappingURL=registry.test.js.map