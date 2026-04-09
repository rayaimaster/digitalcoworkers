/**
 * Escalation Agent — creates tickets and pages on-call for P1/P2 issues
 */
import type pino from "pino";
import type { NATSBus }  from "../services/nats-bus.js";
import type { ModelRouter } from "../providers/model-router.js";
import type { ToolRegistry } from "../tools/registry.js";
import type { ManagedAgentConfig } from "@entclaw/types";

export class EscalationAgent {
  private tools: ToolRegistry;
  private log:   pino.Logger;

  constructor(_deps: { nats: NATSBus; modelRouter: ModelRouter; tools: ToolRegistry; log: pino.Logger }) {
    this.tools = _deps.tools;
    this.log   = _deps.log;
  }

  async run(opts: {
    sessionId: string;
    tenantId: string;
    userId: string;
    text: string;
    triageResult: { category: string; priority: 1 | 2 | 3 | 4 };
    config?: ManagedAgentConfig;
  }): Promise<void> {
    const { sessionId, tenantId, userId, text, triageResult, config } = opts;
    const nats = (this.constructor as unknown as { _nats?: NATSBus })._nats;
    const priority = triageResult.priority;

    // 1. Look up user for ticket details
    await nats?.publish("session.updated", { sessionId, state: "awaiting_human", agentType: "escalation" });

    const userResult = await this.tools.execute({
      name: "user_lookup",
      args: { email: userId },
      sessionId,
      allowedTools: config?.allowedTools,
    });
    const user = userResult.success
      ? JSON.parse(String(userResult.result ?? "{}")) as { displayName?: string; department?: string }
      : {};

    // 2. Create ticket
    const ticketResult = await this.tools.execute({
      name: "ticket_create",
      args: {
        summary: `[P${priority}] IT Escalation: ${triageResult.category} — ${user.displayName ?? userId}`,
        description: `Issue: ${text}\nUser: ${user.displayName ?? userId}\nDepartment: ${user.department ?? "Unknown"}\nCategory: ${triageResult.category}\nPriority: P${priority}`,
        priority,
      },
      sessionId,
      allowedTools: config?.allowedTools,
    });
    const ticket = ticketResult.success
      ? JSON.parse(String(ticketResult.result ?? "{}")) as { id?: string }
      : {};
    const ticketId = ticket.id ?? "unknown";

    // 3. Page on-call for P1/P2
    if (priority <= 2) {
      await this.tools.execute({
        name: "escalate_human",
        args: { reason: text, priority, tenantId },
        sessionId,
        allowedTools: config?.allowedTools,
      });
    }

    const response = `I've escalated your issue to our IT team. Your ticket reference is **${ticketId}**. For P${priority} issues, our SLA is ${priority === 1 ? "15 minutes" : "1 hour"}. A member of our IT team will be in touch shortly.`;
    if (nats) await nats.publish("agent.done", { sessionId, message: response, type: "escalated", ticketId });
  }
}
