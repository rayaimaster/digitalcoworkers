"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.AgentConfigStore = void 0;
const ioredis_1 = __importDefault(require("ioredis"));
const AGENT_TYPES = ["triage", "resolver", "escalation"];
function cloneConfig(value) {
    return JSON.parse(JSON.stringify(value));
}
function defaultAgentConfigs() {
    const updatedAt = new Date().toISOString();
    return {
        triage: {
            agentId: "triage-agent",
            agentType: "triage",
            displayName: "Triage Agent",
            description: "Classifies new issues, sets urgency, and routes work to the best next responder.",
            enabled: true,
            systemPrompt: "Classify the issue, determine urgency, identify intent, and choose whether the resolver agent can safely continue.",
            modelProvider: "openai",
            modelName: "gpt-4o-mini",
            fallbackChain: ["gpt-4o-mini"],
            allowedTools: ["kb_search", "user_lookup", "infra_status"],
            skills: [],
            loopConfig: {
                genericRepeatThreshold: 3,
                pingPongCycles: 2,
                noProgressThreshold: 3,
                globalCircuitBreaker: 10,
            },
            maxIterations: 6,
            confidenceThreshold: 0.65,
            escalationRules: [
                {
                    id: "triage-p1",
                    condition: 'priority == 1 || category == "security"',
                    targetTeam: "Major Incident",
                    priority: 1,
                    notificationChannel: "pagerduty",
                    autoCreateTicket: true,
                },
            ],
            updatedAt,
            updatedBy: "system",
        },
        resolver: {
            agentId: "resolver-agent",
            agentType: "resolver",
            displayName: "Resolver Agent",
            description: "Investigates issues, uses tools, and attempts end-to-end resolution before escalation.",
            enabled: true,
            systemPrompt: "Resolve the issue directly when safe, use knowledge and ITSM tooling, and explain the final answer clearly.",
            modelProvider: "openai",
            modelName: "gpt-4o",
            fallbackChain: ["gpt-4o-mini"],
            allowedTools: ["kb_search", "ticket_search", "ticket_update", "password_reset", "infra_status", "group_membership"],
            skills: [],
            loopConfig: {
                genericRepeatThreshold: 3,
                pingPongCycles: 2,
                noProgressThreshold: 3,
                globalCircuitBreaker: 15,
            },
            maxIterations: 12,
            confidenceThreshold: 0.8,
            escalationRules: [
                {
                    id: "resolver-no-progress",
                    condition: "no_progress || confidence < 0.8",
                    targetTeam: "IT Support",
                    priority: 2,
                    notificationChannel: "slack",
                    autoCreateTicket: true,
                },
            ],
            updatedAt,
            updatedBy: "system",
        },
        escalation: {
            agentId: "escalation-agent",
            agentType: "escalation",
            displayName: "Escalation Agent",
            description: "Packages unresolved work for humans, opens incidents, and routes cases to the right responder group.",
            enabled: true,
            systemPrompt: "Escalate the issue to the best human queue, preserve context, and create the correct follow-up records.",
            modelProvider: "openai",
            modelName: "gpt-4o-mini",
            fallbackChain: ["gpt-4o-mini"],
            allowedTools: ["escalate_human", "ticket_create", "ticket_update", "pagerduty_create_incident"],
            skills: [],
            loopConfig: {
                genericRepeatThreshold: 2,
                pingPongCycles: 1,
                noProgressThreshold: 2,
                globalCircuitBreaker: 6,
            },
            maxIterations: 4,
            confidenceThreshold: 0.5,
            escalationRules: [
                {
                    id: "escalation-major-incident",
                    condition: "priority == 1",
                    targetTeam: "Major Incident",
                    priority: 1,
                    notificationChannel: "pagerduty",
                    autoCreateTicket: true,
                },
            ],
            updatedAt,
            updatedBy: "system",
        },
    };
}
function mergeConfig(agentType, fallback, candidate) {
    return {
        ...fallback,
        ...candidate,
        agentType,
        agentId: candidate?.agentId ?? fallback.agentId,
        displayName: candidate?.displayName ?? fallback.displayName,
        description: candidate?.description ?? fallback.description,
        fallbackChain: Array.isArray(candidate?.fallbackChain) ? candidate.fallbackChain.filter(Boolean) : fallback.fallbackChain,
        allowedTools: Array.isArray(candidate?.allowedTools) ? candidate.allowedTools.filter(Boolean) : fallback.allowedTools,
        skills: Array.isArray(candidate?.skills) ? candidate.skills.filter(Boolean) : (fallback.skills ?? []),
        loopConfig: {
            ...fallback.loopConfig,
            ...(candidate?.loopConfig ?? {}),
        },
        escalationRules: Array.isArray(candidate?.escalationRules) ? candidate.escalationRules : fallback.escalationRules,
        updatedAt: typeof candidate?.updatedAt === "string" ? candidate.updatedAt : fallback.updatedAt,
        updatedBy: candidate?.updatedBy ?? fallback.updatedBy,
    };
}
class AgentConfigStore {
    redis;
    log;
    constructor(deps) {
        this.redis = new ioredis_1.default(deps.redisUrl, { lazyConnect: true, maxRetriesPerRequest: 3 });
        this.log = deps.log;
    }
    async connect() {
        await this.redis.connect();
    }
    async disconnect() {
        await this.redis.quit();
    }
    async getAll(tenantId) {
        const defaults = defaultAgentConfigs();
        const raw = await this.redis.get(this.key(tenantId));
        if (!raw) {
            await this.redis.set(this.key(tenantId), JSON.stringify(defaults));
            return cloneConfig(defaults);
        }
        try {
            const parsed = JSON.parse(raw);
            return {
                triage: mergeConfig("triage", defaults.triage, parsed.triage),
                resolver: mergeConfig("resolver", defaults.resolver, parsed.resolver),
                escalation: mergeConfig("escalation", defaults.escalation, parsed.escalation),
            };
        }
        catch (err) {
            this.log.warn({ err, tenantId }, "Failed to parse tenant agent configs; resetting to defaults");
            await this.redis.set(this.key(tenantId), JSON.stringify(defaults));
            return cloneConfig(defaults);
        }
    }
    async get(tenantId, agentType) {
        const configs = await this.getAll(tenantId);
        return cloneConfig(configs[agentType]);
    }
    key(tenantId) {
        return `agent-configs:${tenantId}`;
    }
}
exports.AgentConfigStore = AgentConfigStore;
//# sourceMappingURL=agent-config-store.js.map