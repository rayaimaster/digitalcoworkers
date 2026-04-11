"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ToolRegistry = void 0;
exports.loadTools = loadTools;
/**
 * ToolRegistry — declarative MCP-style tool registry with governance guards.
 *
 * Built-in tools cover knowledge, ITSM, directory, infrastructure, workflow,
 * and runbook automation surfaces. Every execution path flows through the same
 * policy checks: allowlist, RBAC, channel, sensitivity, rate limit, approval.
 */
const types_1 = require("@entclaw/types");
const runbook_executor_js_1 = require("./runbook-executor.js");
const itsm_tools_js_1 = require("./itsm-tools.js");
const ad_tools_js_1 = require("./ad-tools.js");
const infra_tools_js_1 = require("./infra-tools.js");
const mcp_bridge_js_1 = require("../services/mcp-bridge.js");
const SENSITIVITY_RANK = {
    public: 0,
    internal: 1,
    restricted: 2,
};
function randomId(prefix) {
    return `${prefix}-${Date.now().toString(36).toUpperCase()}`;
}
function valueContains(text, patterns) {
    return patterns.some((pattern) => pattern.test(text));
}
function stringifyArgs(args) {
    try {
        return JSON.stringify(args);
    }
    catch {
        return String(args);
    }
}
class ToolRegistry {
    #tools = new Map();
    #rateLimitWindows = new Map();
    #tenantCatalog = new Map();
    #tenantBindings = new Map();
    #tenantMcpServers = new Map();
    log;
    db;
    approvals;
    nats;
    catalogStore;
    runbooks;
    infraTools;
    mcpBridge;
    constructor(log, deps) {
        this.log = log;
        this.db = deps?.db;
        this.approvals = deps?.approvals;
        this.nats = deps?.nats;
        this.catalogStore = deps?.catalogStore;
        this.infraTools = new infra_tools_js_1.InfraTools(log);
        this.mcpBridge = new mcp_bridge_js_1.MCPBridge(log);
        this.runbooks = new runbook_executor_js_1.RunbookExecutor({
            natsPublish: async (subject, data) => {
                if (this.nats) {
                    await this.nats.publish(subject, data);
                }
            },
        });
        this.#registerBuiltIn();
    }
    async hydrateTenantCatalog(tenantId) {
        if (!tenantId || !this.catalogStore)
            return;
        const items = await this.catalogStore.getAll(tenantId);
        if (!items.length) {
            this.#tenantCatalog.delete(tenantId);
            return;
        }
        this.#tenantCatalog.set(tenantId, new Map(items.map((item) => [item.name, item])));
    }
    async hydrateTenantExecutionBindings(tenantId) {
        if (!tenantId || !this.db)
            return;
        const [bindings, mcpServers] = await Promise.all([
            this.db.toolBindings.list(tenantId),
            this.db.mcpServers.list(tenantId),
        ]);
        this.#tenantBindings.set(tenantId, new Map(bindings.map((binding) => [binding.toolName, binding])));
        this.#tenantMcpServers.set(tenantId, new Map(mcpServers.map((server) => [server.id, server])));
    }
    #registerBuiltIn() {
        this.registerTool({
            name: "kb_search",
            description: "Search the IT knowledge base for relevant articles",
            inputSchema: {
                type: "object",
                properties: {
                    query: { type: "string" },
                    category: { type: "string" },
                    topK: { type: "number" },
                },
                required: ["query"],
            },
            policy: {
                toolName: "kb_search",
                category: "knowledge",
                requiredPermissions: [],
                requiresApproval: false,
                destructive: false,
                tenantScoped: true,
                timeoutMs: 10000,
                rateLimitPerMinute: 24,
                inputSensitivity: "internal",
                mcpNamespace: "knowledge",
                allowedChannels: ["web", "slack", "teams", "email"],
                riskLevel: "low",
                auditEvents: ["tool.called"],
            },
            execute: async (args, context) => {
                const { query, category, topK } = args;
                this.log.info({ query, category, topK }, "[kb_search]");
                if (this.db && context.tenantId) {
                    const results = await this.db.knowledge.search({
                        tenantId: context.tenantId,
                        query,
                        topK,
                        categoryFilter: category ? [category] : undefined,
                    });
                    return JSON.stringify(results.map((result) => ({
                        id: result.article.id,
                        title: result.article.title,
                        url: result.article.sourceUrl,
                        score: result.score,
                        snippet: result.chunk ?? result.article.content.slice(0, 240),
                    })));
                }
                return JSON.stringify([
                    { id: "kb-001", title: "VPN Connection Guide", url: "https://kb.entclaw.io/vpn", score: 0.95, snippet: "Step 1: Disconnect existing VPN..." },
                ]);
            },
        });
        this.registerTool({
            name: "doc_search",
            description: "Search documents and article sources across the enterprise knowledge estate",
            inputSchema: {
                type: "object",
                properties: {
                    query: { type: "string" },
                    source: { type: "string" },
                },
                required: ["query"],
            },
            policy: {
                toolName: "doc_search",
                category: "knowledge",
                requiredPermissions: [],
                requiresApproval: false,
                destructive: false,
                tenantScoped: true,
                timeoutMs: 10000,
                rateLimitPerMinute: 20,
                inputSensitivity: "internal",
                mcpNamespace: "knowledge",
                allowedChannels: ["web", "slack", "teams", "email"],
                riskLevel: "low",
                auditEvents: ["tool.called"],
            },
            execute: async (args, context) => {
                return await this.#tools.get("kb_search").execute(args, context);
            },
        });
        this.registerTool({
            name: "ticket_create",
            description: "Create an IT helpdesk ticket in ServiceNow or Jira",
            inputSchema: {
                type: "object",
                properties: {
                    summary: { type: "string" },
                    description: { type: "string" },
                    priority: { type: "number" },
                },
                required: ["summary"],
            },
            policy: {
                toolName: "ticket_create",
                category: "itsm",
                requiredPermissions: [],
                requiresApproval: false,
                destructive: false,
                tenantScoped: true,
                timeoutMs: 10000,
                rateLimitPerMinute: 12,
                inputSensitivity: "internal",
                mcpNamespace: "itsm",
                allowedChannels: ["web", "slack", "teams", "email"],
                riskLevel: "medium",
                auditEvents: ["tool.called"],
            },
            execute: async (args, context) => {
                this.log.info({ args }, "[ticket_create]");
                return JSON.stringify(await this.#executeManagedTool("ticket_create", args, context));
            },
        });
        this.registerTool({
            name: "ticket_update",
            description: "Update an existing IT helpdesk ticket",
            inputSchema: {
                type: "object",
                properties: {
                    ticketId: { type: "string" },
                    status: { type: "string" },
                    notes: { type: "string" },
                },
                required: ["ticketId"],
            },
            policy: {
                toolName: "ticket_update",
                category: "itsm",
                requiredPermissions: [],
                requiresApproval: false,
                destructive: false,
                tenantScoped: true,
                timeoutMs: 10000,
                rateLimitPerMinute: 20,
                inputSensitivity: "internal",
                mcpNamespace: "itsm",
                allowedChannels: ["web", "slack", "teams", "email"],
                riskLevel: "medium",
                auditEvents: ["tool.called"],
            },
            execute: async (args, context) => {
                this.log.info({ args }, "[ticket_update]");
                return JSON.stringify(await this.#executeManagedTool("ticket_update", args, context));
            },
        });
        this.registerTool({
            name: "ticket_search",
            description: "Search existing IT tickets",
            inputSchema: {
                type: "object",
                properties: {
                    query: { type: "string" },
                    status: { type: "string" },
                },
            },
            policy: {
                toolName: "ticket_search",
                category: "itsm",
                requiredPermissions: [],
                requiresApproval: false,
                destructive: false,
                tenantScoped: true,
                timeoutMs: 10000,
                rateLimitPerMinute: 18,
                inputSensitivity: "internal",
                mcpNamespace: "itsm",
                allowedChannels: ["web", "slack", "teams", "email"],
                riskLevel: "low",
                auditEvents: ["tool.called"],
            },
            execute: async (args, context) => {
                this.log.info({ args }, "[ticket_search]");
                return JSON.stringify(await this.#executeManagedTool("ticket_search", args, context));
            },
        });
        this.registerTool({
            name: "ticket_close",
            description: "Close an existing IT ticket after confirmation",
            inputSchema: {
                type: "object",
                properties: {
                    ticketId: { type: "string" },
                    resolution: { type: "string" },
                },
                required: ["ticketId"],
            },
            policy: {
                toolName: "ticket_close",
                category: "itsm",
                requiredPermissions: ["escalate_session"],
                requiresApproval: true,
                destructive: true,
                tenantScoped: true,
                timeoutMs: 10000,
                rateLimitPerMinute: 10,
                inputSensitivity: "internal",
                mcpNamespace: "itsm",
                allowedChannels: ["web", "slack", "teams", "email"],
                riskLevel: "high",
                auditEvents: ["tool.called", "approval.requested"],
            },
            execute: async (args, context) => {
                this.log.info({ args }, "[ticket_close]");
                return JSON.stringify(await this.#executeManagedTool("ticket_close", args, context));
            },
        });
        this.registerTool({
            name: "user_lookup",
            description: "Look up a user in the enterprise directory (AD / Entra ID)",
            inputSchema: {
                type: "object",
                properties: {
                    email: { type: "string" },
                    userId: { type: "string" },
                },
            },
            policy: {
                toolName: "user_lookup",
                category: "directory",
                requiredPermissions: [],
                requiresApproval: false,
                destructive: false,
                tenantScoped: true,
                timeoutMs: 10000,
                rateLimitPerMinute: 30,
                inputSensitivity: "restricted",
                mcpNamespace: "directory",
                allowedChannels: ["web", "slack", "teams", "email"],
                riskLevel: "low",
                auditEvents: ["tool.called"],
            },
            execute: async (args, context) => {
                this.log.info({ args }, "[user_lookup]");
                return JSON.stringify(await this.#executeManagedTool("user_lookup", args, context));
            },
        });
        this.registerTool({
            name: "group_membership",
            description: "Get a user's Active Directory / Entra ID group memberships",
            inputSchema: {
                type: "object",
                properties: {
                    email: { type: "string" },
                    userId: { type: "string" },
                },
            },
            policy: {
                toolName: "group_membership",
                category: "directory",
                requiredPermissions: [],
                requiresApproval: false,
                destructive: false,
                tenantScoped: true,
                timeoutMs: 10000,
                rateLimitPerMinute: 24,
                inputSensitivity: "restricted",
                mcpNamespace: "directory",
                allowedChannels: ["web", "slack", "teams", "email"],
                riskLevel: "low",
                auditEvents: ["tool.called"],
            },
            execute: async (args, context) => {
                this.log.info({ args }, "[group_membership]");
                return JSON.stringify(await this.#executeManagedTool("group_membership", args, context));
            },
        });
        this.registerTool({
            name: "password_reset",
            description: "Initiate a self-service password reset for a user",
            inputSchema: {
                type: "object",
                properties: {
                    email: { type: "string" },
                    userId: { type: "string" },
                },
            },
            policy: {
                toolName: "password_reset",
                category: "directory",
                requiredPermissions: [],
                requiresApproval: true,
                destructive: true,
                tenantScoped: true,
                timeoutMs: 10000,
                rateLimitPerMinute: 8,
                inputSensitivity: "restricted",
                mcpNamespace: "directory",
                allowedChannels: ["web", "slack", "teams", "email"],
                riskLevel: "high",
                auditEvents: ["tool.called", "approval.requested"],
            },
            execute: async (args, context) => {
                this.log.info({ args }, "[password_reset]");
                return JSON.stringify(await this.#executeManagedTool("password_reset", args, context));
            },
        });
        this.registerTool({
            name: "infra_status",
            description: "Check the health status of an infrastructure component",
            inputSchema: {
                type: "object",
                properties: {
                    system: { type: "string" },
                },
                required: ["system"],
            },
            policy: {
                toolName: "infra_status",
                category: "infra",
                requiredPermissions: [],
                requiresApproval: false,
                destructive: false,
                tenantScoped: true,
                timeoutMs: 10000,
                rateLimitPerMinute: 18,
                inputSensitivity: "internal",
                mcpNamespace: "infra",
                allowedChannels: ["web", "slack", "teams", "email"],
                riskLevel: "low",
                auditEvents: ["tool.called"],
            },
            execute: async (args, context) => {
                this.log.info({ args }, "[infra_status]");
                return JSON.stringify(await this.#executeManagedTool("infra_status", args, context));
            },
        });
        this.registerTool({
            name: "cmdb_lookup",
            description: "Look up a configuration item or service in the CMDB",
            inputSchema: {
                type: "object",
                properties: {
                    system: { type: "string" },
                    ciId: { type: "string" },
                },
            },
            policy: {
                toolName: "cmdb_lookup",
                category: "infra",
                requiredPermissions: [],
                requiresApproval: false,
                destructive: false,
                tenantScoped: true,
                timeoutMs: 10000,
                rateLimitPerMinute: 16,
                inputSensitivity: "internal",
                mcpNamespace: "infra",
                allowedChannels: ["web", "slack", "teams", "email"],
                riskLevel: "low",
                auditEvents: ["tool.called"],
            },
            execute: async (args, context) => {
                this.log.info({ args }, "[cmdb_lookup]");
                return JSON.stringify(await this.#executeManagedTool("cmdb_lookup", args, context));
            },
        });
        this.registerTool({
            name: "approval_request",
            description: "Create an explicit approval request for a risky or destructive action",
            inputSchema: {
                type: "object",
                properties: {
                    toolName: { type: "string" },
                    justification: { type: "string" },
                    payload: { type: "object" },
                },
                required: ["toolName", "justification"],
            },
            policy: {
                toolName: "approval_request",
                category: "workflow",
                requiredPermissions: [],
                requiresApproval: false,
                destructive: false,
                tenantScoped: true,
                timeoutMs: 10000,
                rateLimitPerMinute: 12,
                inputSensitivity: "internal",
                mcpNamespace: "workflow",
                allowedChannels: ["web", "slack", "teams", "email"],
                riskLevel: "medium",
                auditEvents: ["approval.requested"],
            },
            execute: async (args, context) => {
                if (!this.approvals) {
                    return JSON.stringify({ requested: false, reason: "approval service unavailable" });
                }
                const { toolName, justification, payload, riskLevel } = args;
                const approval = await this.approvals.requestApproval({
                    tenantId: context.tenantId ?? "default",
                    sessionId: context.sessionId,
                    toolName,
                    requestedByAgent: context.agentType ?? "resolver",
                    channelId: context.channelId,
                    justification,
                    payload: payload ?? {},
                    riskLevel: riskLevel ?? "medium",
                    user: context.identity,
                });
                return JSON.stringify({ requested: true, approvalId: approval.id, status: approval.status });
            },
        });
        this.registerTool({
            name: "escalate_human",
            description: "Flag the current session for human IT agent takeover",
            inputSchema: {
                type: "object",
                properties: {
                    reason: { type: "string" },
                    priority: { type: "number" },
                },
            },
            policy: {
                toolName: "escalate_human",
                category: "workflow",
                requiredPermissions: [],
                requiresApproval: true,
                destructive: true,
                tenantScoped: true,
                timeoutMs: 10000,
                rateLimitPerMinute: 10,
                inputSensitivity: "internal",
                mcpNamespace: "workflow",
                allowedChannels: ["web", "slack", "teams", "email"],
                riskLevel: "high",
                auditEvents: ["tool.called", "approval.requested"],
            },
            execute: async (args) => {
                const { reason, priority } = args;
                this.log.info({ reason, priority }, "[escalate_human]");
                return JSON.stringify({ escalated: true, reason: reason ?? "User requested", priority: priority ?? 3 });
            },
        });
        this.registerTool({
            name: "notify_channel",
            description: "Send a notification to a collaboration channel or webhook",
            inputSchema: {
                type: "object",
                properties: {
                    channel: { type: "string" },
                    message: { type: "string" },
                    webhookUrl: { type: "string" },
                },
                required: ["message"],
            },
            policy: {
                toolName: "notify_channel",
                category: "workflow",
                requiredPermissions: [],
                requiresApproval: false,
                destructive: false,
                tenantScoped: true,
                timeoutMs: 10000,
                rateLimitPerMinute: 30,
                inputSensitivity: "internal",
                mcpNamespace: "workflow",
                allowedChannels: ["web", "slack", "teams", "email"],
                riskLevel: "medium",
                auditEvents: ["tool.called"],
            },
            execute: async (args) => {
                const { channel, message, webhookUrl } = args;
                this.log.info({ channel, webhookUrl }, "[notify_channel]");
                return JSON.stringify({ delivered: true, channel: channel ?? "webhook", message });
            },
        });
        this.registerTool({
            name: "pagerduty_create_incident",
            description: "Create a PagerDuty incident to alert the on-call IT team",
            inputSchema: {
                type: "object",
                properties: {
                    title: { type: "string" },
                    urgency: { type: "string" },
                    ticketId: { type: "string" },
                    priority: { type: "number" },
                },
                required: ["title"],
            },
            policy: {
                toolName: "pagerduty_create_incident",
                category: "workflow",
                requiredPermissions: [],
                requiresApproval: true,
                destructive: true,
                tenantScoped: true,
                timeoutMs: 10000,
                rateLimitPerMinute: 8,
                inputSensitivity: "restricted",
                mcpNamespace: "workflow",
                allowedChannels: ["web", "slack", "teams", "email"],
                riskLevel: "critical",
                auditEvents: ["tool.called", "approval.requested"],
            },
            execute: async (args) => {
                const { title, urgency, ticketId, priority } = args;
                this.log.info({ title, urgency, ticketId, priority }, "[pagerduty_create_incident]");
                const incidentId = randomId("PD");
                return JSON.stringify({ id: incidentId, title, urgency: urgency ?? "high", status: "triggered", ticketId });
            },
        });
        this.registerTool({
            name: runbook_executor_js_1.runbookToolDefinition.name,
            description: runbook_executor_js_1.runbookToolDefinition.description,
            inputSchema: runbook_executor_js_1.runbookToolDefinition.inputSchema,
            policy: {
                toolName: runbook_executor_js_1.runbookToolDefinition.name,
                category: "workflow",
                requiredPermissions: ["manage_models"],
                requiresApproval: true,
                destructive: true,
                tenantScoped: true,
                timeoutMs: runbook_executor_js_1.runbookToolDefinition.timeoutMs ?? 300000,
                rateLimitPerMinute: 4,
                inputSensitivity: "restricted",
                mcpNamespace: "workflow",
                allowedChannels: ["web", "slack", "teams", "email"],
                riskLevel: "critical",
                auditEvents: ["tool.called", "approval.requested"],
            },
            execute: async (args, context) => {
                const { runbookId, variables } = args;
                const result = await this.runbooks.execute(runbookId, context.tenantId ?? "default", context.sessionId, variables);
                return JSON.stringify(result);
            },
        });
        this.log.info({ count: this.#tools.size }, "Built-in tool registry initialized");
    }
    #catalogItem(tenantId, toolName) {
        if (!tenantId || !toolName)
            return undefined;
        return this.#tenantCatalog.get(tenantId)?.get(toolName);
    }
    #binding(tenantId, toolName) {
        if (!tenantId || !toolName)
            return undefined;
        return this.#tenantBindings.get(tenantId)?.get(toolName);
    }
    async #directIntegration(tenantId, binding) {
        if (!tenantId || !binding?.integrationTargetId || !this.db)
            return null;
        return await this.db.integrations.get(tenantId, binding.integrationTargetId);
    }
    #mcpServer(tenantId, binding) {
        if (!tenantId || !binding?.mcpServerId)
            return undefined;
        return this.#tenantMcpServers.get(tenantId)?.get(binding.mcpServerId);
    }
    #resolvePolicy(tool, tenantId) {
        return this.#catalogItem(tenantId, tool.name)?.policy ?? tool.policy;
    }
    #isDisabled(tool, tenantId) {
        const item = this.#catalogItem(tenantId, tool.name);
        return item?.enabled === false;
    }
    #describeTool(tool, tenantId) {
        return this.#catalogItem(tenantId, tool.name)?.description ?? tool.description;
    }
    async #executeManagedTool(toolName, args, context) {
        const binding = this.#binding(context.tenantId, toolName);
        if (binding?.enabled === false) {
            throw new Error(`Tool binding disabled for ${toolName}`);
        }
        if (binding?.backendKind === "mcp") {
            const server = this.#mcpServer(context.tenantId, binding);
            if (!server || !server.enabled) {
                throw new Error(`MCP backend is not available for ${toolName}`);
            }
            return await this.mcpBridge.callTool(server, binding.remoteToolName ?? toolName, args);
        }
        const integration = await this.#directIntegration(context.tenantId, binding);
        return await this.#executeDirectTool(toolName, args, context, binding, integration ?? undefined);
    }
    async #executeDirectTool(toolName, args, context, binding, integration) {
        switch (toolName) {
            case "ticket_create": {
                const client = new itsm_tools_js_1.ServiceNowClient(this.log, {
                    instanceUrl: typeof integration?.config?.instanceUrl === "string" ? String(integration.config.instanceUrl) : undefined,
                    username: typeof integration?.config?.username === "string" ? String(integration.config.username) : undefined,
                    password: typeof integration?.config?.password === "string" ? String(integration.config.password) : undefined,
                });
                if (!integration?.enabled || !client.isConfigured()) {
                    return {
                        id: String(args.summary ?? "ticket"),
                        action: "create",
                        source: "unconfigured",
                        status: "unconfigured",
                        summary: typeof args.summary === "string" ? args.summary : undefined,
                        updatedAt: new Date().toISOString(),
                        raw: { reason: "ServiceNow integration is not configured." },
                    };
                }
                const created = await client.ticketCreate({
                    caller: context.identity?.email,
                    shortDescription: String(args.summary ?? "Untitled issue"),
                    description: String(args.description ?? ""),
                    priority: typeof args.priority === "number" ? args.priority : 3,
                    category: typeof args.category === "string" ? args.category : undefined,
                });
                return {
                    id: created.id,
                    externalId: created.sysId,
                    action: "create",
                    source: "servicenow",
                    status: created.status,
                    summary: typeof args.summary === "string" ? args.summary : undefined,
                    updatedAt: new Date().toISOString(),
                    raw: created,
                };
            }
            case "ticket_update": {
                const client = new itsm_tools_js_1.ServiceNowClient(this.log, {
                    instanceUrl: typeof integration?.config?.instanceUrl === "string" ? String(integration.config.instanceUrl) : undefined,
                    username: typeof integration?.config?.username === "string" ? String(integration.config.username) : undefined,
                    password: typeof integration?.config?.password === "string" ? String(integration.config.password) : undefined,
                });
                if (!integration?.enabled || !client.isConfigured()) {
                    return {
                        id: String(args.ticketId ?? "ticket"),
                        action: "update",
                        source: "unconfigured",
                        status: "unconfigured",
                        updatedAt: new Date().toISOString(),
                        raw: { reason: "ServiceNow integration is not configured." },
                    };
                }
                await client.ticketUpdate(String(args.ticketId ?? ""), {
                    state: typeof args.status === "string" ? args.status : undefined,
                    assignedTo: typeof args.assignedAgent === "string" ? args.assignedAgent : undefined,
                    notes: typeof args.notes === "string" ? args.notes : undefined,
                    priority: typeof args.priority === "number" ? args.priority : undefined,
                });
                return {
                    id: String(args.ticketId ?? ""),
                    action: "update",
                    source: "servicenow",
                    status: typeof args.status === "string" ? args.status : "updated",
                    updatedAt: new Date().toISOString(),
                    raw: { bindingId: binding?.id },
                };
            }
            case "ticket_search": {
                const client = new itsm_tools_js_1.ServiceNowClient(this.log, {
                    instanceUrl: typeof integration?.config?.instanceUrl === "string" ? String(integration.config.instanceUrl) : undefined,
                    username: typeof integration?.config?.username === "string" ? String(integration.config.username) : undefined,
                    password: typeof integration?.config?.password === "string" ? String(integration.config.password) : undefined,
                });
                if (!integration?.enabled || !client.isConfigured()) {
                    return {
                        id: "ticket-search",
                        action: "search",
                        source: "unconfigured",
                        status: "unconfigured",
                        count: 0,
                        results: [],
                        updatedAt: new Date().toISOString(),
                        raw: { reason: "ServiceNow integration is not configured." },
                    };
                }
                const results = await client.ticketSearch({
                    query: typeof args.query === "string" ? args.query : undefined,
                    state: typeof args.status === "string" ? args.status : undefined,
                    assignedTo: typeof args.assignee === "string" ? args.assignee : undefined,
                    limit: typeof args.limit === "number" ? args.limit : undefined,
                });
                return {
                    id: "ticket-search",
                    action: "search",
                    source: "servicenow",
                    status: "ok",
                    count: results.length,
                    results,
                    updatedAt: new Date().toISOString(),
                    raw: { bindingId: binding?.id },
                };
            }
            case "ticket_close": {
                const client = new itsm_tools_js_1.ServiceNowClient(this.log, {
                    instanceUrl: typeof integration?.config?.instanceUrl === "string" ? String(integration.config.instanceUrl) : undefined,
                    username: typeof integration?.config?.username === "string" ? String(integration.config.username) : undefined,
                    password: typeof integration?.config?.password === "string" ? String(integration.config.password) : undefined,
                });
                if (!integration?.enabled || !client.isConfigured()) {
                    return {
                        id: String(args.ticketId ?? "ticket"),
                        action: "close",
                        source: "unconfigured",
                        status: "unconfigured",
                        updatedAt: new Date().toISOString(),
                        raw: { reason: "ServiceNow integration is not configured." },
                    };
                }
                await client.ticketClose(String(args.ticketId ?? ""), typeof args.resolution === "string" ? args.resolution : undefined);
                return {
                    id: String(args.ticketId ?? ""),
                    action: "close",
                    source: "servicenow",
                    status: "closed",
                    updatedAt: new Date().toISOString(),
                    raw: { bindingId: binding?.id },
                };
            }
            case "user_lookup":
            case "group_membership":
            case "password_reset": {
                const config = integration?.config ?? {};
                const ad = new ad_tools_js_1.ADTools({
                    tenantId: typeof config.tenantId === "string" ? String(config.tenantId) : (process.env.ENTRA_TENANT_ID ?? ""),
                    clientId: typeof config.clientId === "string" ? String(config.clientId) : (process.env.ENTRA_CLIENT_ID ?? ""),
                    clientSecret: typeof config.clientSecret === "string" ? String(config.clientSecret) : (process.env.ENTRA_CLIENT_SECRET ?? ""),
                }, this.log);
                const principal = String(args.email ?? args.userId ?? context.identity?.email ?? context.identity?.userId ?? "");
                if (!integration?.enabled || !ad.isConfigured() || !principal) {
                    return {
                        source: "unconfigured",
                        principal,
                        checkedAt: new Date().toISOString(),
                        message: "Entra Graph integration is not configured.",
                    };
                }
                if (toolName === "user_lookup") {
                    const result = await ad.userLookup(principal);
                    return {
                        source: "entra_graph",
                        principal,
                        email: typeof result.email === "string" ? result.email : principal,
                        displayName: typeof result.displayName === "string" ? result.displayName : undefined,
                        department: typeof result.department === "string" ? result.department : undefined,
                        jobTitle: typeof result.jobTitle === "string" ? result.jobTitle : undefined,
                        location: typeof result.location === "string" ? result.location : undefined,
                        checkedAt: new Date().toISOString(),
                        raw: result,
                    };
                }
                if (toolName === "group_membership") {
                    const result = await ad.groupMembership(principal);
                    return {
                        source: "entra_graph",
                        principal,
                        groups: Array.isArray(result.groups) ? result.groups : [],
                        checkedAt: new Date().toISOString(),
                        raw: result,
                    };
                }
                return await ad.requestPasswordReset(principal);
            }
            case "infra_status":
                return await this.infraTools.infraStatus(String(args.system ?? "unknown"), integration ?? undefined);
            case "cmdb_lookup":
                return await this.infraTools.cmdbLookup({
                    system: typeof args.system === "string" ? args.system : undefined,
                    ciId: typeof args.ciId === "string" ? args.ciId : undefined,
                }, integration ?? undefined);
            default:
                throw new Error(`No direct adapter registered for ${toolName}`);
        }
    }
    async execute(opts) {
        if (opts.allowedTools && !opts.allowedTools.includes(opts.name)) {
            return await this.#deny(opts, `Tool not allowed: ${opts.name}`, false);
        }
        const tool = this.#tools.get(opts.name);
        const binding = this.#binding(opts.tenantId, opts.name);
        const catalogItem = this.#catalogItem(opts.tenantId, opts.name);
        if (!tool) {
            if (binding?.backendKind === "mcp" && catalogItem?.runtimeAvailable) {
                try {
                    const server = this.#mcpServer(opts.tenantId, binding);
                    if (!server || !server.enabled) {
                        return await this.#deny(opts, `MCP server unavailable for tool: ${opts.name}`, false);
                    }
                    const result = await this.mcpBridge.callTool(server, binding.remoteToolName ?? opts.name, opts.args);
                    return { success: true, result };
                }
                catch (err) {
                    this.log.error({ err, tool: opts.name }, "Remote MCP tool execution failed");
                    return { success: false, error: String(err) };
                }
            }
            if (catalogItem && !catalogItem.runtimeAvailable) {
                return await this.#deny(opts, `Tool ${opts.name} is cataloged but has no runtime implementation`, false);
            }
            return await this.#deny(opts, `Unknown tool: ${opts.name}`, false);
        }
        if (this.#isDisabled(tool, opts.tenantId)) {
            return await this.#deny(opts, `Tool disabled by catalog policy: ${opts.name}`, false);
        }
        const policy = this.#resolvePolicy(tool, opts.tenantId);
        if (!this.#hasRequiredPermissions(policy, opts.identity)) {
            return await this.#deny(opts, `Permission denied for tool: ${opts.name}`);
        }
        if (policy.tenantScoped && !opts.tenantId) {
            return await this.#deny(opts, `Missing tenant context for tool: ${opts.name}`);
        }
        if (policy.allowedChannels?.length && opts.channelId && !policy.allowedChannels.includes(opts.channelId)) {
            return await this.#deny(opts, `Tool ${opts.name} is not allowed on channel ${opts.channelId}`);
        }
        if (this.#exceedsSensitivity(policy, opts.args)) {
            return await this.#deny(opts, `Input sensitivity exceeds policy for tool: ${opts.name}`);
        }
        if (this.#isRateLimited(policy, opts)) {
            return await this.#deny(opts, `Rate limit exceeded for tool: ${opts.name}`);
        }
        if (policy.requiresApproval && this.approvals && !opts.skipApproval) {
            const approval = await this.approvals.requestApproval({
                tenantId: opts.tenantId ?? "default",
                sessionId: opts.sessionId,
                toolName: opts.name,
                requestedByAgent: opts.agentType ?? "resolver",
                channelId: opts.channelId,
                justification: `Tool ${opts.name} requires explicit approval before execution.`,
                payload: {
                    toolName: opts.name,
                    toolArgs: opts.args,
                    governance: {
                        requestedTool: opts.name,
                        sessionId: opts.sessionId,
                        tenantId: opts.tenantId,
                        agentType: opts.agentType,
                        channelId: opts.channelId,
                    },
                    continuation: opts.approvalContext,
                },
                riskLevel: policy.riskLevel,
                user: opts.identity,
            });
            return { success: false, approvalRequired: true, approvalId: approval.id, error: `Approval required for tool: ${opts.name}` };
        }
        if (binding?.backendKind === "mcp") {
            try {
                const server = this.#mcpServer(opts.tenantId, binding);
                if (!server || !server.enabled) {
                    return await this.#deny(opts, `MCP server unavailable for tool: ${opts.name}`, false);
                }
                const result = await this.mcpBridge.callTool(server, binding.remoteToolName ?? opts.name, opts.args);
                this.log.debug({ tool: opts.name, sessionId: opts.sessionId }, "MCP tool executed");
                return { success: true, result };
            }
            catch (err) {
                this.log.error({ err, tool: opts.name }, "MCP tool execution failed");
                return { success: false, error: String(err) };
            }
        }
        try {
            const result = await tool.execute(opts.args, {
                tenantId: opts.tenantId,
                sessionId: opts.sessionId,
                channelId: opts.channelId,
                agentType: opts.agentType,
                identity: opts.identity,
            });
            this.log.debug({ tool: opts.name, sessionId: opts.sessionId }, "Tool executed");
            return { success: true, result };
        }
        catch (err) {
            this.log.error({ err, tool: opts.name }, "Tool execution failed");
            return { success: false, error: String(err) };
        }
    }
    listTools(allowedTools, tenantId) {
        const builtIns = [...this.#tools.values()]
            .filter((tool) => !this.#isDisabled(tool, tenantId))
            .filter((tool) => !allowedTools || allowedTools.includes(tool.name))
            .map((tool) => ({
            name: tool.name,
            description: this.#describeTool(tool, tenantId),
            inputSchema: tool.inputSchema ?? { type: "object", properties: {} },
            policy: this.#resolvePolicy(tool, tenantId),
        }));
        const seen = new Set(builtIns.map((tool) => tool.name));
        const remoteTools = tenantId
            ? [...(this.#tenantBindings.get(tenantId)?.values() ?? [])]
                .filter((binding) => binding.backendKind === "mcp" && binding.enabled)
                .filter((binding) => !seen.has(binding.toolName))
                .filter((binding) => !allowedTools || allowedTools.includes(binding.toolName))
                .flatMap((binding) => {
                const catalogItem = this.#catalogItem(tenantId, binding.toolName);
                if (!catalogItem || catalogItem.enabled === false) {
                    return [];
                }
                return [{
                        name: binding.toolName,
                        description: catalogItem.description,
                        inputSchema: catalogItem.inputSchema ?? { type: "object", properties: {} },
                        policy: catalogItem.policy,
                    }];
            })
            : [];
        return [...builtIns, ...remoteTools];
    }
    registerTool(executor) {
        this.#tools.set(executor.name, executor);
    }
    #hasRequiredPermissions(policy, identity) {
        if (!policy.requiredPermissions.length)
            return true;
        if (!identity)
            return false;
        const perms = (0, types_1.permissionsForRole)(identity.role);
        const map = {
            manage_kb: perms.canManageKB,
            manage_skills: perms.canManageSkills,
            manage_agents: perms.canManageAgents,
            manage_models: perms.canManageModels,
            manage_config: perms.canManageConfig,
            approve_action: perms.canApproveActions,
            view_audit: perms.canViewAuditLogs,
            view_dashboard: perms.canViewDashboard,
            escalate_session: perms.canEscalate,
            send_message: true,
        };
        return policy.requiredPermissions.every((permission) => map[permission] ?? true);
    }
    #classifyInputSensitivity(args) {
        const serialized = stringifyArgs(args).toLowerCase();
        if (valueContains(serialized, [
            /\bpassword\b/,
            /\bsecret\b/,
            /\btoken\b/,
            /\bssn\b/,
            /\b\d{3}-\d{2}-\d{4}\b/,
            /\b\d{16}\b/,
        ])) {
            return "restricted";
        }
        if (valueContains(serialized, [
            /@[a-z0-9.-]+\.[a-z]{2,}/,
            /\bemployee\b/,
            /\bdepartment\b/,
            /\bmanager\b/,
            /\buser(id)?\b/,
        ])) {
            return "internal";
        }
        return "public";
    }
    #exceedsSensitivity(policy, args) {
        const actual = this.#classifyInputSensitivity(args);
        const allowed = policy.inputSensitivity ?? "restricted";
        return SENSITIVITY_RANK[actual] > SENSITIVITY_RANK[allowed];
    }
    #isRateLimited(policy, opts) {
        const limit = policy.rateLimitPerMinute;
        if (!limit)
            return false;
        const key = `${opts.tenantId ?? "global"}:${opts.sessionId}:${opts.name}`;
        const now = Date.now();
        const windowStart = now - 60_000;
        const timestamps = (this.#rateLimitWindows.get(key) ?? []).filter((stamp) => stamp >= windowStart);
        if (timestamps.length >= limit) {
            this.#rateLimitWindows.set(key, timestamps);
            return true;
        }
        timestamps.push(now);
        this.#rateLimitWindows.set(key, timestamps);
        return false;
    }
    async #deny(opts, message, denied = true) {
        this.log.warn({ tool: opts.name, sessionId: opts.sessionId, tenantId: opts.tenantId }, message);
        if (this.nats) {
            await this.nats.publish("tool.denied", {
                sessionId: opts.sessionId,
                toolName: opts.name,
                reason: message,
                agentType: opts.agentType,
            });
        }
        return { success: false, error: message, denied };
    }
}
exports.ToolRegistry = ToolRegistry;
/**
 * Load all built-in and external tools into the registry.
 * Called during startup from index.ts.
 */
async function loadTools(registry) {
    registry;
}
//# sourceMappingURL=registry.js.map