"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.loadConfig = loadConfig;
/**
 * Configuration loader — reads from env vars, validates with Zod
 */
const zod_1 = require("zod");
const db_1 = require("@entclaw/db");
const configSchema = zod_1.z.object({
    env: zod_1.z.enum(['development', 'production', 'test']).default('development'),
    web: zod_1.z.object({
        port: zod_1.z.coerce.number().default(3000),
        host: zod_1.z.string().default('0.0.0.0'),
        corsOrigins: zod_1.z.array(zod_1.z.string()).default(['http://localhost:5173']),
    }),
    health: zod_1.z.object({
        port: zod_1.z.coerce.number().default(3001),
    }),
    redis: zod_1.z.object({
        url: zod_1.z.string().default('redis://localhost:6379'),
    }),
    nats: zod_1.z.object({
        servers: zod_1.z.array(zod_1.z.string()).default(['nats://localhost:4222']),
    }),
    auth: zod_1.z.object({
        issuerUrl: zod_1.z.string(),
        audience: zod_1.z.string(),
        clientId: zod_1.z.string().optional(),
        clientSecret: zod_1.z.string().optional(),
        scope: zod_1.z.string().optional(),
        callbackUrl: zod_1.z.string().optional(),
        portalCallbackUrl: zod_1.z.string().optional(),
    }),
    services: zod_1.z.object({
        ingestion: zod_1.z.object({
            baseUrl: zod_1.z.string().default('http://127.0.0.1:8000'),
        }),
    }),
    channels: zod_1.z.object({
        slack: zod_1.z.object({
            enabled: zod_1.z.boolean().default(false),
            botToken: zod_1.z.string().optional(),
            appId: zod_1.z.string().optional(),
            signingSecret: zod_1.z.string().optional(),
        }).optional(),
        teams: zod_1.z.object({
            enabled: zod_1.z.boolean().default(false),
            botId: zod_1.z.string().optional(),
            botPassword: zod_1.z.string().optional(),
            appId: zod_1.z.string().optional(),
            tenantId: zod_1.z.string().optional(),
        }).optional(),
        email: zod_1.z.object({
            enabled: zod_1.z.boolean().default(false),
            tenantId: zod_1.z.string().optional(),
            clientId: zod_1.z.string().optional(),
            clientSecret: zod_1.z.string().optional(),
            fromAddress: zod_1.z.string().optional(),
            pollingIntervalMinutes: zod_1.z.coerce.number().default(5),
        }).optional(),
    }).optional(),
    session: zod_1.z.object({
        ttlSeconds: zod_1.z.number().default(1800),
        maxHistoryMessages: zod_1.z.number().default(100),
    }),
});
let _config = null;
function loadConfig() {
    if (_config)
        return _config;
    (0, db_1.loadWorkspaceEnv)();
    const raw = {
        env: process.env.NODE_ENV ?? 'development',
        web: {
            port: process.env.PORT ?? '3000',
            corsOrigins: process.env.CORS_ORIGINS?.split(',') ?? ['http://localhost:5173'],
        },
        health: { port: process.env.HEALTH_PORT ?? '3001' },
        redis: { url: process.env.REDIS_URL ?? 'redis://localhost:6379' },
        nats: { servers: (process.env.NATS_SERVERS ?? 'nats://localhost:4222').split(',') },
        auth: {
            issuerUrl: process.env.AUTH_ISSUER_URL ?? 'https://login.microsoftonline.com/common/v2.0',
            audience: process.env.AUTH_AUDIENCE ?? 'api://entclaw',
            clientId: process.env.AUTH_CLIENT_ID,
            clientSecret: process.env.AUTH_CLIENT_SECRET,
            scope: process.env.AUTH_SCOPE,
            callbackUrl: process.env.AUTH_CALLBACK_URL ?? 'http://localhost:3000/api/v1/auth/callback',
            portalCallbackUrl: process.env.PORTAL_AUTH_CALLBACK_URL ?? 'http://localhost:5173/auth/callback',
        },
        services: {
            ingestion: {
                baseUrl: process.env.INGESTION_API_URL ?? 'http://127.0.0.1:8000',
            },
        },
        channels: {
            slack: {
                enabled: process.env.SLACK_ENABLED === 'true',
                botToken: process.env.SLACK_BOT_TOKEN,
                appId: process.env.SLACK_APP_ID,
                signingSecret: process.env.SLACK_SIGNING_SECRET,
            },
            teams: {
                enabled: process.env.TEAMS_ENABLED === 'true',
                botId: process.env.TEAMS_BOT_ID,
                botPassword: process.env.TEAMS_BOT_PASSWORD,
                appId: process.env.TEAMS_APP_ID,
                tenantId: process.env.TEAMS_TENANT_ID,
            },
            email: {
                enabled: process.env.EMAIL_ENABLED === 'true',
                tenantId: process.env.EMAIL_TENANT_ID,
                clientId: process.env.EMAIL_CLIENT_ID,
                clientSecret: process.env.EMAIL_CLIENT_SECRET,
                fromAddress: process.env.EMAIL_FROM_ADDRESS,
                pollingIntervalMinutes: process.env.EMAIL_POLLING_INTERVAL_MINUTES ?? '5',
            },
        },
        session: {
            ttlSeconds: 1800,
            maxHistoryMessages: 100,
        },
    };
    _config = configSchema.parse(raw);
    return _config;
}
//# sourceMappingURL=index.js.map