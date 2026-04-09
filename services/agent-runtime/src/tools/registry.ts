/**
 * ToolRegistry — declarative MCP-style tool registry with governance guards.
 *
 * Built-in tools cover knowledge, ITSM, directory, infrastructure, workflow,
 * and runbook automation surfaces. Every execution path flows through the same
 * policy checks: allowlist, RBAC, channel, sensitivity, rate limit, approval.
 */
import { permissionsForRole } from "@entclaw/types";
import type {
  AgentType,
  ChannelId,
  ManagedToolCatalogItem,
  ToolExecutionPolicy,
  UserIdentity,
} from "@entclaw/types";
import type { DatabaseService } from "@entclaw/db";
import type pino from "pino";
import type { NATSBus } from "../services/nats-bus.js";
import type { ApprovalService } from "../services/approval-service.js";
import type { ApprovalContinuationState } from "../agents/definitions.js";
import type { ToolCatalogStore } from "../services/tool-catalog-store.js";
import { RunbookExecutor, runbookToolDefinition } from "./runbook-executor.js";

interface ToolExecutor {
  name: string;
  description: string;
  inputSchema?: Record<string, unknown>;
  policy: ToolExecutionPolicy;
  execute(args: Record<string, unknown>, context: ToolExecutionContext): Promise<unknown>;
}

interface ToolExecutionContext {
  tenantId?: string;
  sessionId: string;
  channelId?: ChannelId;
  agentType?: AgentType;
  identity?: UserIdentity;
}

type ExecutionResult =
  | { success: true; result: unknown }
  | { success: false; error: string; denied?: boolean; approvalRequired?: boolean; approvalId?: string };

const SENSITIVITY_RANK: Record<NonNullable<ToolExecutionPolicy["inputSensitivity"]>, number> = {
  public: 0,
  internal: 1,
  restricted: 2,
};

function randomId(prefix: string) {
  return `${prefix}-${Date.now().toString(36).toUpperCase()}`
}

function valueContains(text: string, patterns: RegExp[]) {
  return patterns.some((pattern) => pattern.test(text));
}

function stringifyArgs(args: Record<string, unknown>) {
  try {
    return JSON.stringify(args);
  } catch {
    return String(args);
  }
}

export class ToolRegistry {
  readonly #tools = new Map<string, ToolExecutor>();
  readonly #rateLimitWindows = new Map<string, number[]>();
  readonly #tenantCatalog = new Map<string, Map<string, ManagedToolCatalogItem>>();
  readonly log: pino.Logger;
  readonly db?: DatabaseService;
  readonly approvals?: ApprovalService;
  readonly nats?: NATSBus;
  readonly catalogStore?: ToolCatalogStore;
  readonly runbooks: RunbookExecutor;

  constructor(log: pino.Logger, deps?: {
    db?: DatabaseService;
    approvals?: ApprovalService;
    nats?: NATSBus;
    catalogStore?: ToolCatalogStore;
  }) {
    this.log = log;
    this.db = deps?.db;
    this.approvals = deps?.approvals;
    this.nats = deps?.nats;
    this.catalogStore = deps?.catalogStore;
    this.runbooks = new RunbookExecutor({
      natsPublish: async (subject, data) => {
        if (this.nats) {
          await this.nats.publish(subject, data);
        }
      },
    });
    this.#registerBuiltIn();
  }

