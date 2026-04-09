import type {
  AgentType,
  ChannelId,
  EscalationRule,
  ManagedAgentConfig,
  ModelRoutingRule,
  Priority,
  UserIdentity,
} from "@entclaw/types";

export type AgentTask = "triage" | "resolve" | "escalate";

export interface TriageDecision {
  category: string;
  priority: Priority;
  routing: "resolve" | "escalate";
  confidence: number;
  summary?: string;
  requiredTools?: string[];
  escalationReason?: string;
}

export interface AgentRunOutcome {
  agentType: AgentType;
  status: "completed" | "approval_required" | "escalated" | "failed" | "denied";
  message: string;
  approvalId?: string;
  triageDecision?: TriageDecision;
  routeReason?: string;
  metadata?: Record<string, unknown>;
}

export interface DeclarativeAgentDefinition {
  agentType: AgentType;
  task: AgentTask;
  emitEvents: boolean;
  responseMode: "text" | "structured_json";
  config: ManagedAgentConfig;
  modelRouting?: ModelRoutingRule | null;
  allowedTools: string[];
  escalationRules: EscalationRule[];
}

export interface ConversationHistoryItem {
  role: string;
  content: string;
}

export interface ReActLoopStateSnapshot {
  iterations: number;
  toolCallsInTurn: number;
  lastToolName: string | null;
  lastToolArgs: string | null;
  noProgressCount: number;
}

export interface ApprovalContinuationState {
  sessionId: string;
  envelope: {
    tenantId?: string;
    channelId?: ChannelId;
    content?: { text?: string };
    identity?: UserIdentity;
  };
  agentTask: AgentTask;
  agentConfig: ManagedAgentConfig;
  context?: Record<string, unknown>;
  responseMode: "text" | "structured_json";
  emitEvents: boolean;
  history: ConversationHistoryItem[];
  loopState: ReActLoopStateSnapshot;
}

export interface ApprovalResumePayload {
  toolName: string;
  toolArgs: Record<string, unknown>;
  governance?: Record<string, unknown>;
  continuation: ApprovalContinuationState;
}

function asPriority(value: unknown, fallback: Priority): Priority {
  const parsed = Number(value);
  if (parsed === 1 || parsed === 2 || parsed === 3 || parsed === 4) {
    return parsed;
  }
  return fallback;
}

function clampConfidence(value: unknown, fallback: number): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    return fallback;
  }
  return Math.max(0, Math.min(1, parsed));
}

function fallbackTriage(text: string): TriageDecision {
  if (/production\s*down|critical\s*outage|security\s*breach|data\s*breach|ransomware/i.test(text)) {
    return {
      category: "critical",
      priority: 1,
      routing: "escalate",
      confidence: 0.95,
      escalationReason: "critical_incident",
      summary: "Critical outage or security event detected.",
    };
  }

  if (/vpn|password|reset|locked\s*out|can't\s*access|cannot\s*access|network/i.test(text)) {
    return {
      category: "password/access",
      priority: 2,
      routing: "resolve",
      confidence: 0.85,
      requiredTools: ["kb_search"],
      summary: "Access or network issue that can begin with KB-assisted resolution.",
    };
  }

  if (/laptop|keyboard|mouse|screen|hardware|monitor|printer/i.test(text)) {
    return {
      category: "hardware",
      priority: 2,
      routing: "escalate",
      confidence: 0.82,
      escalationReason: "hardware_support",
      summary: "Hardware issue likely requiring hands-on support.",
    };
  }

  if (/software|install|update|app\s*not\s*working/i.test(text)) {
    return {
      category: "software",
      priority: 3,
      routing: "resolve",
      confidence: 0.78,
      requiredTools: ["kb_search"],
      summary: "Software support request suitable for guided troubleshooting.",
    };
  }

  if (/account|o365|outlook|teams|email|permission/i.test(text)) {
    return {
      category: "account",
      priority: 3,
      routing: "resolve",
      confidence: 0.8,
      requiredTools: ["user_lookup", "group_membership"],
      summary: "Account or permissions request suitable for resolver workflow.",
    };
  }

  return {
    category: "other",
    priority: 3,
    routing: "resolve",
    confidence: 0.6,
    summary: "General support request with no critical indicators.",
  };
}

export function parseTriageDecision(rawMessage: string, text: string): TriageDecision {
  const fallback = fallbackTriage(text);
  const cleaned = rawMessage.trim();

  if (!cleaned) {
    return fallback;
  }

  const jsonCandidates = cleaned.match(/\{[\s\S]*\}/g) ?? [];
  for (const candidate of jsonCandidates) {
    try {
      const parsed = JSON.parse(candidate) as Record<string, unknown>;
      const routing = parsed.routing === "escalate" ? "escalate" : "resolve";
      return {
        category: typeof parsed.category === "string" ? parsed.category : fallback.category,
        priority: asPriority(parsed.priority, fallback.priority),
        routing,
        confidence: clampConfidence(parsed.confidence, fallback.confidence),
        summary: typeof parsed.summary === "string" ? parsed.summary : fallback.summary,
        escalationReason: typeof parsed.escalationReason === "string" ? parsed.escalationReason : undefined,
        requiredTools: Array.isArray(parsed.requiredTools)
          ? parsed.requiredTools.filter((item): item is string => typeof item === "string")
          : fallback.requiredTools,
      };
    } catch {
      // Continue to the next candidate and then fall back to heuristic parsing.
    }
  }

  return fallback;
}

export function evaluateEscalationRules(
  rules: EscalationRule[],
  context: Record<string, unknown>,
): EscalationRule | null {
  for (const rule of rules) {
    try {
      const evaluator = new Function("context", `with (context) { return Boolean(${rule.condition}); }`) as (
        context: Record<string, unknown>,
      ) => boolean;
      if (evaluator(context)) {
        return rule;
      }
    } catch {
      // Ignore malformed rule expressions and continue.
    }
  }
  return null;
}

function resolveTask(agentType: AgentType): AgentTask {
  if (agentType === "triage") return "triage";
  if (agentType === "escalation") return "escalate";
  return "resolve";
}

export function buildDeclarativeAgentDefinition(
  agentType: AgentType,
  config: ManagedAgentConfig,
  modelRouting?: ModelRoutingRule | null,
): DeclarativeAgentDefinition {
  return {
    agentType,
    task: resolveTask(agentType),
    emitEvents: agentType !== "triage",
    responseMode: agentType === "triage" ? "structured_json" : "text",
    config: {
      ...config,
      executionMode: config.executionMode ?? resolveTask(agentType),
      responseMode: config.responseMode ?? (agentType === "triage" ? "structured_json" : "text"),
      modelProvider: modelRouting?.provider ?? config.modelProvider,
      modelName: modelRouting?.model ?? config.modelName,
      fallbackChain: modelRouting?.fallbackChain ?? config.fallbackChain,
    },
    modelRouting,
    allowedTools: config.allowedTools,
    escalationRules: config.escalationRules,
  };
}
