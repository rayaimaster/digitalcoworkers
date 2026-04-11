/**
 * Agent Orchestrator — declarative multi-agent runtime for triage, resolver, and escalation.
 */
import type pino from "pino";
import type { DatabaseService } from "@entclaw/db";
import type { AgentType, InboundEnvelope, Priority } from "@entclaw/types";
import type { NATSBus } from "../services/nats-bus.js";
import type { ModelRouter } from "../providers/model-router.js";
import type { ToolRegistry } from "../tools/registry.js";
import type { AgentConfigStore } from "../services/agent-config-store.js";
import type { ModelRoutingService } from "../services/model-routing.js";
import { ReActLoop } from "../loop/react-loop.js";
import {
  buildDeclarativeAgentDefinition,
  evaluateEscalationRules,
  parseTriageDecision,
  type ApprovalResumePayload,
  type AgentRunOutcome,
  type DeclarativeAgentDefinition,
  type TriageDecision,
} from "./definitions.js";

export class AgentOrchestrator {
  private readonly loop: ReActLoop;
  private readonly configStore: AgentConfigStore;
  private readonly modelRouting: ModelRoutingService;
  private readonly nats: NATSBus;
  private readonly log: pino.Logger;
  private readonly db?: DatabaseService;
  private readonly tools: ToolRegistry;

  constructor(deps: {
    nats: NATSBus;
    modelRouter: ModelRouter;
    tools: ToolRegistry;
    log: pino.Logger;
    configStore: AgentConfigStore;
    modelRouting: ModelRoutingService;
    db?: DatabaseService;
  }) {
    this.loop = new ReActLoop(deps);
    this.tools = deps.tools;
    this.configStore = deps.configStore;
    this.modelRouting = deps.modelRouting;
    this.nats = deps.nats;
    this.log = deps.log;
    this.db = deps.db;
  }

