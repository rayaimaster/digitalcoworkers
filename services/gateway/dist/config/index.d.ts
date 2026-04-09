/**
 * Configuration loader — reads from env vars, validates with Zod
 */
import { z } from 'zod';
declare const configSchema: z.ZodObject<{
    env: z.ZodDefault<z.ZodEnum<["development", "production", "test"]>>;
    web: z.ZodObject<{
        port: z.ZodDefault<z.ZodNumber>;
        host: z.ZodDefault<z.ZodString>;
        corsOrigins: z.ZodDefault<z.ZodArray<z.ZodString, "many">>;
    }, "strip", z.ZodTypeAny, {
        port: number;
        host: string;
        corsOrigins: string[];
    }, {
        port?: number | undefined;
        host?: string | undefined;
        corsOrigins?: string[] | undefined;
    }>;
    health: z.ZodObject<{
        port: z.ZodDefault<z.ZodNumber>;
    }, "strip", z.ZodTypeAny, {
        port: number;
    }, {
        port?: number | undefined;
    }>;
    redis: z.ZodObject<{
        url: z.ZodDefault<z.ZodString>;
    }, "strip", z.ZodTypeAny, {
        url: string;
    }, {
        url?: string | undefined;
    }>;
    nats: z.ZodObject<{
        servers: z.ZodDefault<z.ZodArray<z.ZodString, "many">>;
    }, "strip", z.ZodTypeAny, {
        servers: string[];
    }, {
        servers?: string[] | undefined;
    }>;
    auth: z.ZodObject<{
        issuerUrl: z.ZodString;
        audience: z.ZodString;
        clientId: z.ZodOptional<z.ZodString>;
        clientSecret: z.ZodOptional<z.ZodString>;
        scope: z.ZodOptional<z.ZodString>;
        callbackUrl: z.ZodOptional<z.ZodString>;
        portalCallbackUrl: z.ZodOptional<z.ZodString>;
    }, "strip", z.ZodTypeAny, {
        issuerUrl: string;
        audience: string;
        scope?: string | undefined;
        clientId?: string | undefined;
        clientSecret?: string | undefined;
        callbackUrl?: string | undefined;
        portalCallbackUrl?: string | undefined;
    }, {
        issuerUrl: string;
        audience: string;
        scope?: string | undefined;
        clientId?: string | undefined;
        clientSecret?: string | undefined;
        callbackUrl?: string | undefined;
        portalCallbackUrl?: string | undefined;
    }>;
    services: z.ZodObject<{
        ingestion: z.ZodObject<{
            baseUrl: z.ZodDefault<z.ZodString>;
        }, "strip", z.ZodTypeAny, {
            baseUrl: string;
        }, {
            baseUrl?: string | undefined;
        }>;
    }, "strip", z.ZodTypeAny, {
        ingestion: {
            baseUrl: string;
        };
    }, {
        ingestion: {
            baseUrl?: string | undefined;
        };
    }>;
    channels: z.ZodOptional<z.ZodObject<{
        slack: z.ZodOptional<z.ZodObject<{
            enabled: z.ZodDefault<z.ZodBoolean>;
            botToken: z.ZodOptional<z.ZodString>;
            appId: z.ZodOptional<z.ZodString>;
            signingSecret: z.ZodOptional<z.ZodString>;
        }, "strip", z.ZodTypeAny, {
            enabled: boolean;
            botToken?: string | undefined;
            appId?: string | undefined;
            signingSecret?: string | undefined;
        }, {
            enabled?: boolean | undefined;
            botToken?: string | undefined;
            appId?: string | undefined;
            signingSecret?: string | undefined;
        }>>;
        teams: z.ZodOptional<z.ZodObject<{
            enabled: z.ZodDefault<z.ZodBoolean>;
            botId: z.ZodOptional<z.ZodString>;
            botPassword: z.ZodOptional<z.ZodString>;
            appId: z.ZodOptional<z.ZodString>;
            tenantId: z.ZodOptional<z.ZodString>;
        }, "strip", z.ZodTypeAny, {
            enabled: boolean;
            tenantId?: string | undefined;
            appId?: string | undefined;
            botId?: string | undefined;
            botPassword?: string | undefined;
        }, {
            tenantId?: string | undefined;
            enabled?: boolean | undefined;
            appId?: string | undefined;
            botId?: string | undefined;
            botPassword?: string | undefined;
        }>>;
        email: z.ZodOptional<z.ZodObject<{
            enabled: z.ZodDefault<z.ZodBoolean>;
            tenantId: z.ZodOptional<z.ZodString>;
            clientId: z.ZodOptional<z.ZodString>;
            clientSecret: z.ZodOptional<z.ZodString>;
            fromAddress: z.ZodOptional<z.ZodString>;
            pollingIntervalMinutes: z.ZodDefault<z.ZodNumber>;
        }, "strip", z.ZodTypeAny, {
            enabled: boolean;
            pollingIntervalMinutes: number;
            tenantId?: string | undefined;
            clientId?: string | undefined;
            clientSecret?: string | undefined;
            fromAddress?: string | undefined;
        }, {
            tenantId?: string | undefined;
            enabled?: boolean | undefined;
            clientId?: string | undefined;
            clientSecret?: string | undefined;
            fromAddress?: string | undefined;
            pollingIntervalMinutes?: number | undefined;
        }>>;
    }, "strip", z.ZodTypeAny, {
        teams?: {
            enabled: boolean;
            tenantId?: string | undefined;
            appId?: string | undefined;
            botId?: string | undefined;
            botPassword?: string | undefined;
        } | undefined;
        slack?: {
            enabled: boolean;
            botToken?: string | undefined;
            appId?: string | undefined;
            signingSecret?: string | undefined;
        } | undefined;
        email?: {
            enabled: boolean;
            pollingIntervalMinutes: number;
            tenantId?: string | undefined;
            clientId?: string | undefined;
            clientSecret?: string | undefined;
            fromAddress?: string | undefined;
        } | undefined;
    }, {
        teams?: {
            tenantId?: string | undefined;
            enabled?: boolean | undefined;
            appId?: string | undefined;
            botId?: string | undefined;
            botPassword?: string | undefined;
        } | undefined;
        slack?: {
            enabled?: boolean | undefined;
            botToken?: string | undefined;
            appId?: string | undefined;
            signingSecret?: string | undefined;
        } | undefined;
        email?: {
            tenantId?: string | undefined;
            enabled?: boolean | undefined;
            clientId?: string | undefined;
            clientSecret?: string | undefined;
            fromAddress?: string | undefined;
            pollingIntervalMinutes?: number | undefined;
        } | undefined;
    }>>;
    session: z.ZodObject<{
        ttlSeconds: z.ZodDefault<z.ZodNumber>;
        maxHistoryMessages: z.ZodDefault<z.ZodNumber>;
    }, "strip", z.ZodTypeAny, {
        ttlSeconds: number;
        maxHistoryMessages: number;
    }, {
        ttlSeconds?: number | undefined;
        maxHistoryMessages?: number | undefined;
    }>;
}, "strip", z.ZodTypeAny, {
    web: {
        port: number;
        host: string;
        corsOrigins: string[];
    };
    session: {
        ttlSeconds: number;
        maxHistoryMessages: number;
    };
    env: "development" | "production" | "test";
    health: {
        port: number;
    };
    redis: {
        url: string;
    };
    nats: {
        servers: string[];
    };
    auth: {
        issuerUrl: string;
        audience: string;
        scope?: string | undefined;
        clientId?: string | undefined;
        clientSecret?: string | undefined;
        callbackUrl?: string | undefined;
        portalCallbackUrl?: string | undefined;
    };
    services: {
        ingestion: {
            baseUrl: string;
        };
    };
    channels?: {
        teams?: {
            enabled: boolean;
            tenantId?: string | undefined;
            appId?: string | undefined;
            botId?: string | undefined;
            botPassword?: string | undefined;
        } | undefined;
        slack?: {
            enabled: boolean;
            botToken?: string | undefined;
            appId?: string | undefined;
            signingSecret?: string | undefined;
        } | undefined;
        email?: {
            enabled: boolean;
            pollingIntervalMinutes: number;
            tenantId?: string | undefined;
            clientId?: string | undefined;
            clientSecret?: string | undefined;
            fromAddress?: string | undefined;
        } | undefined;
    } | undefined;
}, {
    web: {
        port?: number | undefined;
        host?: string | undefined;
        corsOrigins?: string[] | undefined;
    };
    session: {
        ttlSeconds?: number | undefined;
        maxHistoryMessages?: number | undefined;
    };
    health: {
        port?: number | undefined;
    };
    redis: {
        url?: string | undefined;
    };
    nats: {
        servers?: string[] | undefined;
    };
    auth: {
        issuerUrl: string;
        audience: string;
        scope?: string | undefined;
        clientId?: string | undefined;
        clientSecret?: string | undefined;
        callbackUrl?: string | undefined;
        portalCallbackUrl?: string | undefined;
    };
    services: {
        ingestion: {
            baseUrl?: string | undefined;
        };
    };
    env?: "development" | "production" | "test" | undefined;
    channels?: {
        teams?: {
            tenantId?: string | undefined;
            enabled?: boolean | undefined;
            appId?: string | undefined;
            botId?: string | undefined;
            botPassword?: string | undefined;
        } | undefined;
        slack?: {
            enabled?: boolean | undefined;
            botToken?: string | undefined;
            appId?: string | undefined;
            signingSecret?: string | undefined;
        } | undefined;
        email?: {
            tenantId?: string | undefined;
            enabled?: boolean | undefined;
            clientId?: string | undefined;
            clientSecret?: string | undefined;
            fromAddress?: string | undefined;
            pollingIntervalMinutes?: number | undefined;
        } | undefined;
    } | undefined;
}>;
export type Config = z.infer<typeof configSchema>;
export declare function loadConfig(): Config;
export {};
//# sourceMappingURL=index.d.ts.map