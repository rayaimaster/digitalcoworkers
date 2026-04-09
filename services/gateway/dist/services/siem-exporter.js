"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.SIEMExporter = void 0;
class SIEMExporter {
    buffer = [];
    timer = null;
    log;
    cfg;
    constructor(cfg, log) {
        this.cfg = cfg;
        this.log = log;
        this.timer = setInterval(() => this.flush().catch(e => this.log.error({ e })), cfg.flushIntervalMs ?? 10_000);
        this.log.info({ cfg: { splunkUrl: !!cfg.splunkUrl, sentinelUrl: !!cfg.sentinelUrl } }, 'SIEM exporter initialised');
    }
    async export(event) {
        this.buffer.push(event);
        if (this.buffer.length >= (this.cfg.batchSize ?? 50))
            await this.flush();
    }
    async flush() {
        if (!this.buffer.length)
            return;
        const batch = this.buffer.splice(0, this.buffer.length);
        const promises = [];
        if (this.cfg.splunkUrl)
            promises.push(this.sendToSplunk(batch));
        if (this.cfg.sentinelUrl)
            promises.push(this.sendToSentinel(batch));
        await Promise.allSettled(promises);
        this.log.debug({ count: batch.length }, '[SIEM] Flushed');
    }
    async sendToSplunk(batch) {
        const body = batch.map(e => ({
            time: new Date(e.createdAt).getTime() / 1000,
            host: 'entclaw-gateway', source: 'entclaw:audit', sourcetype: 'entclaw:json',
            event: { ...e, createdAt: undefined },
        }));
        const res = await fetch(this.cfg.splunkUrl, {
            method: 'POST',
            headers: { Authorization: `Splunk ${this.cfg.splunkToken}`, 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
        });
        if (!res.ok)
            throw new Error(`Splunk HEC ${res.status}`);
    }
    async sendToSentinel(batch) {
        const url = `${this.cfg.sentinelUrl}/api/logs?api-version=2022-12-31`;
        const res = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Log-Type': 'EntClaw_Audit', 'x-ms-date': new Date().toUTCString(), 'Authorization': `SharedKey ${this.cfg.sentinelKey}` },
            body: JSON.stringify(batch.map(e => ({ TimeGenerated: new Date(e.createdAt).toISOString(), ...e }))),
        });
        if (!res.ok)
            throw new Error(`Sentinel ${res.status}`);
    }
    async stop() { if (this.timer)
        clearInterval(this.timer); await this.flush(); this.log.info('SIEM stopped'); }
}
exports.SIEMExporter = SIEMExporter;
//# sourceMappingURL=siem-exporter.js.map