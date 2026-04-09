"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const vitest_1 = require("vitest");
const orchestrator_js_1 = require("./orchestrator.js");
function makeConfig(agentType) {
    return {
        agentId: `${agentType}-agent`,
        agentType,
        displayName: `${agentType} agent`,
        description: `${agentType} description`,
        enabled: true,
        systemPrompt: `${agentType} prompt`,
        modelProvider: "openai",
        modelName: "gpt-4o-mini",
        fallbackChain: ["gpt-4o-mini"],
        allowedTools: agentType === "resolver" ? ["kb_search"] : [],
        responseMode: agentType === "triage" ? "structured_json" : "text",
        loopConfig: {
            genericRepeatThreshold: 3,
            pingPongCycles: 2,
            noProgressThreshold: 3,
            globalCircuitBreaker: 10,
        },
        maxIterations: 4,
        confidenceThreshold: agentType === "triage" ? 0.7 : 0.5,
        escalationRules: [],
        updatedAt: new Date().toISOString(),
        updatedBy: "test",
    };
}
function makeEnvelope(text) {
    return {
        channelId: "web",
        tenantId: "tenant-a",
        userId: "user-1",
        threadId: "thread-1",
        content: { text },
        timestamp: new Date(),
        identity: {
            userId: "user-1",
            tenantId: "tenant-a",
            email: "user@example.com",
            displayName: "User Example",
            role: "end_user",
        },
    };
}
(0, vitest_1.describe)("AgentOrchestrator", () => {
    (0, vitest_1.it)("routes triage->resolver through the unified declarative loop", async () => {
        const publish = vitest_1.vi.fn(async () => undefined);
        const complete = vitest_1.vi
            .fn()
            .mockResolvedValueOnce({
            message: JSON.stringify({
                category: "software",
                priority: 3,
                routing: "resolve",
                confidence: 0.91,
            }),
            toolCalls: [],
        })
            .mockResolvedValueOnce({
            message: "Resolver completed the request.",
            toolCalls: [],
        });
        const orchestrator = new orchestrator_js_1.AgentOrchestrator({
            nats: { publish },
            modelRouter: { complete },
            tools: {
                listTools: vitest_1.vi.fn(() => []),
                execute: vitest_1.vi.fn(),
            },
            log: {
                info: vitest_1.vi.fn(),
                warn: vitest_1.vi.fn(),
                error: vitest_1.vi.fn(),
                debug: vitest_1.vi.fn(),
            },
            configStore: {
                getAll: async () => ({
                    triage: makeConfig("triage"),
                    resolver: makeConfig("resolver"),
                    escalation: makeConfig("escalation"),
                }),
            },
            modelRouting: {
                resolve: async () => null,
            },
        });
        await orchestrator.run({ sessionId: "session-1", envelope: makeEnvelope("Install VPN client") });
        const calls = complete.mock.calls;
        (0, vitest_1.expect)(complete).toHaveBeenCalledTimes(2);
        (0, vitest_1.expect)(calls[0]?.[0]?.task).toBe("triage");
        (0, vitest_1.expect)(calls[1]?.[0]?.task).toBe("resolve");
        const publishedTypes = publish.mock.calls.map((call) => call[0]);
        (0, vitest_1.expect)(publishedTypes).not.toContain("approval.required");
        (0, vitest_1.expect)(publishedTypes).toContain("agent.done");
    });
    (0, vitest_1.it)("routes triage->escalation declaratively when triage confidence or routing requires handoff", async () => {
        const publish = vitest_1.vi.fn(async () => undefined);
        const complete = vitest_1.vi
            .fn()
            .mockResolvedValueOnce({
            message: JSON.stringify({
                category: "critical",
                priority: 1,
                routing: "escalate",
                confidence: 0.98,
                escalationReason: "critical_incident",
            }),
            toolCalls: [],
        })
            .mockResolvedValueOnce({
            message: "Escalation agent handed off the request.",
            toolCalls: [],
        });
        const orchestrator = new orchestrator_js_1.AgentOrchestrator({
            nats: { publish },
            modelRouter: { complete },
            tools: {
                listTools: vitest_1.vi.fn(() => []),
                execute: vitest_1.vi.fn(),
            },
            log: {
                info: vitest_1.vi.fn(),
                warn: vitest_1.vi.fn(),
                error: vitest_1.vi.fn(),
                debug: vitest_1.vi.fn(),
            },
            configStore: {
                getAll: async () => ({
                    triage: makeConfig("triage"),
                    resolver: makeConfig("resolver"),
                    escalation: makeConfig("escalation"),
                }),
            },
            modelRouting: {
                resolve: async () => null,
            },
        });
        await orchestrator.run({ sessionId: "session-1", envelope: makeEnvelope("Production is down for all users") });
        const calls = complete.mock.calls;
        (0, vitest_1.expect)(complete).toHaveBeenCalledTimes(2);
        (0, vitest_1.expect)(calls[0]?.[0]?.task).toBe("triage");
        (0, vitest_1.expect)(calls[1]?.[0]?.task).toBe("escalate");
        const doneEvent = publish.mock.calls.find((call) => call[0] === "agent.done");
        (0, vitest_1.expect)(doneEvent?.[1]).toMatchObject({
            message: "Escalation agent handed off the request.",
            type: "final",
        });
    });
    (0, vitest_1.it)("resumes the original tool call from approval continuation state", async () => {
        const orchestrator = new orchestrator_js_1.AgentOrchestrator({
            nats: { publish: vitest_1.vi.fn(async () => undefined) },
            modelRouter: { complete: vitest_1.vi.fn() },
            tools: {
                listTools: vitest_1.vi.fn(() => []),
                execute: vitest_1.vi.fn(),
            },
            log: {
                info: vitest_1.vi.fn(),
                warn: vitest_1.vi.fn(),
                error: vitest_1.vi.fn(),
                debug: vitest_1.vi.fn(),
            },
            configStore: {
                getAll: async () => ({
                    triage: makeConfig("triage"),
                    resolver: makeConfig("resolver"),
                    escalation: makeConfig("escalation"),
                }),
            },
            modelRouting: {
                resolve: async () => null,
            },
        });
        const resumeAfterApproval = vitest_1.vi.fn(async () => ({
            agentType: "resolver",
            status: "completed",
            message: "Closed the ticket after approval.",
        }));
        orchestrator.loop = { resumeAfterApproval };
        await orchestrator.resumeApprovedTool({
            sessionId: "session-1",
            payload: {
                toolName: "ticket_close",
                toolArgs: { ticketId: "INC-100" },
                continuation: {
                    sessionId: "session-1",
                    envelope: {
                        tenantId: "tenant-a",
                        channelId: "web",
                        content: { text: "Please close my ticket" },
                        identity: makeEnvelope("Please close my ticket").identity,
                    },
                    agentTask: "resolve",
                    agentConfig: makeConfig("resolver"),
                    responseMode: "text",
                    emitEvents: true,
                    history: [
                        { role: "system", content: "resolver prompt" },
                        { role: "user", content: "Please close my ticket" },
                        { role: "assistant", content: "I can close it after approval." },
                    ],
                    loopState: {
                        iterations: 1,
                        toolCallsInTurn: 1,
                        lastToolName: "ticket_close",
                        lastToolArgs: JSON.stringify({ ticketId: "INC-100" }),
                        noProgressCount: 0,
                    },
                },
            },
        });
        (0, vitest_1.expect)(resumeAfterApproval).toHaveBeenCalledOnce();
        (0, vitest_1.expect)(resumeAfterApproval).toHaveBeenCalledWith(vitest_1.expect.objectContaining({
            sessionId: "session-1",
            agentTask: "resolve",
            approvedTool: {
                name: "ticket_close",
                args: { ticketId: "INC-100" },
            },
        }));
    });
    (0, vitest_1.it)("binds configured skills into the live declarative agent definition", async () => {
        const publish = vitest_1.vi.fn(async () => undefined);
        const complete = vitest_1.vi
            .fn()
            .mockResolvedValueOnce({
            message: JSON.stringify({
                category: "software",
                priority: 3,
                routing: "resolve",
                confidence: 0.92,
            }),
            toolCalls: [],
        })
            .mockResolvedValueOnce({
            message: "Resolver completed the request.",
            toolCalls: [],
        });
        const resolverConfig = {
            ...makeConfig("resolver"),
            skills: ["skill-1"],
            allowedTools: ["kb_search"],
        };
        const orchestrator = new orchestrator_js_1.AgentOrchestrator({
            nats: { publish },
            modelRouter: { complete },
            tools: {
                listTools: vitest_1.vi.fn((allowedTools) => (allowedTools ?? []).map((name) => ({ name }))),
                execute: vitest_1.vi.fn(),
            },
            log: {
                info: vitest_1.vi.fn(),
                warn: vitest_1.vi.fn(),
                error: vitest_1.vi.fn(),
                debug: vitest_1.vi.fn(),
            },
            configStore: {
                getAll: async () => ({
                    triage: makeConfig("triage"),
                    resolver: resolverConfig,
                    escalation: makeConfig("escalation"),
                }),
            },
            modelRouting: {
                resolve: async () => null,
            },
            db: {
                skills: {
                    listByIds: vitest_1.vi.fn(async () => [{
                            id: "skill-1",
                            tenantId: "tenant-a",
                            name: "VIP handling",
                            description: "Add premium incident handling guidance",
                            systemPrompt: "Prioritize executive communication and white-glove handling.",
                            additionalInstructions: "Use the notify_channel tool when the issue blocks leadership.",
                            allowedTools: ["notify_channel"],
                            enabled: true,
                            updatedAt: new Date(),
                        }]),
                },
            },
        });
        await orchestrator.run({ sessionId: "session-1", envelope: makeEnvelope("The CIO cannot access email") });
        const resolverCall = complete.mock.calls[1]?.[0];
        (0, vitest_1.expect)(resolverCall?.messages).toEqual(vitest_1.expect.arrayContaining([
            vitest_1.expect.objectContaining({
                role: "system",
                content: vitest_1.expect.stringContaining("VIP handling"),
            }),
        ]));
        (0, vitest_1.expect)(resolverCall?.tools).toEqual(vitest_1.expect.arrayContaining([
            vitest_1.expect.objectContaining({ name: "notify_channel" }),
        ]));
    });
});
//# sourceMappingURL=orchestrator.test.js.map