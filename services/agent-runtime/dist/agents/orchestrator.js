"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.AgentOrchestrator = void 0;
const react_loop_js_1 = require("../loop/react-loop.js");
const definitions_js_1 = require("./definitions.js");
class AgentOrchestrator {
    loop;
    configStore;
    modelRouting;
    nats;
    log;
    db;
    tools;
    constructor(deps) {
        this.loop = new react_loop_js_1.ReActLoop(deps);
        this.tools = deps.tools;
        this.configStore = deps.configStore;
        this.modelRouting = deps.modelRouting;
        this.nats = deps.nats;
        this.log = deps.log;
        this.db = deps.db;
    }
    async run(opts) {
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
                triageDecision: (0, definitions_js_1.parseTriageDecision)("", text),
            };
        const triageDecision = triageOutcome.triageDecision ?? (0, definitions_js_1.parseTriageDecision)(triageOutcome.message, text);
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
        const resolverEscalationRule = (0, definitions_js_1.evaluateEscalationRules)(definitions.resolver.escalationRules, {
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
    async resumeApprovedTool(opts) {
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
    async #loadDefinitions(tenantId) {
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
            triage: (0, definitions_js_1.buildDeclarativeAgentDefinition)("triage", skillAwareConfigs.triage, triageRoute),
            resolver: (0, definitions_js_1.buildDeclarativeAgentDefinition)("resolver", skillAwareConfigs.resolver, resolverRoute),
            escalation: (0, definitions_js_1.buildDeclarativeAgentDefinition)("escalation", skillAwareConfigs.escalation, escalationRoute),
        };
    }
    async #applySkillBindings(tenantId, config) {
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
            .filter((skill) => Boolean(skill))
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
    async #runAgent(definition, sessionId, envelope, context) {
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
    #selectInitialEscalation(definitions, triageDecision) {
        return (0, definitions_js_1.evaluateEscalationRules)(definitions.triage.escalationRules, {
            priority: triageDecision.priority,
            category: triageDecision.category,
            confidence: triageDecision.confidence,
            routing: triageDecision.routing,
            escalationReason: triageDecision.escalationReason,
        }) ?? (triageDecision.routing === "escalate"
            || triageDecision.priority === 1
            || triageDecision.confidence < definitions.triage.config.confidenceThreshold
            ? {
                id: "triage-auto-route",
                condition: triageDecision.escalationReason ?? "triage_requested_escalation",
                targetTeam: "IT Support",
                priority: triageDecision.priority,
                notificationChannel: "slack",
                autoCreateTicket: true,
            }
            : null);
    }
    async #runEscalation(opts) {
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
    #parseApprovalPayload(payload) {
        if (!payload || typeof payload !== "object") {
            return null;
        }
        const toolName = typeof payload.toolName === "string" ? payload.toolName : null;
        const toolArgs = payload.toolArgs;
        const continuation = payload.continuation;
        if (!toolName || typeof toolArgs !== "object" || toolArgs == null || typeof continuation !== "object" || continuation == null) {
            return null;
        }
        const candidate = continuation;
        if (typeof candidate.sessionId !== "string"
            || typeof candidate.agentTask !== "string"
            || typeof candidate.agentConfig !== "object"
            || candidate.agentConfig == null
            || !Array.isArray(candidate.history)
            || typeof candidate.loopState !== "object"
            || candidate.loopState == null) {
            return null;
        }
        return {
            toolName,
            toolArgs: toolArgs,
            governance: typeof payload.governance === "object" && payload.governance != null
                ? payload.governance
                : undefined,
            continuation: {
                sessionId: candidate.sessionId,
                envelope: typeof candidate.envelope === "object" && candidate.envelope != null
                    ? candidate.envelope
                    : {},
                agentTask: candidate.agentTask,
                agentConfig: candidate.agentConfig,
                context: typeof candidate.context === "object" && candidate.context != null
                    ? candidate.context
                    : undefined,
                responseMode: candidate.responseMode === "structured_json" ? "structured_json" : "text",
                emitEvents: candidate.emitEvents !== false,
                history: candidate.history,
                loopState: candidate.loopState,
            },
        };
    }
}
exports.AgentOrchestrator = AgentOrchestrator;
//# sourceMappingURL=orchestrator.js.map