  async run(opts: { sessionId: string; envelope: InboundEnvelope }): Promise<void> {
    const { sessionId, envelope } = opts;
    const tenantId = envelope.tenantId;
    const userId = envelope.identity?.email ?? envelope.identity?.userId ?? envelope.userId;
    const text = envelope.content.text ?? "";
    await this.tools.hydrateTenantCatalog?.(tenantId);
    await this.tools.hydrateTenantExecutionBindings?.(tenantId);
    const definitions = await this.#loadDefinitions(tenantId);

    const triageOutcome = definitions.triage.config.enabled
      ? await this.#runAgent(definitions.triage, sessionId, envelope, {
          tenantId,
          userId,
          channelId: envelope.channelId,
          stage: "triage",
          transcript: text,
        })
      : {
          agentType: "triage",
          status: "completed",
          message: "",
          triageDecision: parseTriageDecision("", text),
        } satisfies AgentRunOutcome;

    const triageDecision = triageOutcome.triageDecision ?? parseTriageDecision(triageOutcome.message, text);
    const initialEscalationRule = this.#selectInitialEscalation(definitions, triageDecision);

    if (initialEscalationRule || !definitions.resolver.config.enabled) {
      await this.#runEscalation({
        definition: definitions.escalation,
        sessionId,
        envelope,
        triageDecision,
        routeReason: initialEscalationRule?.condition
          ?? (!definitions.resolver.config.enabled ? "resolver_disabled" : triageOutcome.routeReason ?? "triage_escalation"),
      });
      return;
    }

    const resolverOutcome = await this.#runAgent(definitions.resolver, sessionId, envelope, {
      tenantId,
      userId,
      channelId: envelope.channelId,
      stage: "resolver",
      triage: triageDecision,
      transcript: text,
    });

    if (resolverOutcome.status === "approval_required") {
      return;
    }

    if (resolverOutcome.status === "escalated" || resolverOutcome.status === "failed" || resolverOutcome.status === "denied") {
      await this.#runEscalation({
        definition: definitions.escalation,
        sessionId,
        envelope,
        triageDecision,
        routeReason: resolverOutcome.routeReason ?? resolverOutcome.status,
      });
      return;
    }

    const resolverEscalationRule = evaluateEscalationRules(definitions.resolver.escalationRules, {
      priority: triageDecision.priority,
      category: triageDecision.category,
      confidence: triageDecision.confidence,
      routeReason: resolverOutcome.routeReason,
      status: resolverOutcome.status,
      channelId: envelope.channelId,
      tenantId,
      userId,
    });

    if (resolverEscalationRule) {
      await this.#runEscalation({
        definition: definitions.escalation,
        sessionId,
        envelope,
        triageDecision,
        routeReason: resolverEscalationRule.condition,
      });
    }
  }

  async resumeApprovedTool(opts: { sessionId: string; payload?: Record<string, unknown> }): Promise<void> {
    const resumePayload = this.#parseApprovalPayload(opts.payload);
    if (!resumePayload) {
      this.log.warn({ sessionId: opts.sessionId, payload: opts.payload }, "Approved tool event missing continuation payload");
      return;
    }

    await this.tools.hydrateTenantCatalog?.(resumePayload.continuation.envelope.tenantId);
    await this.tools.hydrateTenantExecutionBindings?.(resumePayload.continuation.envelope.tenantId);

    await this.loop.resumeAfterApproval({
      sessionId: resumePayload.continuation.sessionId ?? opts.sessionId,
      envelope: resumePayload.continuation.envelope,
      agentTask: resumePayload.continuation.agentTask,
      agentConfig: resumePayload.continuation.agentConfig,
      context: resumePayload.continuation.context,
      responseMode: resumePayload.continuation.responseMode,
      emitEvents: resumePayload.continuation.emitEvents,
      history: resumePayload.continuation.history,
      loopState: resumePayload.continuation.loopState,
      approvedTool: {
        name: resumePayload.toolName,
        args: resumePayload.toolArgs,
      },
    });
  }

  async #loadDefinitions(tenantId: string): Promise<Record<AgentType, DeclarativeAgentDefinition>> {
    const configs = await this.configStore.getAll(tenantId);
    const skillAwareConfigs = {
      triage: await this.#applySkillBindings(tenantId, configs.triage),
      resolver: await this.#applySkillBindings(tenantId, configs.resolver),
      escalation: await this.#applySkillBindings(tenantId, configs.escalation),
    };
    const triageRoute = await this.modelRouting.resolve(tenantId, "triage");
    const resolverRoute = await this.modelRouting.resolve(tenantId, "resolver");
    const escalationRoute = await this.modelRouting.resolve(tenantId, "escalation");

    return {
      triage: buildDeclarativeAgentDefinition("triage", skillAwareConfigs.triage, triageRoute),
      resolver: buildDeclarativeAgentDefinition("resolver", skillAwareConfigs.resolver, resolverRoute),
      escalation: buildDeclarativeAgentDefinition("escalation", skillAwareConfigs.escalation, escalationRoute),
    };
  }

  async #applySkillBindings(tenantId: string, config: DeclarativeAgentDefinition["config"]) {
    const skillIds = config.skills?.filter(Boolean) ?? [];
    if (!skillIds.length || !this.db) {
      return config;
    }

    const selected = await this.db.skills.listByIds(tenantId, skillIds);
    if (!selected.length) {
      return config;
    }

    const ordered = skillIds
      .map((skillId) => selected.find((skill) => skill.id === skillId))
      .filter((skill): skill is (typeof selected)[number] => Boolean(skill))
      .filter((skill) => skill.enabled);

    if (!ordered.length) {
      return config;
    }

    const systemPrompt = [
      config.systemPrompt,
      ...ordered.map((skill) => [
        `Skill: ${skill.name}`,
        skill.description ? `Purpose: ${skill.description}` : '',
        skill.systemPrompt ?? '',
        skill.additionalInstructions ?? '',
      ].filter(Boolean).join('\n')),
    ].filter(Boolean).join('\n\n');

    const allowedTools = [...new Set([
      ...config.allowedTools,
      ...ordered.flatMap((skill) => skill.allowedTools),
    ])];

    return {
      ...config,
      systemPrompt,
      allowedTools,
      skills: ordered.map((skill) => skill.id),
    };
  }

  async #runAgent(
    definition: DeclarativeAgentDefinition,
    sessionId: string,
    envelope: InboundEnvelope,
    context: Record<string, unknown>,
  ): Promise<AgentRunOutcome> {
    this.log.debug({ sessionId, agentType: definition.agentType }, "Running declarative agent definition");
    return await this.loop.run({
      sessionId,
      envelope: {
        content: envelope.content,
        tenantId: envelope.tenantId,
        channelId: envelope.channelId,
        identity: envelope.identity,
      },
      agentTask: definition.task,
      agentConfig: definition.config,
      context,
      responseMode: definition.responseMode,
      emitEvents: definition.emitEvents,
    });
  }

  #selectInitialEscalation(
    definitions: Record<AgentType, DeclarativeAgentDefinition>,
    triageDecision: TriageDecision,
  ) {
    return evaluateEscalationRules(definitions.triage.escalationRules, {
      priority: triageDecision.priority,
      category: triageDecision.category,
      confidence: triageDecision.confidence,
      routing: triageDecision.routing,
      escalationReason: triageDecision.escalationReason,
    }) ?? (
      triageDecision.routing === "escalate"
        || triageDecision.priority === 1
        || triageDecision.confidence < definitions.triage.config.confidenceThreshold
        ? {
            id: "triage-auto-route",
            condition: triageDecision.escalationReason ?? "triage_requested_escalation",
            targetTeam: "IT Support",
            priority: triageDecision.priority as Priority,
            notificationChannel: "slack",
            autoCreateTicket: true,
          }
        : null
    );
  }

  async #runEscalation(opts: {
    definition: DeclarativeAgentDefinition;
    sessionId: string;
    envelope: InboundEnvelope;
    triageDecision: TriageDecision;
    routeReason: string;
  }): Promise<void> {
    const { definition, sessionId, envelope, triageDecision, routeReason } = opts;
    if (!definition.config.enabled) {
      await this.nats.publish("agent.done", {
        sessionId,
        type: "escalated",
        message: "This issue requires human assistance, but the escalation agent is currently paused. Please contact your IT support team directly.",
        routeReason,
      });
      return;
    }

    await this.#runAgent(definition, sessionId, envelope, {
      tenantId: envelope.tenantId,
      userId: envelope.identity?.email ?? envelope.identity?.userId ?? envelope.userId,
      channelId: envelope.channelId,
      stage: "escalation",
      triage: triageDecision,
      routeReason,
      transcript: envelope.content.text ?? "",
    });
  }

  #parseApprovalPayload(payload?: Record<string, unknown>): ApprovalResumePayload | null {
    if (!payload || typeof payload !== "object") {
      return null;
    }

    const toolName = typeof payload.toolName === "string" ? payload.toolName : null;
    const toolArgs = payload.toolArgs;
    const continuation = payload.continuation;

    if (!toolName || typeof toolArgs !== "object" || toolArgs == null || typeof continuation !== "object" || continuation == null) {
      return null;
    }

    const candidate = continuation as Record<string, unknown>;
    if (
      typeof candidate.sessionId !== "string"
      || typeof candidate.agentTask !== "string"
      || typeof candidate.agentConfig !== "object"
      || candidate.agentConfig == null
      || !Array.isArray(candidate.history)
      || typeof candidate.loopState !== "object"
      || candidate.loopState == null
    ) {
      return null;
    }

    return {
      toolName,
      toolArgs: toolArgs as Record<string, unknown>,
      governance: typeof payload.governance === "object" && payload.governance != null
        ? payload.governance as Record<string, unknown>
        : undefined,
      continuation: {
        sessionId: candidate.sessionId,
        envelope: typeof candidate.envelope === "object" && candidate.envelope != null
          ? candidate.envelope as ApprovalResumePayload["continuation"]["envelope"]
          : {},
        agentTask: candidate.agentTask as ApprovalResumePayload["continuation"]["agentTask"],
        agentConfig: candidate.agentConfig as ApprovalResumePayload["continuation"]["agentConfig"],
        context: typeof candidate.context === "object" && candidate.context != null
          ? candidate.context as Record<string, unknown>
          : undefined,
        responseMode: candidate.responseMode === "structured_json" ? "structured_json" : "text",
        emitEvents: candidate.emitEvents !== false,
        history: candidate.history as ApprovalResumePayload["continuation"]["history"],
        loopState: candidate.loopState as ApprovalResumePayload["continuation"]["loopState"],
      },
    };
  }
}
