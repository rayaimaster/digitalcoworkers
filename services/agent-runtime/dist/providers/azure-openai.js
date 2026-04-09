"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.AzureOpenAIProvider = void 0;
class AzureOpenAIProvider {
    endpoint = process.env.AZURE_OPENAI_ENDPOINT ?? "";
    deployment = process.env.AZURE_OPENAI_DEPLOYMENT ?? "gpt-4o";
    apiKey = process.env.AZURE_OPENAI_KEY ?? "";
    apiVersion = process.env.AZURE_OPENAI_API_VERSION ?? "2024-06-01";
    timeoutMs = 30_000;
    async complete(opts) {
        const { messages, sessionId } = opts;
        const last = messages[messages.length - 1]?.content ?? "";
        const text = String(last).toLowerCase();
        const latestUserMessage = [...messages].reverse().find((message) => message.role === "user")?.content ?? last;
        const toolMessages = messages.filter((message) => message.role === "tool").map((message) => message.content);
        if (opts.task === "triage") {
            return {
                message: JSON.stringify(this.#triageDecision(latestUserMessage), null, 2),
                toolCalls: [],
            };
        }
        if (opts.task === "escalate") {
            const priority = this.#extractPriority(latestUserMessage);
            const category = this.#extractCategory(latestUserMessage);
            const ticketResult = this.#extractToolPayload(toolMessages, "ticket_create");
            const userResult = this.#extractToolPayload(toolMessages, "user_lookup");
            if (!ticketResult) {
                const toolCalls = [
                    {
                        id: `tc-${Date.now()}-lookup`,
                        sessionId: sessionId ?? "",
                        toolName: "user_lookup",
                        inputParams: { email: this.#extractEmail(latestUserMessage) ?? "user@enterprise.local" },
                        status: "success",
                        calledAt: new Date(),
                    },
                    {
                        id: `tc-${Date.now()}-ticket`,
                        sessionId: sessionId ?? "",
                        toolName: "ticket_create",
                        inputParams: {
                            summary: `[P${priority}] IT Escalation: ${category}`,
                            description: latestUserMessage,
                            priority,
                        },
                        status: "success",
                        calledAt: new Date(),
                    },
                ];
                if (priority <= 2) {
                    toolCalls.push({
                        id: `tc-${Date.now()}-pd`,
                        sessionId: sessionId ?? "",
                        toolName: "pagerduty_create_incident",
                        inputParams: {
                            title: `[P${priority}] ${category} escalation`,
                            urgency: priority === 1 ? "critical" : "high",
                            priority,
                        },
                        status: "success",
                        calledAt: new Date(),
                    });
                }
                else {
                    toolCalls.push({
                        id: `tc-${Date.now()}-human`,
                        sessionId: sessionId ?? "",
                        toolName: "escalate_human",
                        inputParams: { reason: latestUserMessage, priority },
                        status: "success",
                        calledAt: new Date(),
                    });
                }
                return {
                    message: "I'm packaging the context and notifying the right human support path.",
                    toolCalls,
                };
            }
            return {
                message: `I've escalated this to the human IT team. Ticket ${String(ticketResult?.id ?? "INC-UNKNOWN")} is now tracking the issue${typeof userResult?.displayName === "string" ? ` for ${userResult.displayName}` : ""}.`,
                toolCalls: [],
            };
        }
        const kbResult = this.#extractToolPayload(toolMessages, "kb_search");
        if (kbResult) {
            const firstArticle = Array.isArray(kbResult) ? kbResult[0] : undefined;
            if (firstArticle && typeof firstArticle === "object") {
                const article = firstArticle;
                return {
                    message: `I found a likely match in the knowledge base.\n\n${String(article.title ?? "Relevant article")}\n${String(article.snippet ?? "")}\n${article.url ? `[Source](${String(article.url)})` : ""}`.trim(),
                    toolCalls: [],
                };
            }
        }
        // ── Production: wire to real Azure OpenAI ──────────────────────
        // import { AzureOpenAIClient } from "@azure/openai";
        // const client = new AzureOpenAIClient(this.endpoint, new AzureKeyCredential(this.apiKey));
        // const result = await client.chat.completions.create({
        //   deploymentName: this.deployment,
        //   messages: messages as any,
        //   tools: TOOL_DEFINITIONS,
        //   stream: false,
        // });
        // Extract result.message.content and result.toolCalls
        // ── Stub response ───────────────────────────────────────────────
        if (text.includes("vpn") || text.includes("password") || text.includes("network") || text.includes("access")) {
            return {
                message: "Let me search our knowledge base for guidance on this.",
                toolCalls: [{
                        id: `tc-${Date.now()}`, sessionId: sessionId ?? "", toolName: "kb_search",
                        inputParams: { query: String(last) }, status: "success", calledAt: new Date(),
                    }],
            };
        }
        if (text.includes("create") && text.includes("ticket")) {
            return {
                message: "I'll create an IT ticket for you right now.",
                toolCalls: [{
                        id: `tc-${Date.now()}`, sessionId: sessionId ?? "", toolName: "ticket_create",
                        inputParams: { summary: String(last), priority: 3 }, status: "success", calledAt: new Date(),
                    }],
            };
        }
        return {
            message: `Got it — you said: "${String(last).slice(0, 100)}". An IT agent will follow up shortly.`,
            toolCalls: [],
        };
    }
    async streamComplete(opts) {
        const result = await this.complete(opts);
        for (const word of result.message.split(" ")) {
            opts.onChunk?.(word + " ");
        }
        return result;
    }
    #triageDecision(text) {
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
        if (/laptop|keyboard|mouse|screen|hardware|monitor|printer/i.test(text)) {
            return {
                category: "hardware",
                priority: 2,
                routing: "escalate",
                confidence: 0.84,
                escalationReason: "hardware_support",
                summary: "Hardware issue likely requiring hands-on support.",
            };
        }
        if (/vpn|password|reset|locked\s*out|can't\s*access|cannot\s*access|network/i.test(text)) {
            return {
                category: "password/access",
                priority: 2,
                routing: "resolve",
                confidence: 0.88,
                requiredTools: ["kb_search", "infra_status"],
                summary: "Access or network issue suitable for KB-assisted resolution.",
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
        return {
            category: "other",
            priority: 3,
            routing: "resolve",
            confidence: 0.62,
            summary: "General support request with no critical indicators.",
        };
    }
    #extractToolPayload(toolMessages, toolName) {
        const entry = [...toolMessages].reverse().find((message) => message.startsWith(`${toolName}: `));
        if (!entry)
            return null;
        const rawPayload = entry.slice(`${toolName}: `.length);
        try {
            const parsed = JSON.parse(rawPayload);
            if (typeof parsed.result === "string") {
                try {
                    return JSON.parse(parsed.result);
                }
                catch {
                    return parsed.result;
                }
            }
            return parsed.result ?? parsed;
        }
        catch {
            return null;
        }
    }
    #extractPriority(text) {
        const explicit = text.match(/"priority"\s*:\s*(\d)/i) ?? text.match(/\bP([1-4])\b/i);
        const parsed = explicit ? Number(explicit[1]) : NaN;
        if (parsed >= 1 && parsed <= 4) {
            return parsed;
        }
        return /critical|outage|security/i.test(text) ? 1 : 2;
    }
    #extractCategory(text) {
        const explicit = text.match(/"category"\s*:\s*"([^"]+)"/i);
        if (explicit?.[1]) {
            return explicit[1];
        }
        if (/vpn|network/i.test(text))
            return "network/vpn";
        if (/password|access/i.test(text))
            return "password/access";
        if (/hardware|printer|laptop/i.test(text))
            return "hardware";
        if (/software|install|update/i.test(text))
            return "software";
        return "other";
    }
    #extractEmail(text) {
        const match = text.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
        return match?.[0] ?? null;
    }
}
exports.AzureOpenAIProvider = AzureOpenAIProvider;
//# sourceMappingURL=azure-openai.js.map