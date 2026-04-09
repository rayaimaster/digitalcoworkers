/**
 * ReAct Loop — Reason + Act + Observe
 *
 * Iterative tool-calling loop with loop detection and hard circuit breaker.
 * Supports resuming from an approval-gated tool call without restarting the
 * entire agent turn from scratch.
 */
import type { NATSBus } from "../services/nats-bus.js";
import type { ModelRouter } from "../providers/model-router.js";
import type { ToolRegistry } from "../tools/registry.js";
import type pino from "pino";
import type { AgentType, ChannelId, ManagedAgentConfig, UserIdentity } from "@entclaw/types";
import type {
  AgentRunOutcome,
  AgentTask,
  ApprovalContinuationState,
  ConversationHistoryItem,
  ReActLoopStateSnapshot,
} from "../agents/definitions.js";
import { parseTriageDecision } from "../agents/definitions.js";

interface LoopConfig {
  genericRepeatThreshold: number;
  pingPongCycles: number;
  noProgressThreshold: number;
  globalCircuitBreaker: number;
  maxIterations: number;
}

interface LoopEnvelope {
  content?: { text?: string };
  tenantId?: string;
  channelId?: ChannelId;
  identity?: UserIdentity;
}

const DEFAULT_CONFIG: LoopConfig = {
  genericRepeatThreshold: 3,
  pingPongCycles: 2,
  noProgressThreshold: 3,
  globalCircuitBreaker: 15,
  maxIterations: 15,
};

function normalizeAgentType(agentTask: AgentTask, agentConfig?: ManagedAgentConfig): AgentType {
  if (agentConfig?.agentType) {
    return agentConfig.agentType;
  }

  switch (agentTask) {
    case "triage":
      return "triage";
    case "escalate":
      return "escalation";
    default:
      return "resolver";
  }
}

function cloneHistory(history: ConversationHistoryItem[]) {
  return history.map((entry) => ({ ...entry }));
}

function cloneLoopState(state: ReActLoopStateSnapshot): ReActLoopStateSnapshot {
  return { ...state };
}

export class ReActLoop {
  private nats: NATSBus;
  private modelRouter: ModelRouter;
  private tools: ToolRegistry;
  private log: pino.Logger;
  private cfg: LoopConfig;

  constructor(deps: { nats: NATSBus; modelRouter: ModelRouter; tools: ToolRegistry; log: pino.Logger }, cfg: Partial<LoopConfig> = {}) {
    this.nats = deps.nats;
    this.modelRouter = deps.modelRouter;
    this.tools = deps.tools;
    this.log = deps.log;
    this.cfg = { ...DEFAULT_CONFIG, ...cfg };
  }

