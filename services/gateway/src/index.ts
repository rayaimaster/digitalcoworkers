/**
 * EntClaw Gateway Service — entry point
 */
import Fastify from 'fastify';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import websocket from '@fastify/websocket';
import { nanoid } from 'nanoid';
import pino from 'pino';
import { createDatabaseService, loadWorkspaceEnv } from '@entclaw/db';
import { SessionManager } from './services/session-manager.js';
import { MessageRouter } from './services/message-router.js';
import { AuthService } from './services/auth.js';
import { AuditService } from './services/audit.js';
import { AgentConfigStore } from './services/agent-config-store.js';
import { NATSBus } from './services/nats-bus.js';
import { HealthServer } from './services/health.js';
import { registerRoutes } from './routes/index.js';
import { registerAuthRoutes } from './routes/auth.js';
import { registerAnalyticsRoutes } from './routes/analytics.js';
import { registerAgentAdminRoutes } from './routes/agents.js';
import { registerToolCatalogRoutes } from './routes/tools.js';
import { registerKnowledgeRoutes } from './routes/knowledge.js';
import { registerSkillRoutes } from './routes/skills.js';
import { registerTenantConfigRoutes } from './routes/config.js';
import { registerModelRoutes } from './routes/models.js';
import { registerApprovalRoutes } from './routes/approvals.js';
import { registerTenantRoutes } from './routes/tenants.js';
import { registerUserRoutes } from './routes/users.js';
import { registerConnectorRoutes } from './routes/connectors.js';
import { registerIntegrationRoutes } from './routes/integrations.js';
import { registerMcpServerRoutes } from './routes/mcp-servers.js';
import { registerToolBindingRoutes } from './routes/tool-bindings.js';
import { SlackAdapter } from './channels/slack.js';
import { TeamsAdapter } from './channels/teams.js';
import { EmailAdapter } from './channels/email.js';
import { loadConfig } from './config/index.js';
import { MCPAdminService } from './services/mcp-admin-service.js';

loadWorkspaceEnv();

const log = pino({
  level: process.env.LOG_LEVEL ?? 'info',
  transport: process.env.NODE_ENV !== 'production'
    ? { target: 'pino-pretty', options: { colorize: true } }
    : undefined,
});

async function main() {
  log.info('Starting EntClaw Gateway...');
  const cfg = loadConfig();
  const db = createDatabaseService();

  // Services
  const nats = new NATSBus({ servers: cfg.nats.servers }, log);
  await nats.connect();
  log.info('NATS JetStream connected');

  const audit = new AuditService(log);
  const session = new SessionManager({ redisUrl: cfg.redis.url, log, audit });
  await session.connect();
  log.info('Redis session store connected');

  const agentConfigs = new AgentConfigStore({ redisUrl: cfg.redis.url, log });
  await agentConfigs.connect();
  log.info('Agent config store connected');

  const auth = new AuthService({
    issuerUrl: cfg.auth.issuerUrl,
    audience: cfg.auth.audience,
    clientId: cfg.auth.clientId,
    clientSecret: cfg.auth.clientSecret,
    scope: cfg.auth.scope,
    callbackUrl: cfg.auth.callbackUrl,
    portalCallbackUrl: cfg.auth.portalCallbackUrl,
  }, log);
  log.info('Auth service initialized');

  const router = new MessageRouter({ session, auth, nats, audit, log });
  log.info('Message router initialized');
  const mcpAdmin = new MCPAdminService(log)

  const channelHandlers: {
    handleSlackEvent?: (body: Record<string, unknown>) => Promise<void>;
    handleTeamsEvent?: (body: Record<string, unknown>) => Promise<void>;
  } = {};

  const slackCfg = cfg.channels?.slack;
  if (slackCfg?.enabled) {
    const slack = new SlackAdapter({
      channelId: 'slack',
      botToken: slackCfg.botToken!,
      appId: slackCfg.appId!,
      signingSecret: slackCfg.signingSecret!,
    }, router, log);
    slack.onMessage(async (envelope) => { await router.route(envelope); });
    await slack.connect();
    channelHandlers.handleSlackEvent = async (body) => { await slack.handleEvent(body); };
    log.info('Slack adapter connected');
  }

  const teamsCfg = cfg.channels?.teams;
  if (teamsCfg?.enabled) {
    const teams = new TeamsAdapter({
      channelId: 'teams',
      botId: teamsCfg.botId!,
      botPassword: teamsCfg.botPassword!,
      appId: teamsCfg.appId!,
      tenantId: teamsCfg.tenantId ?? 'default',
    }, router, log);
    teams.onMessage(async (envelope) => { await router.route(envelope); });
    await teams.connect();
    channelHandlers.handleTeamsEvent = async (body) => { await teams.handleActivity(body); };
    log.info('Teams adapter connected');
  }

  const emailCfg = cfg.channels?.email;
  if (emailCfg?.enabled) {
    const email = new EmailAdapter({
      channelId: 'email',
      tenantId: emailCfg.tenantId ?? 'default',
      clientId: emailCfg.clientId!,
      clientSecret: emailCfg.clientSecret!,
      fromAddress: emailCfg.fromAddress!,
      pollingIntervalMinutes: emailCfg.pollingIntervalMinutes,
    }, router, log);
    email.onMessage(async (envelope) => { await router.route(envelope); });
    await email.connect();
    log.info('Email adapter connected');
  }

  // Fastify HTTP + WS
  const fastify = Fastify({
    logger: process.env.NODE_ENV !== 'production'
      ? { level: process.env.LOG_LEVEL ?? 'info', transport: { target: 'pino-pretty', options: { colorize: true } } }
      : { level: process.env.LOG_LEVEL ?? 'info' },
    requestIdHeader: 'x-request-id',
    genReqId: () => nanoid(),
  });
  await fastify.register(cors, { origin: cfg.web.corsOrigins, credentials: true });
  await fastify.register(helmet);
  await fastify.register(rateLimit, { max: 100, timeWindow: '1 minute' });
  await fastify.register(websocket);
  await registerAuthRoutes({ fastify, auth, audit });
  await registerRoutes({ fastify: fastify as never, router, session, auth, audit, nats, cfg, channels: channelHandlers });
  await registerAnalyticsRoutes({ fastify, auth });
  await registerAgentAdminRoutes({ fastify, auth, audit, store: agentConfigs });
  await registerToolCatalogRoutes({ fastify, auth, audit, store: agentConfigs });
  await registerKnowledgeRoutes({ fastify, auth, cfg });
  await registerSkillRoutes({ fastify, auth, audit, db });
  await registerTenantConfigRoutes({ fastify, auth, audit, db });
  await registerModelRoutes({ fastify, auth, audit, db });
  await registerApprovalRoutes({ fastify, auth, audit, db, nats });
  await registerTenantRoutes({ fastify, auth, audit, db });
  await registerUserRoutes({ fastify, auth, audit, db });
  await registerConnectorRoutes({ fastify, auth, audit, db });
  await registerIntegrationRoutes({ fastify, auth, audit, db });
  await registerMcpServerRoutes({ fastify, auth, audit, db, store: agentConfigs, mcpAdmin });
  await registerToolBindingRoutes({ fastify, auth, audit, db });

  // Health
  const health = new HealthServer({ port: cfg.health.port, log });
  await health.start();
  health.register('nats', () => nats.isHealthy());
  health.register('redis', () => session.isHealthy());
  health.register('agent-configs', () => agentConfigs.isHealthy());
  health.register('database', () => Boolean(db.prisma));

  // Graceful teardown
  const teardown = async (sig: string) => {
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
