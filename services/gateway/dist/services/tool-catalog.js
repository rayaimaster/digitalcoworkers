"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.KNOWN_RUNTIME_TOOLS = void 0;
exports.createDefaultToolCatalog = createDefaultToolCatalog;
exports.sortToolCatalog = sortToolCatalog;
const ALL_CHANNELS = ['web', 'slack', 'teams', 'email'];
function createPolicy(toolName, overrides) {
    return {
        toolName,
        category: overrides.category ?? 'workflow',
        requiredPermissions: overrides.requiredPermissions ?? [],
        requiresApproval: overrides.requiresApproval ?? false,
        destructive: overrides.destructive ?? false,
        tenantScoped: overrides.tenantScoped ?? true,
        timeoutMs: overrides.timeoutMs ?? 10_000,
        rateLimitPerMinute: overrides.rateLimitPerMinute,
        inputSensitivity: overrides.inputSensitivity ?? 'internal',
        mcpNamespace: overrides.mcpNamespace,
        allowedChannels: overrides.allowedChannels ?? ALL_CHANNELS,
        riskLevel: overrides.riskLevel ?? 'low',
        auditEvents: overrides.auditEvents ?? ['tool.called'],
    };
}
function createItem(name, description, policy) {
    return {
        name,
        description,
        enabled: true,
        source: 'builtin',
        runtimeAvailable: true,
        policy: createPolicy(name, policy),
    };
}
const BUILT_IN_TOOL_CATALOG = [
    createItem('kb_search', 'Search the IT knowledge base for relevant articles', {
        category: 'knowledge',
        rateLimitPerMinute: 24,
        inputSensitivity: 'internal',
        mcpNamespace: 'knowledge',
        riskLevel: 'low',
    }),
    createItem('doc_search', 'Search documents and article sources across the enterprise knowledge estate', {
        category: 'knowledge',
        rateLimitPerMinute: 20,
        inputSensitivity: 'internal',
        mcpNamespace: 'knowledge',
        riskLevel: 'low',
    }),
    createItem('ticket_create', 'Create an IT helpdesk ticket in ServiceNow or Jira', {
        category: 'itsm',
        rateLimitPerMinute: 12,
        inputSensitivity: 'internal',
        mcpNamespace: 'itsm',
        riskLevel: 'medium',
    }),
    createItem('ticket_update', 'Update an existing IT helpdesk ticket', {
        category: 'itsm',
        rateLimitPerMinute: 20,
        inputSensitivity: 'internal',
        mcpNamespace: 'itsm',
        riskLevel: 'medium',
    }),
    createItem('ticket_search', 'Search existing IT tickets', {
        category: 'itsm',
        rateLimitPerMinute: 18,
        inputSensitivity: 'internal',
        mcpNamespace: 'itsm',
        riskLevel: 'low',
    }),
    createItem('ticket_close', 'Close an existing IT ticket after confirmation', {
        category: 'itsm',
        requiredPermissions: ['escalate_session'],
        requiresApproval: true,
        destructive: true,
        rateLimitPerMinute: 10,
        inputSensitivity: 'internal',
        mcpNamespace: 'itsm',
        riskLevel: 'high',
        auditEvents: ['tool.called', 'approval.requested'],
    }),
    createItem('user_lookup', 'Look up a user in the enterprise directory (AD / Entra ID)', {
        category: 'directory',
        rateLimitPerMinute: 30,
        inputSensitivity: 'restricted',
        mcpNamespace: 'directory',
        riskLevel: 'low',
    }),
    createItem('group_membership', 'Get a user\'s Active Directory / Entra ID group memberships', {
        category: 'directory',
        rateLimitPerMinute: 24,
        inputSensitivity: 'restricted',
        mcpNamespace: 'directory',
        riskLevel: 'low',
    }),
    createItem('password_reset', 'Initiate a self-service password reset for a user', {
        category: 'directory',
        requiresApproval: true,
        destructive: true,
        rateLimitPerMinute: 8,
        inputSensitivity: 'restricted',
        mcpNamespace: 'directory',
        riskLevel: 'high',
        auditEvents: ['tool.called', 'approval.requested'],
    }),
    createItem('infra_status', 'Check the health status of an infrastructure component', {
        category: 'infra',
        rateLimitPerMinute: 18,
        inputSensitivity: 'internal',
        mcpNamespace: 'infra',
        riskLevel: 'low',
    }),
    createItem('cmdb_lookup', 'Look up a configuration item or service in the CMDB', {
        category: 'infra',
        rateLimitPerMinute: 16,
        inputSensitivity: 'internal',
        mcpNamespace: 'infra',
        riskLevel: 'low',
    }),
    createItem('approval_request', 'Create an explicit approval request for a risky or destructive action', {
        category: 'workflow',
        rateLimitPerMinute: 12,
        inputSensitivity: 'internal',
        mcpNamespace: 'workflow',
        riskLevel: 'medium',
        auditEvents: ['approval.requested'],
    }),
    createItem('escalate_human', 'Flag the current session for human IT agent takeover', {
        category: 'workflow',
        requiresApproval: true,
        destructive: true,
        rateLimitPerMinute: 10,
        inputSensitivity: 'internal',
        mcpNamespace: 'workflow',
        riskLevel: 'high',
        auditEvents: ['tool.called', 'approval.requested'],
    }),
    createItem('notify_channel', 'Send a notification to a collaboration channel or webhook', {
        category: 'workflow',
        rateLimitPerMinute: 30,
        inputSensitivity: 'internal',
        mcpNamespace: 'workflow',
        riskLevel: 'medium',
    }),
    createItem('pagerduty_create_incident', 'Create a PagerDuty incident to alert the on-call IT team', {
        category: 'workflow',
        requiresApproval: true,
        destructive: true,
        rateLimitPerMinute: 8,
        inputSensitivity: 'restricted',
        mcpNamespace: 'workflow',
        riskLevel: 'critical',
        auditEvents: ['tool.called', 'approval.requested'],
    }),
    createItem('runbook_execute', 'Execute an approved operational runbook against tenant infrastructure', {
        category: 'workflow',
        requiredPermissions: ['manage_models'],
        requiresApproval: true,
        destructive: true,
        timeoutMs: 300_000,
        rateLimitPerMinute: 4,
        inputSensitivity: 'restricted',
        mcpNamespace: 'workflow',
        riskLevel: 'critical',
        auditEvents: ['tool.called', 'approval.requested'],
    }),
];
exports.KNOWN_RUNTIME_TOOLS = new Set(BUILT_IN_TOOL_CATALOG.map((tool) => tool.name));
function createDefaultToolCatalog(updatedAt = new Date().toISOString()) {
    return BUILT_IN_TOOL_CATALOG.map((tool) => ({
        ...tool,
        policy: {
            ...tool.policy,
            requiredPermissions: [...tool.policy.requiredPermissions],
            allowedChannels: tool.policy.allowedChannels ? [...tool.policy.allowedChannels] : undefined,
            auditEvents: [...tool.policy.auditEvents],
        },
        updatedAt,
        updatedBy: 'system',
    }));
}
function sortToolCatalog(items) {
    return [...items].sort((left, right) => {
        if (left.source !== right.source) {
            return left.source === 'builtin' ? -1 : 1;
        }
        return left.name.localeCompare(right.name);
    });
}
//# sourceMappingURL=tool-catalog.js.map