  async run(opts: {
    sessionId: string;
    envelope: LoopEnvelope;
    agentTask?: AgentTask;
    agentConfig?: ManagedAgentConfig;
    context?: Record<string, unknown>;
    responseMode?: "text" | "structured_json";
    emitEvents?: boolean;
  }): Promise<AgentRunOutcome> {
    const { sessionId, envelope, agentTask = "resolve", agentConfig, context } = opts;
    const userText = String((envelope.content as Record<string, string> | undefined)?.text ?? "");
    const history: ConversationHistoryItem[] = [
      ...(agentConfig?.systemPrompt ? [{ role: "system", content: agentConfig.systemPrompt }] : []),
      {
        role: "user",
        content: context
          ? `${userText}\n\nStructured context:\n${JSON.stringify(context, null, 2)}`
          : userText,
      },
    ];

    return await this.#executeLoop({
      sessionId,
      envelope,
      agentTask,
      agentConfig,
      context,
      responseMode: opts.responseMode ?? agentConfig?.responseMode ?? (agentTask === "triage" ? "structured_json" : "text"),
      emitEvents: opts.emitEvents ?? true,
      history,
      loopState: {
        iterations: 0,
        toolCallsInTurn: 0,
        lastToolName: null,
        lastToolArgs: null,
        noProgressCount: 0,
      },
      resumed: false,
    });
  }

  async resumeAfterApproval(opts: {
    sessionId: string;
    envelope: LoopEnvelope;
    agentTask: AgentTask;
    agentConfig: ManagedAgentConfig;
    context?: Record<string, unknown>;
    responseMode: "text" | "structured_json";
    emitEvents?: boolean;
    history: ConversationHistoryItem[];
    loopState: ReActLoopStateSnapshot;
    approvedTool: { name: string; args: Record<string, unknown> };
  }): Promise<AgentRunOutcome> {
    return await this.#executeLoop({
      sessionId: opts.sessionId,
      envelope: opts.envelope,
      agentTask: opts.agentTask,
      agentConfig: opts.agentConfig,
      context: opts.context,
      responseMode: opts.responseMode,
      emitEvents: opts.emitEvents ?? true,
      history: cloneHistory(opts.history),
      loopState: cloneLoopState(opts.loopState),
      resumed: true,
      resumeToolCall: opts.approvedTool,
    });
  }

  async #executeLoop(opts: {
    sessionId: string;
    envelope: LoopEnvelope;
    agentTask: AgentTask;
    agentConfig?: ManagedAgentConfig;
    context?: Record<string, unknown>;
    responseMode: "text" | "structured_json";
    emitEvents: boolean;
    history: ConversationHistoryItem[];
    loopState: ReActLoopStateSnapshot;
    resumed: boolean;
    resumeToolCall?: { name: string; args: Record<string, unknown> };
  }): Promise<AgentRunOutcome> {
    const activeAgentType = normalizeAgentType(opts.agentTask, opts.agentConfig);
    const loopConfig = opts.agentConfig
      ? { ...this.cfg, ...opts.agentConfig.loopConfig, maxIterations: opts.agentConfig.maxIterations }
      : this.cfg;
    const userText = String((opts.envelope.content as Record<string, string> | undefined)?.text ?? "");

    await this.#emitLoopStart(opts.sessionId, activeAgentType, opts.emitEvents, opts.resumed);

    if (opts.resumeToolCall) {
      const resumedOutcome = await this.#executeToolCall({
        sessionId: opts.sessionId,
        envelope: opts.envelope,
        agentTask: opts.agentTask,
        agentConfig: opts.agentConfig,
        context: opts.context,
        responseMode: opts.responseMode,
        emitEvents: opts.emitEvents,
        history: opts.history,
        loopState: opts.loopState,
        loopConfig,
        activeAgentType,
        toolCall: opts.resumeToolCall,
        skipApproval: true,
      });
      if (resumedOutcome) {
        return resumedOutcome;
      }
    }

    while (opts.loopState.iterations < loopConfig.maxIterations) {
      opts.loopState.iterations++;

      const response = await this.modelRouter.complete({
        task: opts.agentTask,
        messages: opts.history,
        sessionId: opts.sessionId,
        modelProvider: opts.agentConfig?.modelProvider,
        modelName: opts.agentConfig?.modelName,
        fallbackChain: opts.agentConfig?.fallbackChain,
        responseMode: opts.responseMode,
        tools: this.tools.listTools(opts.agentConfig?.allowedTools, opts.envelope.tenantId),
      });

      const message = response.message ?? "";
      const toolCalls = response.toolCalls ?? [];

      opts.history.push({ role: "assistant", content: message });

      if (opts.emitEvents) {
        for (const token of message.split(" ")) {
          await this.nats.publish("agent.stream", { sessionId: opts.sessionId, token: token + " " });
        }
      }

      if (toolCalls.length === 0) {
        const outcome: AgentRunOutcome = {
          agentType: activeAgentType,
          status: "completed",
          message,
          ...(opts.responseMode === "structured_json"
            ? { triageDecision: parseTriageDecision(message, userText) }
            : {}),
        };
        if (opts.emitEvents) {
          await this.nats.publish("agent.done", {
            sessionId: opts.sessionId,
            message: outcome.message,
            type: "final",
            triageDecision: outcome.triageDecision,
          });
        }
        this.log.debug({ sessionId: opts.sessionId, iterations: opts.loopState.iterations }, "ReAct loop completed normally");
        return outcome;
      }

      for (const toolCall of toolCalls) {
        const toolOutcome = await this.#executeToolCall({
          sessionId: opts.sessionId,
          envelope: opts.envelope,
          agentTask: opts.agentTask,
          agentConfig: opts.agentConfig,
          context: opts.context,
          responseMode: opts.responseMode,
          emitEvents: opts.emitEvents,
          history: opts.history,
          loopState: opts.loopState,
          loopConfig,
          activeAgentType,
          toolCall,
        });
        if (toolOutcome) {
          return toolOutcome;
        }
      }
    }

    if (opts.emitEvents) {
      await this.nats.publish("agent.error", { sessionId: opts.sessionId, message: "Max iterations reached. Escalating to a human agent." });
    }
    return await this.#escalate(opts.sessionId, activeAgentType, opts.emitEvents);
  }

  async #executeToolCall(opts: {
    sessionId: string;
    envelope: LoopEnvelope;
    agentTask: AgentTask;
    agentConfig?: ManagedAgentConfig;
    context?: Record<string, unknown>;
    responseMode: "text" | "structured_json";
    emitEvents: boolean;
    history: ConversationHistoryItem[];
    loopState: ReActLoopStateSnapshot;
    loopConfig: LoopConfig;
    activeAgentType: AgentType;
    toolCall: { name: string; args: Record<string, unknown> };
    skipApproval?: boolean;
  }): Promise<AgentRunOutcome | null> {
    opts.loopState.toolCallsInTurn++;
    if (opts.loopState.toolCallsInTurn > opts.loopConfig.globalCircuitBreaker) {
      await this.nats.publish("agent.error", { sessionId: opts.sessionId, message: "Circuit breaker: too many tool calls." });
      return await this.#escalate(opts.sessionId, opts.activeAgentType, opts.emitEvents);
    }

    const toolArgsStr = JSON.stringify(opts.toolCall.args);
    if (opts.toolCall.name === opts.loopState.lastToolName && toolArgsStr === opts.loopState.lastToolArgs) {
      opts.loopState.noProgressCount++;
      if (opts.loopState.noProgressCount >= opts.loopConfig.noProgressThreshold) {
        await this.nats.publish("agent.error", {
          sessionId: opts.sessionId,
          message: `No-progress loop detected (${opts.toolCall.name} repeated ${opts.loopState.noProgressCount} times).`,
        });
        return await this.#escalate(opts.sessionId, opts.activeAgentType, opts.emitEvents);
      }
    } else {
      opts.loopState.noProgressCount = 0;
    }
    opts.loopState.lastToolName = opts.toolCall.name;
    opts.loopState.lastToolArgs = toolArgsStr;

    if (opts.emitEvents) {
      await this.nats.publish("agent.tool_call", { sessionId: opts.sessionId, tool: opts.toolCall.name, input: opts.toolCall.args });
    }

    const result = await this.tools.execute({
      name: opts.toolCall.name,
      args: opts.toolCall.args,
      sessionId: opts.sessionId,
      allowedTools: opts.agentConfig?.allowedTools,
      tenantId: typeof opts.envelope.tenantId === "string" ? opts.envelope.tenantId : undefined,
      channelId: opts.envelope.channelId,
      agentType: opts.activeAgentType,
      identity: opts.envelope.identity,
      approvalContext: opts.skipApproval
        ? undefined
        : this.#buildApprovalContext({
            sessionId: opts.sessionId,
            envelope: opts.envelope,
            agentTask: opts.agentTask,
            agentConfig: opts.agentConfig,
            context: opts.context,
            responseMode: opts.responseMode,
            emitEvents: opts.emitEvents,
            history: opts.history,
            loopState: opts.loopState,
          }),
      skipApproval: opts.skipApproval,
    });

    if ("approvalRequired" in result && result.approvalRequired) {
      await this.nats.publish("session.updated", { sessionId: opts.sessionId, state: "awaiting_human", agentType: opts.activeAgentType });
      const outcome: AgentRunOutcome = {
        agentType: opts.activeAgentType,
        status: "approval_required",
        message: `A human approval is required before I can use ${opts.toolCall.name}. I've queued the request for review.`,
        approvalId: result.approvalId,
        routeReason: "approval_required",
      };
      if (opts.emitEvents) {
        await this.nats.publish("agent.done", {
          sessionId: opts.sessionId,
          message: outcome.message,
          type: "approval_required",
          approvalId: result.approvalId,
        });
      }
      return outcome;
    }

    const resultStr = JSON.stringify(result);
    opts.history.push({ role: "tool", content: `${opts.toolCall.name}: ${resultStr}` });

    if (opts.emitEvents) {
      await this.nats.publish("agent.tool_result", { sessionId: opts.sessionId, tool: opts.toolCall.name, result });
    }

    return null;
  }

  #buildApprovalContext(opts: {
    sessionId: string;
    envelope: LoopEnvelope;
    agentTask: AgentTask;
    agentConfig?: ManagedAgentConfig;
    context?: Record<string, unknown>;
    responseMode: "text" | "structured_json";
    emitEvents: boolean;
    history: ConversationHistoryItem[];
    loopState: ReActLoopStateSnapshot;
  }): ApprovalContinuationState {
    return {
      sessionId: opts.sessionId,
      envelope: {
        tenantId: opts.envelope.tenantId,
        channelId: opts.envelope.channelId,
        content: opts.envelope.content ? { text: opts.envelope.content.text } : undefined,
        identity: opts.envelope.identity,
      },
      agentTask: opts.agentTask,
      agentConfig: opts.agentConfig ?? {
        agentId: `${normalizeAgentType(opts.agentTask)}-agent`,
        agentType: normalizeAgentType(opts.agentTask),
        displayName: normalizeAgentType(opts.agentTask),
        description: "",
        enabled: true,
        systemPrompt: "",
        modelProvider: "openai",
        modelName: "gpt-4o-mini",
        fallbackChain: [],
        allowedTools: [],
        loopConfig: {
          genericRepeatThreshold: this.cfg.genericRepeatThreshold,
          pingPongCycles: this.cfg.pingPongCycles,
          noProgressThreshold: this.cfg.noProgressThreshold,
          globalCircuitBreaker: this.cfg.globalCircuitBreaker,
        },
        maxIterations: this.cfg.maxIterations,
        confidenceThreshold: 0.5,
        escalationRules: [],
        updatedAt: new Date().toISOString(),
      },
      context: opts.context,
      responseMode: opts.responseMode,
      emitEvents: opts.emitEvents,
      history: cloneHistory(opts.history),
      loopState: cloneLoopState(opts.loopState),
    };
  }

  async #emitLoopStart(sessionId: string, agentType: AgentType, emitEvents: boolean, resumed: boolean) {
    if (emitEvents) {
      await this.nats.publish("agent.thinking", {
        sessionId,
        text: resumed ? "Approval received. Resuming the approved action..." : "Thinking...",
      });
    }
    await this.nats.publish("session.updated", {
      sessionId,
      state: "active",
      agentType,
    });
  }

  async #escalate(sessionId: string, agentType: AgentType, emitEvents: boolean): Promise<AgentRunOutcome> {
    await this.nats.publish("session.updated", { sessionId, state: "awaiting_human" });
    const message = "I'm escalating this to a human IT agent. One moment please.";
    if (emitEvents) {
      await this.nats.publish("agent.done", { sessionId, message, type: "escalated" });
    }
    return {
      agentType,
      status: "escalated",
      message,
      routeReason: "loop_detected",
    };
  }
}
