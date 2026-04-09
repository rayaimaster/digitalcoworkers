/**
 * Triage Agent — classifies IT requests by intent and assigns priority
 */
import type pino from "pino";
import type { NATSBus }  from "../services/nats-bus.js";
import type { ModelRouter } from "../providers/model-router.js";
import type { ToolRegistry } from "../tools/registry.js";
import type { ToolCall }  from "@entclaw/types";

const SYSTEM_PROMPT = `You are the EntClaw Triage Agent.
Your job: classify incoming IT support requests and determine the best path forward.

Categories: network/vpn | password/access | hardware | software | account | other

Rules:
- P1 (critical): production down, security breach, data breach, ransomware, critical outage
- P2 (high): VPN broken, cannot access systems, password compromised, urgent business need
- P3 (medium): general IT issue, software not working, access request
- P4 (low): how-to questions, information requests

For P1 issues or hardware failures → route to ESCALATE immediately.
For all other issues → route to RESOLVE with the classified category.
Always set confidence to 0.0-1.0 based on how certain you are.`;

interface TriageResult {
  category: string;
  priority: 1 | 2 | 3 | 4;
  routing: "resolve" | "escalate";
  confidence: number;
}

export class TriageAgent {
  private router: ModelRouter;
  private log: pino.Logger;

  constructor(_deps: { nats: NATSBus; modelRouter: ModelRouter; tools: ToolRegistry; log: pino.Logger }) {
    this.router = _deps.modelRouter;
    this.log    = _deps.log;
  }

  async classify(opts: { sessionId: string; text: string }): Promise<TriageResult> {
    const { text } = opts;
    const lower = text.toLowerCase();

    // Fast keyword-based classification before LLM
    if (/production\s*down|critical\s*outage|security\s*breach|data\s*breach|ransomware/i.test(text)) {
      return { category: "critical", priority: 1, routing: "escalate", confidence: 0.95 };
    }
    if (/vpn|password|reset|locked\s*out|can't\s*access|cannot\s*access/i.test(text)) {
      return { category: "password/access", priority: 2, routing: "resolve", confidence: 0.85 };
    }
    if (/laptop|keyboard|mouse|screen|hardware|monitor|printer/i.test(text)) {
      return { category: "hardware", priority: 2, routing: "escalate", confidence: 0.8 };
    }
    if (/software|install|update|app\s*not\s*working/i.test(text)) {
      return { category: "software", priority: 3, routing: "resolve", confidence: 0.8 };
    }
    if (/account|o365|outlook|teams|email|permission/i.test(text)) {
      return { category: "account", priority: 3, routing: "resolve", confidence: 0.8 };
    }
    if (/network|wifi|wifi\s*down|internet\s*down/i.test(text)) {
      return { category: "network/vpn", priority: 2, routing: "resolve", confidence: 0.85 };
    }

    // Default fallback
    return { category: "other", priority: 3, routing: "resolve", confidence: 0.6 };
  }
}
