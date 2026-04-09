"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
/**
 * EntClaw Agent Runtime — main entry point
 * Subscribes to NATS agent.message events and runs the ReAct loop
 */
const pino_1 = __importDefault(require("pino"));
const db_1 = require("@entclaw/db");
const nats_bus_js_1 = require("./services/nats-bus.js");
const orchestrator_js_1 = require("./agents/orchestrator.js");
const model_router_js_1 = require("./providers/model-router.js");
const registry_js_1 = require("./tools/registry.js");
const agent_config_store_js_1 = require("./services/agent-config-store.js");
const tool_catalog_store_js_1 = require("./services/tool-catalog-store.js");
const model_routing_js_1 = require("./services/model-routing.js");
const approval_service_js_1 = require("./services/approval-service.js");
(0, db_1.loadWorkspaceEnv)();
const log = (0, pino_1.default)({ level: process.env.LOG_LEVEL ?? "info" });
async function main() {
    log.info("Starting Agent Runtime...");
    const natsServers = (process.env.NATS_SERVERS ?? "nats://localhost:4222").split(",");
    const redisUrl = process.env.REDIS_URL ?? "redis://localhost:6379";
    const db = (0, db_1.createDatabaseService)();
    const nats = new nats_bus_js_1.NATSBus({ servers: natsServers }, log);
    await nats.connect();
    log.info("NATS JetStream connected");
    const approvals = new approval_service_js_1.ApprovalService(db, nats, log);
    const toolCatalogStore = new tool_catalog_store_js_1.ToolCatalogStore({ redisUrl, log });
    await toolCatalogStore.connect();
    log.info("Tool catalog store connected");
    const tools = new registry_js_1.ToolRegistry(log, { db, approvals, nats, catalogStore: toolCatalogStore });
    const modelRouter = new model_router_js_1.ModelRouter({}, log);
    const configStore = new agent_config_store_js_1.AgentConfigStore({ redisUrl, log });
    const modelRouting = new model_routing_js_1.ModelRoutingService(db);
    await configStore.connect();
    log.info("Agent config store connected");
    const orchestrator = new orchestrator_js_1.AgentOrchestrator({ nats, modelRouter, tools, log, configStore, modelRouting, db });
    await nats.subscribe("agent.message", async (msg) => {
        const { envelope, sessionId } = msg;
        try {
            const typedEnvelope = {
                channelId: String(envelope.channelId ?? "web"),
                tenantId: String(envelope.tenantId ?? "default"),
                userId: String(envelope.userId ?? "anonymous"),
                threadId: String(envelope.threadId ?? sessionId),
                content: { text: String(envelope.content?.text ?? "") },
                metadata: envelope.metadata ?? undefined,
                timestamp: envelope.timestamp instanceof Date ? envelope.timestamp : new Date(),
                identity: envelope.identity ?? undefined,
            };
            await orchestrator.run({ sessionId, envelope: typedEnvelope });
        }
        catch (err) {
            log.error({ err, sessionId }, "Orchestrator run failed");
            await nats.publish("agent.error", { sessionId, message: String(err) });
        }
    });
    await nats.subscribe("tool.approved.runtime", async (msg) => {
        const { sessionId, payload } = msg;
        const resolvedSessionId = typeof sessionId === "string"
            ? sessionId
            : typeof payload?.continuation === "object" && payload.continuation !== null && typeof payload.continuation.sessionId === "string"
                ? String(payload.continuation.sessionId)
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
        }
        catch (err) {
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
//# sourceMappingURL=index.js.map