  async hydrateTenantCatalog(tenantId?: string) {
    if (!tenantId || !this.catalogStore) return;
    const items = await this.catalogStore.getAll(tenantId);
    if (!items.length) {
      this.#tenantCatalog.delete(tenantId);
      return;
    }
    this.#tenantCatalog.set(
      tenantId,
      new Map(items.map((item) => [item.name, item] as const))
    );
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
        const { query, category, topK } = args as { query: string; category?: string; topK?: number };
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
        return await this.#tools.get("kb_search")!.execute(args, context);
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
      execute: async (args) => {
        const { summary, description, priority, category, requesterEmail, requesterName } = args as Record<string, unknown>;
        this.log.info({ summary, priority, category }, "[ticket_create]");
        const ticketId = randomId("INC");
        return JSON.stringify({
          id: ticketId,
          summary,
          description,
          status: "open",
          priority: priority ?? 3,
          requesterEmail,
          requesterName,
        });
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
      execute: async (args) => {
        const { ticketId, status, assignedAgent, notes } = args as Record<string, unknown>;
        this.log.info({ ticketId, status }, "[ticket_update]");
        return JSON.stringify({ id: ticketId, status: status ?? "in_progress", assignedAgent, notes });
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
      execute: async (args) => {
        const { query, status, assignee } = args as Record<string, unknown>;
        this.log.info({ query, status, assignee }, "[ticket_search]");
        return JSON.stringify({ tickets: [], total: 0 });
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
      execute: async (args) => {
        const { ticketId, resolution } = args as { ticketId: string; resolution?: string };
        this.log.info({ ticketId }, "[ticket_close]");
        return JSON.stringify({ id: ticketId, status: "closed", resolution: resolution ?? "Closed by AI workflow" });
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
      execute: async (args) => {
        const { email, userId } = args as { email?: string; userId?: string };
        this.log.info({ email, userId }, "[user_lookup]");
        return JSON.stringify({ email: email ?? userId, department: "Engineering", displayName: "User", manager: "j.smith@corp.io", location: "NYC" });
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
      execute: async (args) => {
        const { userId, email } = args as { userId?: string; email?: string };
        this.log.info({ userId, email }, "[group_membership]");
        return JSON.stringify({ groups: ["IT-Support", "Engineering"], total: 2 });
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
      execute: async (args) => {
        const { email, userId } = args as { email?: string; userId?: string };
        this.log.info({ email, userId }, "[password_reset]");
        return JSON.stringify({ initiated: true, email, message: "Password reset email sent" });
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
      execute: async (args) => {
        const { system } = args as { system: string };
        this.log.info({ system }, "[infra_status]");
        return JSON.stringify({ system, status: "operational", since: new Date().toISOString(), incidents: [] });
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
      execute: async (args) => {
        const { system, ciId } = args as { system?: string; ciId?: string };
        this.log.info({ system, ciId }, "[cmdb_lookup]");
        return JSON.stringify({
          id: ciId ?? randomId("CI"),
          system: system ?? "unknown",
          ownerTeam: "Network Operations",
          environment: "production",
          criticality: "high",
        });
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
        const { toolName, justification, payload, riskLevel } = args as {
          toolName: string;
          justification: string;
          payload?: Record<string, unknown>;
          riskLevel?: ToolExecutionPolicy["riskLevel"];
        };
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
        const { reason, priority } = args as { reason?: string; priority?: number };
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
        const { channel, message, webhookUrl } = args as { channel?: string; message: string; webhookUrl?: string };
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
        const { title, urgency, ticketId, priority } = args as { title: string; urgency?: string; ticketId?: string; priority?: number };
        this.log.info({ title, urgency, ticketId, priority }, "[pagerduty_create_incident]");
        const incidentId = randomId("PD");
        return JSON.stringify({ id: incidentId, title, urgency: urgency ?? "high", status: "triggered", ticketId });
      },
    });

    this.registerTool({
      name: runbookToolDefinition.name,
      description: runbookToolDefinition.description,
      inputSchema: runbookToolDefinition.inputSchema,
      policy: {
        toolName: runbookToolDefinition.name,
        category: "workflow",
        requiredPermissions: ["manage_models"],
        requiresApproval: true,
        destructive: true,
        tenantScoped: true,
        timeoutMs: runbookToolDefinition.timeoutMs ?? 300000,
        rateLimitPerMinute: 4,
        inputSensitivity: "restricted",
        mcpNamespace: "workflow",
        allowedChannels: ["web", "slack", "teams", "email"],
        riskLevel: "critical",
        auditEvents: ["tool.called", "approval.requested"],
      },
      execute: async (args, context) => {
        const { runbookId, variables } = args as { runbookId: string; variables?: Record<string, string> };
        const result = await this.runbooks.execute(runbookId, context.tenantId ?? "default", context.sessionId, variables);
        return JSON.stringify(result);
      },
    });

    this.log.info({ count: this.#tools.size }, "Built-in tool registry initialized");
  }

  #catalogItem(tenantId?: string, toolName?: string) {
    if (!tenantId || !toolName) return undefined;
    return this.#tenantCatalog.get(tenantId)?.get(toolName);
  }

  #resolvePolicy(tool: ToolExecutor, tenantId?: string) {
    return this.#catalogItem(tenantId, tool.name)?.policy ?? tool.policy;
  }

  #isDisabled(tool: ToolExecutor, tenantId?: string) {
    const item = this.#catalogItem(tenantId, tool.name);
    return item?.enabled === false;
  }

  #describeTool(tool: ToolExecutor, tenantId?: string) {
    return this.#catalogItem(tenantId, tool.name)?.description ?? tool.description;
  }

  async execute(opts: {
    name: string;
    args: Record<string, unknown>;
    sessionId: string;
    allowedTools?: string[];
    tenantId?: string;
    channelId?: ChannelId;
    agentType?: AgentType;
    identity?: UserIdentity;
    approvalContext?: ApprovalContinuationState;
    skipApproval?: boolean;
  }): Promise<ExecutionResult> {
    if (opts.allowedTools && !opts.allowedTools.includes(opts.name)) {
      return await this.#deny(opts, `Tool not allowed: ${opts.name}`, false);
    }

    const tool = this.#tools.get(opts.name);
    if (!tool) {
      const catalogItem = this.#catalogItem(opts.tenantId, opts.name);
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
    } catch (err) {
      this.log.error({ err, tool: opts.name }, "Tool execution failed");
      return { success: false, error: String(err) };
    }
  }

  listTools(allowedTools?: string[], tenantId?: string) {
    return [...this.#tools.values()]
      .filter((tool) => !this.#isDisabled(tool, tenantId))
      .filter((tool) => !allowedTools || allowedTools.includes(tool.name))
      .map((tool) => ({
        name: tool.name,
        description: this.#describeTool(tool, tenantId),
        inputSchema: tool.inputSchema ?? { type: "object", properties: {} },
        policy: this.#resolvePolicy(tool, tenantId),
      }));
  }

  registerTool(executor: ToolExecutor) {
    this.#tools.set(executor.name, executor);
  }

  #hasRequiredPermissions(policy: ToolExecutionPolicy, identity?: UserIdentity) {
    if (!policy.requiredPermissions.length) return true;
    if (!identity) return false;

    const perms = permissionsForRole(identity.role);
    const map: Record<string, boolean> = {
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

  #classifyInputSensitivity(args: Record<string, unknown>): NonNullable<ToolExecutionPolicy["inputSensitivity"]> {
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

  #exceedsSensitivity(policy: ToolExecutionPolicy, args: Record<string, unknown>) {
    const actual = this.#classifyInputSensitivity(args);
    const allowed = policy.inputSensitivity ?? "restricted";
    return SENSITIVITY_RANK[actual] > SENSITIVITY_RANK[allowed];
  }

  #isRateLimited(
    policy: ToolExecutionPolicy,
    opts: { name: string; sessionId: string; tenantId?: string },
  ) {
    const limit = policy.rateLimitPerMinute;
    if (!limit) return false;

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

  async #deny(
    opts: { name: string; sessionId: string; tenantId?: string; agentType?: AgentType },
    message: string,
    denied = true,
  ): Promise<ExecutionResult> {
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

/**
 * Load all built-in and external tools into the registry.
 * Called during startup from index.ts.
 */
export async function loadTools(registry: ToolRegistry): Promise<void> {
  registry;
}
