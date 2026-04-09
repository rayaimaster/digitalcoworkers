"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.SLAEngine = void 0;
const SLA_TABLE = {
    1: { responseMinutes: 15, resolveHours: 4 },
    2: { responseMinutes: 60, resolveHours: 8 },
    3: { responseMinutes: 240, resolveHours: 24 },
    4: { responseMinutes: 1440, resolveHours: 72 },
};
class SLAEngine {
    nats;
    pagerdutyKey;
    pagerdutyServiceId;
    timer = null;
    log;
    constructor(deps) {
        this.nats = deps.nats;
        this.pagerdutyKey = deps.pagerdutyKey;
        this.pagerdutyServiceId = deps.pagerdutyServiceId;
        this.log = deps.log;
    }
    computeSLADeadlines(priority, createdAt) {
        const s = SLA_TABLE[priority];
        return {
            responseBy: new Date(createdAt.getTime() + s.responseMinutes * 60_000),
            resolveBy: new Date(createdAt.getTime() + s.resolveHours * 3_600_000),
        };
    }
    start(intervalMinutes = 5) {
        this.timer = setInterval(() => { this.checkAll().catch(e => this.log.error({ e }, 'SLA check failed')); }, intervalMinutes * 60_000);
        this.log.info({ intervalMinutes }, 'SLA engine started');
    }
    async stop() { if (this.timer)
        clearInterval(this.timer); this.log.info('SLA engine stopped'); }
    async onBreach(sessionId, tenantId, priority, breachType) {
        this.log.warn({ sessionId, priority, breachType }, '[SLA] BREACHED');
        await this.nats.publish('sla.breached', { sessionId, tenantId, priority, breachType, timestamp: new Date() });
        if ((priority === 1 || priority === 2) && this.pagerdutyKey) {
            await this.pageOnCall(sessionId, tenantId, priority, breachType);
        }
    }
    async pageOnCall(sessionId, tenantId, priority, breachType) {
        try {
            await fetch('https://events.pagerduty.com/v2/enqueue', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    routing_key: this.pagerdutyKey,
                    event_action: 'trigger',
                    service_key: this.pagerdutyServiceId,
                    payload: {
                        summary: `EntClaw SLA BREACH [P${priority}]: ${breachType} SLA breached for session ${sessionId}`,
                        urgency: priority === 1 ? 'high' : 'low',
                        source: 'entclaw-sla',
                        custom_details: { sessionId, tenantId, breachType },
                    },
                }),
            });
            this.log.info({ sessionId }, '[SLA] PagerDuty alert sent');
        }
        catch (err) {
            this.log.error({ err }, '[SLA] PagerDuty alert failed');
        }
    }
    async checkAll() {
        // In production: query sessions where state not in (resolved/closed) and sla_breached=false
        this.log.debug('[SLA] Running periodic check');
    }
}
exports.SLAEngine = SLAEngine;
//# sourceMappingURL=sla-engine.js.map