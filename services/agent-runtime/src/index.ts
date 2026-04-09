/**
 * EntClaw Agent Runtime — main entry point
 * Subscribes to NATS agent.message events and runs the ReAct loop
 */
import pino from "pino";
import type { ChannelId, InboundEnvelope } from "@entclaw/types";
import { createDatabaseService, loadWorkspaceEnv } from "@entclaw/db";
import { NATSBus } from "./services/nats-bus.js";
import { AgentOrchestrator } from "./agents/orchestrator.js";
import { ModelRouter } from "./providers/model-router.js";
import { ToolRegistry } from "./tools/registry.js";
import { AgentConfigStore } from "./services/agent-config-store.js";
import { ToolCatalogStore } from "./services/tool-catalog-store.js";
import { ModelRoutingService } from "./services/model-routing.js";
import { ApprovalService } from "./services/approval-service.js";

loadWorkspaceEnv();

const log = pino({ level: process.env.LOG_LEVEL ?? "info" });

async function main() {
  log.info("Starting Agent Runtime...");

  const natsServers = (process.env.NATS_SERVERS ?? "nats://localhost:4222").split(",");
  const redisUrl = process.env.REDIS_URL ?? "redis://localhost:6379";
  const db = createDatabaseService();
  const nats = new NATSBus({ servers: natsServers }, log);
  await nats.connect();
  log.info("NATS JetStream connected");

  const approvals = new ApprovalService(db, nats, log);
  const toolCatalogStore = new ToolCatalogStore({ redisUrl, log });
  await toolCatalogStore.connect();
  log.info("Tool catalog store connected");
  const tools = new ToolRegistry(log, { db, approvals, nats, catalogStore: toolCatalogStore });
  const modelRouter = new ModelRouter({}, log);
  const configStore = new AgentConfigStore({ redisUrl, log });
  const modelRouting = new ModelRoutingService(db);
  await configStore.connect();
  log.info("Agent config store connected");
  const orchestrator = new AgentOrchestrator({ nats, modelRouter, tools, log, configStore, modelRouting, db });

  await nats.subscribe("agent.message", async (msg: unknown) => {
    const { envelope, sessionId } = msg as { envelope: Record<string, unknown>; sessionId: string };
    try {
      const typedEnvelope: InboundEnvelope = {
        channelId: String(envelope.channelId ?? "web") as ChannelId,
        tenantId: String(envelope.tenantId ?? "default"),
        userId: String(envelope.userId ?? "anonymous"),
        threadId: String(envelope.threadId ?? sessionId),
        content: { text: String((envelope.content as Record<string, string> | undefined)?.text ?? "") },
        metadata: (envelope.metadata as InboundEnvelope["metadata"] | undefined) ?? undefined,
        timestamp: envelope.timestamp instanceof Date ? envelope.timestamp : new Date(),
        identity: (envelope.identity as InboundEnvelope["identity"] | undefined) ?? undefined,
      };
      await orchestrator.run({ sessionId, envelope: typedEnvelope });
    } catch (err) {
      log.error({ err, sessionId }, "Orchestrator run failed");
      await nats.publish("agent.error", { sessionId, message: String(err) });
    }
  });

  await nats.subscribe("tool.approved.runtime", async (msg: unknown) => {
    const { sessionId, payload } = msg as { sessionId?: string; payload?: Record<string, unknown> };
    const resolvedSessionId = typeof sessionId === "string"
      ? sessionId
      : typeof payload?.continuation === "object" && payload.continuation !== null && typeof (payload.continuation as Record<string, unknown>).sessionId === "string"
        ? String((payload.continuation as Record<string, unknown>).sessionId)
        : "";

    if (!resolvedSessionId) {
      log.warn({ msg }, "Approved tool runtime event missing session id");
      return;
    }

    try {
      await orchestrator.resumeApprovedTool({
        sessionId: resolvedSessionId,
        payload,
      });
    } catch (err) {
      log.error({ err, sessionId: resolvedSessionId }, "Approved tool resume failed");
      await nats.publish("agent.error", { sessionId: resolvedSessionId, message: String(err) });
    }
  });

  log.info("Agent Runtime listening on agent.message subject");

  process.on("SIGTERM", async () => {
    await nats.disconnect();
    await toolCatalogStore.disconnect();
    await configStore.disconnect();
    process.exit(0);
  });
}

main().catch((err) => { log.error(err, "Runtime bootstrap failed"); process.exit(1); });
