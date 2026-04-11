"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
/**
 * EntClaw Gateway Service — entry point
 */
const fastify_1 = __importDefault(require("fastify"));
const cors_1 = __importDefault(require("@fastify/cors"));
const helmet_1 = __importDefault(require("@fastify/helmet"));
const rate_limit_1 = __importDefault(require("@fastify/rate-limit"));
const websocket_1 = __importDefault(require("@fastify/websocket"));
const nanoid_1 = require("nanoid");
const pino_1 = __importDefault(require("pino"));
const db_1 = require("@entclaw/db");
const session_manager_js_1 = require("./services/session-manager.js");
const message_router_js_1 = require("./services/message-router.js");
const auth_js_1 = require("./services/auth.js");
const audit_js_1 = require("./services/audit.js");
const agent_config_store_js_1 = require("./services/agent-config-store.js");
const nats_bus_js_1 = require("./services/nats-bus.js");
const health_js_1 = require("./services/health.js");
const index_js_1 = require("./routes/index.js");
const auth_js_2 = require("./routes/auth.js");
const analytics_js_1 = require("./routes/analytics.js");
const agents_js_1 = require("./routes/agents.js");
const tools_js_1 = require("./routes/tools.js");
const knowledge_js_1 = require("./routes/knowledge.js");
const skills_js_1 = require("./routes/skills.js");
const config_js_1 = require("./routes/config.js");
const models_js_1 = require("./routes/models.js");
const approvals_js_1 = require("./routes/approvals.js");
const tenants_js_1 = require("./routes/tenants.js");
const users_js_1 = require("./routes/users.js");
const connectors_js_1 = require("./routes/connectors.js");
const integrations_js_1 = require("./routes/integrations.js");
const mcp_servers_js_1 = require("./routes/mcp-servers.js");
const tool_bindings_js_1 = require("./routes/tool-bindings.js");
const slack_js_1 = require("./channels/slack.js");
const teams_js_1 = require("./channels/teams.js");
const email_js_1 = require("./channels/email.js");
const index_js_2 = require("./config/index.js");
const mcp_admin_service_js_1 = require("./services/mcp-admin-service.js");
(0, db_1.loadWorkspaceEnv)();
const log = (0, pino_1.default)({
    level: process.env.LOG_LEVEL ?? 'info',
    transport: process.env.NODE_ENV !== 'production'
        ? { target: 'pino-pretty', options: { colorize: true } }
        : undefined,
});
async function main() {
    log.info('Starting EntClaw Gateway...');
    const cfg = (0, index_js_2.loadConfig)();
    const db = (0, db_1.createDatabaseService)();
    // Services
    const nats = new nats_bus_js_1.NATSBus({ servers: cfg.nats.servers }, log);
    await nats.connect();
    log.info('NATS JetStream connected');
    const audit = new audit_js_1.AuditService(log);
    const session = new session_manager_js_1.SessionManager({ redisUrl: cfg.redis.url, log, audit });
    await session.connect();
    log.info('Redis session store connected');
    const agentConfigs = new agent_config_store_js_1.AgentConfigStore({ redisUrl: cfg.redis.url, log });
    await agentConfigs.connect();
    log.info('Agent config store connected');
    const auth = new auth_js_1.AuthService({
        issuerUrl: cfg.auth.issuerUrl,
        audience: cfg.auth.audience,
        clientId: cfg.auth.clientId,
        clientSecret: cfg.auth.clientSecret,
        scope: cfg.auth.scope,
        callbackUrl: cfg.auth.callbackUrl,
        portalCallbackUrl: cfg.auth.portalCallbackUrl,
    }, log);
    log.info('Auth service initialized');
    const router = new message_router_js_1.MessageRouter({ session, auth, nats, audit, log });
    log.info('Message router initialized');
    const mcpAdmin = new mcp_admin_service_js_1.MCPAdminService(log);
    const channelHandlers = {};
    const slackCfg = cfg.channels?.slack;
    if (slackCfg?.enabled) {
        const slack = new slack_js_1.SlackAdapter({
            channelId: 'slack',
            botToken: slackCfg.botToken,
            appId: slackCfg.appId,
            signingSecret: slackCfg.signingSecret,
        }, router, log);
        slack.onMessage(async (envelope) => { await router.route(envelope); });
        await slack.connect();
        channelHandlers.handleSlackEvent = async (body) => { await slack.handleEvent(body); };
        log.info('Slack adapter connected');
    }
    const teamsCfg = cfg.channels?.teams;
    if (teamsCfg?.enabled) {
        const teams = new teams_js_1.TeamsAdapter({
            channelId: 'teams',
            botId: teamsCfg.botId,
            botPassword: teamsCfg.botPassword,
            appId: teamsCfg.appId,
            tenantId: teamsCfg.tenantId ?? 'default',
        }, router, log);
        teams.onMessage(async (envelope) => { await router.route(envelope); });
        await teams.connect();
        channelHandlers.handleTeamsEvent = async (body) => { await teams.handleActivity(body); };
        log.info('Teams adapter connected');
    }
    const emailCfg = cfg.channels?.email;
    if (emailCfg?.enabled) {
        const email = new email_js_1.EmailAdapter({
            channelId: 'email',
            tenantId: emailCfg.tenantId ?? 'default',
            clientId: emailCfg.clientId,
            clientSecret: emailCfg.clientSecret,
            fromAddress: emailCfg.fromAddress,
            pollingIntervalMinutes: emailCfg.pollingIntervalMinutes,
        }, router, log);
        email.onMessage(async (envelope) => { await router.route(envelope); });
        await email.connect();
        log.info('Email adapter connected');
    }
    // Fastify HTTP + WS
    const fastify = (0, fastify_1.default)({
        logger: process.env.NODE_ENV !== 'production'
            ? { level: process.env.LOG_LEVEL ?? 'info', transport: { target: 'pino-pretty', options: { colorize: true } } }
            : { level: process.env.LOG_LEVEL ?? 'info' },
        requestIdHeader: 'x-request-id',
        genReqId: () => (0, nanoid_1.nanoid)(),
    });
    await fastify.register(cors_1.default, { origin: cfg.web.corsOrigins, credentials: true });
    await fastify.register(helmet_1.default);
    await fastify.register(rate_limit_1.default, { max: 100, timeWindow: '1 minute' });
    await fastify.register(websocket_1.default);
    await (0, auth_js_2.registerAuthRoutes)({ fastify, auth, audit });
    await (0, index_js_1.registerRoutes)({ fastify: fastify, router, session, auth, audit, nats, cfg, channels: channelHandlers });
    await (0, analytics_js_1.registerAnalyticsRoutes)({ fastify, auth });
    await (0, agents_js_1.registerAgentAdminRoutes)({ fastify, auth, audit, store: agentConfigs });
    await (0, tools_js_1.registerToolCatalogRoutes)({ fastify, auth, audit, store: agentConfigs });
    await (0, knowledge_js_1.registerKnowledgeRoutes)({ fastify, auth, cfg });
    await (0, skills_js_1.registerSkillRoutes)({ fastify, auth, audit, db });
    await (0, config_js_1.registerTenantConfigRoutes)({ fastify, auth, audit, db });
    await (0, models_js_1.registerModelRoutes)({ fastify, auth, audit, db });
    await (0, approvals_js_1.registerApprovalRoutes)({ fastify, auth, audit, db, nats });
    await (0, tenants_js_1.registerTenantRoutes)({ fastify, auth, audit, db });
    await (0, users_js_1.registerUserRoutes)({ fastify, auth, audit, db });
    await (0, connectors_js_1.registerConnectorRoutes)({ fastify, auth, audit, db });
    await (0, integrations_js_1.registerIntegrationRoutes)({ fastify, auth, audit, db });
    await (0, mcp_servers_js_1.registerMcpServerRoutes)({ fastify, auth, audit, db, store: agentConfigs, mcpAdmin });
    await (0, tool_bindings_js_1.registerToolBindingRoutes)({ fastify, auth, audit, db });
    // Health
    const health = new health_js_1.HealthServer({ port: cfg.health.port, log });
    await health.start();
    health.register('nats', () => nats.isHealthy());
    health.register('redis', () => session.isHealthy());
    health.register('agent-configs', () => agentConfigs.isHealthy());
    health.register('database', () => Boolean(db.prisma));
    // Graceful teardown
    const teardown = async (sig) => {
        log.info({ sig }, 'Teardown signal received');
        await health.stop();
        await fastify.close();
        await nats.disconnect();
        await agentConfigs.disconnect();
        await session.disconnect();
        log.info('Gateway shut down cleanly');
        process.exit(0);
    };
    process.on('SIGTERM', () => teardown('SIGTERM'));
    process.on('SIGINT', () => teardown('SIGINT'));
    await fastify.listen({ port: cfg.web.port, host: '0.0.0.0' });
    log.info({ port: cfg.web.port }, 'Gateway HTTP server listening');
}
main().catch((err) => {
    log.error(err, 'Gateway bootstrap failed');
    process.exit(1);
});
//# sourceMappingURL=index.js.map