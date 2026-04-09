/**
 * SLA Engine — tracks per-priority SLA deadlines and fires breach alerts
 */
import type pino from 'pino';
import type { NATSBus } from './nats-bus.js';
import type { Priority } from '@entclaw/types';
export declare class SLAEngine {
    private nats;
    private pagerdutyKey?;
    private pagerdutyServiceId?;
    private timer;
    private log;
    constructor(deps: {
        nats: NATSBus;
        pagerdutyKey?: string;
        pagerdutyServiceId?: string;
        log: pino.Logger;
    });
    computeSLADeadlines(priority: Priority, createdAt: Date): {
        responseBy: Date;
        resolveBy: Date;
    };
    start(intervalMinutes?: number): void;
    stop(): Promise<void>;
    onBreach(sessionId: string, tenantId: string, priority: Priority, breachType: 'response' | 'resolve'): Promise<void>;
    private pageOnCall;
    private checkAll;
}
//# sourceMappingURL=sla-engine.d.ts.map