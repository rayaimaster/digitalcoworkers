"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.parseTriageDecision = parseTriageDecision;
exports.evaluateEscalationRules = evaluateEscalationRules;
exports.buildDeclarativeAgentDefinition = buildDeclarativeAgentDefinition;
function asPriority(value, fallback) {
    const parsed = Number(value);
    if (parsed === 1 || parsed === 2 || parsed === 3 || parsed === 4) {
        return parsed;
    }
    return fallback;
}
function clampConfidence(value, fallback) {
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) {
        return fallback;
    }
    return Math.max(0, Math.min(1, parsed));
}
function fallbackTriage(text) {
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
function parseTriageDecision(rawMessage, text) {
    const fallback = fallbackTriage(text);
    const cleaned = rawMessage.trim();
    if (!cleaned) {
        return fallback;
    }
    const jsonCandidates = cleaned.match(/\{[\s\S]*\}/g) ?? [];
    for (const candidate of jsonCandidates) {
        try {
            const parsed = JSON.parse(candidate);
            const routing = parsed.routing === "escalate" ? "escalate" : "resolve";
            return {
                category: typeof parsed.category === "string" ? parsed.category : fallback.category,
                priority: asPriority(parsed.priority, fallback.priority),
                routing,
                confidence: clampConfidence(parsed.confidence, fallback.confidence),
                summary: typeof parsed.summary === "string" ? parsed.summary : fallback.summary,
                escalationReason: typeof parsed.escalationReason === "string" ? parsed.escalationReason : undefined,
                requiredTools: Array.isArray(parsed.requiredTools)
                    ? parsed.requiredTools.filter((item) => typeof item === "string")
                    : fallback.requiredTools,
            };
        }
        catch {
            // Continue to the next candidate and then fall back to heuristic parsing.
        }
    }
    return fallback;
}
function evaluateEscalationRules(rules, context) {
    for (const rule of rules) {
        try {
            const evaluator = new Function("context", `with (context) { return Boolean(${rule.condition}); }`);
            if (evaluator(context)) {
                return rule;
            }
        }
        catch {
            // Ignore malformed rule expressions and continue.
        }
    }
    return null;
}
function resolveTask(agentType) {
    if (agentType === "triage")
        return "triage";
    if (agentType === "escalation")
        return "escalate";
    return "resolve";
}
function buildDeclarativeAgentDefinition(agentType, config, modelRouting) {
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
//# sourceMappingURL=definitions.js.map