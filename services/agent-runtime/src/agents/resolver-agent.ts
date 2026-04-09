/**
 * Resolver Agent — KB-grounded IT issue resolution
 */
import type pino from "pino";
import type { NATSBus }  from "../services/nats-bus.js";
import type { ModelRouter } from "../providers/model-router.js";
import type { ToolRegistry } from "../tools/registry.js";

const SYSTEM_PROMPT = `You are the EntClaw Resolver Agent.
Your job: help IT employees resolve their issues using knowledge base articles.

Rules:
- Always cite the KB article you used (title + URL).
- If no good KB match (score < 0.7), ask the user a clarifying question.
- After 2 clarification attempts with no resolution, escalate.
- Be specific and helpful.`;

export class ResolverAgent {
  private router:  ModelRouter;
  private tools: ToolRegistry;
  private log:     pino.Logger;

  constructor(_deps: { nats: NATSBus; modelRouter: ModelRouter; tools: ToolRegistry; log: pino.Logger }) {
    this.router = _deps.modelRouter;
    this.tools = _deps.tools;
    this.log   = _deps.log;
  }

  async run(opts: { sessionId: string; tenantId: string; text: string; triageResult: { category: string; priority: number } }): Promise<void> {
    const { sessionId, text, triageResult } = opts;
    const nats = (this.constructor as unknown as { _nats?: NATSBus })._nats;
    if (nats) await nats.publish("agent.thinking", { sessionId, text: "Searching knowledge base..." });

    // 1. Search KB
    const kbResult = await this.tools.execute({ name: "kb_search", args: { query: text, category: triageResult.category }, sessionId });
    const articles = kbResult.success
      ? JSON.parse(String(kbResult.result ?? "[]")) as Array<{ title: string; url: string; score: number; snippet: string }>
      : [];

    if (articles.length === 0 || (articles[0]?.score ?? 0) < 0.7) {
      const clarification = `I searched our knowledge base but couldn't find a confident match for "${text}". Could you provide more details about the issue, such as when it started and what you've already tried?`;
      if (nats) await nats.publish("agent.done", { sessionId, message: clarification, type: "clarification_needed" });
      return;
    }

    const top = articles[0];
    const response = `Based on our knowledge base, here's guidance for your ${triageResult.category} issue:\n\n**${top.title}**\n${top.snippet}\n\n[Source](${top.url})`;
    if (nats) await nats.publish("agent.done", { sessionId, message: response, type: "final" });
  }
}
