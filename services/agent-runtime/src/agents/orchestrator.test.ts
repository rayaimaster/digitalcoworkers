import { describe, expect, it, vi } from "vitest";
import type { InboundEnvelope, ManagedAgentConfig } from "@entclaw/types";
import { AgentOrchestrator } from "./orchestrator.js";

function makeConfig(agentType: "triage" | "resolver" | "escalation"): ManagedAgentConfig {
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

function makeEnvelope(text: string): InboundEnvelope {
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

describe("AgentOrchestrator", () => {
  it("routes triage->resolver through the unified declarative loop", async () => {
    const publish = vi.fn(async () => undefined);
    const complete = vi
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

    const orchestrator = new AgentOrchestrator({
      nats: { publish } as any,
      modelRouter: { complete } as any,
      tools: {
        listTools: vi.fn(() => []),
        execute: vi.fn(),
      } as any,
      log: {
        info: vi.fn(),
        warn: vi.fn(),
        error: vi.fn(),
        debug: vi.fn(),
      } as any,
      configStore: {
        getAll: async () => ({
          triage: makeConfig("triage"),
          resolver: makeConfig("resolver"),
          escalation: makeConfig("escalation"),
        }),
      } as any,
      modelRouting: {
        resolve: async () => null,
      } as any,
    });

    await orchestrator.run({ sessionId: "session-1", envelope: makeEnvelope("Install VPN client") });

    const calls = complete.mock.calls as Array<[Record<string, unknown>]>;
    expect(complete).toHaveBeenCalledTimes(2);
    expect(calls[0]?.[0]?.task).toBe("triage");
    expect(calls[1]?.[0]?.task).toBe("resolve");
    const publishedTypes = (publish.mock.calls as Array<unknown[]>).map((call) => call[0]);
    expect(publishedTypes).not.toContain("approval.required");
    expect(publishedTypes).toContain("agent.done");
  });

  it("routes triage->escalation declaratively when triage confidence or routing requires handoff", async () => {
    const publish = vi.fn(async () => undefined);
    const complete = vi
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

    const orchestrator = new AgentOrchestrator({
      nats: { publish } as any,
      modelRouter: { complete } as any,
      tools: {
        listTools: vi.fn(() => []),
        execute: vi.fn(),
      } as any,
      log: {
        info: vi.fn(),
        warn: vi.fn(),
        error: vi.fn(),
        debug: vi.fn(),
      } as any,
      configStore: {
        getAll: async () => ({
          triage: makeConfig("triage"),
          resolver: makeConfig("resolver"),
          escalation: makeConfig("escalation"),
        }),
      } as any,
      modelRouting: {
        resolve: async () => null,
      } as any,
    });

    await orchestrator.run({ sessionId: "session-1", envelope: makeEnvelope("Production is down for all users") });

    const calls = complete.mock.calls as Array<[Record<string, unknown>]>;
    expect(complete).toHaveBeenCalledTimes(2);
    expect(calls[0]?.[0]?.task).toBe("triage");
    expect(calls[1]?.[0]?.task).toBe("escalate");
    const doneEvent = (publish.mock.calls as Array<unknown[]>).find((call) => call[0] === "agent.done") as [string, Record<string, unknown>] | undefined;
    expect(doneEvent?.[1]).toMatchObject({
      message: "Escalation agent handed off the request.",
      type: "final",
    });
  });

  it("resumes the original tool call from approval continuation state", async () => {
    const orchestrator = new AgentOrchestrator({
      nats: { publish: vi.fn(async () => undefined) } as any,
      modelRouter: { complete: vi.fn() } as any,
      tools: {
        listTools: vi.fn(() => []),
        execute: vi.fn(),
      } as any,
      log: {
        info: vi.fn(),
        warn: vi.fn(),
        error: vi.fn(),
        debug: vi.fn(),
      } as any,
      configStore: {
        getAll: async () => ({
          triage: makeConfig("triage"),
          resolver: makeConfig("resolver"),
          escalation: makeConfig("escalation"),
        }),
      } as any,
      modelRouting: {
        resolve: async () => null,
      } as any,
    });

    const resumeAfterApproval = vi.fn(async () => ({
      agentType: "resolver",
      status: "completed",
      message: "Closed the ticket after approval.",
    }));

    (orchestrator as any).loop = { resumeAfterApproval };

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

    expect(resumeAfterApproval).toHaveBeenCalledOnce();
    expect(resumeAfterApproval).toHaveBeenCalledWith(expect.objectContaining({
      sessionId: "session-1",
      agentTask: "resolve",
      approvedTool: {
        name: "ticket_close",
        args: { ticketId: "INC-100" },
      },
    }));
  });

  it("binds configured skills into the live declarative agent definition", async () => {
    const publish = vi.fn(async () => undefined);
    const complete = vi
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

    const orchestrator = new AgentOrchestrator({
      nats: { publish } as any,
      modelRouter: { complete } as any,
      tools: {
        listTools: vi.fn((allowedTools?: string[]) => (allowedTools ?? []).map((name) => ({ name }))),
        execute: vi.fn(),
      } as any,
      log: {
        info: vi.fn(),
        warn: vi.fn(),
        error: vi.fn(),
        debug: vi.fn(),
      } as any,
      configStore: {
        getAll: async () => ({
          triage: makeConfig("triage"),
          resolver: resolverConfig,
          escalation: makeConfig("escalation"),
        }),
      } as any,
      modelRouting: {
        resolve: async () => null,
      } as any,
      db: {
        skills: {
          listByIds: vi.fn(async () => [{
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
      } as any,
    });

    await orchestrator.run({ sessionId: "session-1", envelope: makeEnvelope("The CIO cannot access email") });

    const resolverCall = (complete.mock.calls as Array<[Record<string, unknown>]>)[1]?.[0];
    expect(resolverCall?.messages).toEqual(expect.arrayContaining([
      expect.objectContaining({
        role: "system",
        content: expect.stringContaining("VIP handling"),
      }),
    ]));
    expect(resolverCall?.tools).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: "notify_channel" }),
    ]));
  });
});
