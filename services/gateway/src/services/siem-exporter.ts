/**
 * SIEM Exporter — batch exports audit logs to Splunk HEC and/or Azure Sentinel
 */
import type pino from 'pino';
import type { AuditLog } from '@entclaw/types';

interface SIEMConfig {
  splunkUrl?: string; splunkToken?: string;
  sentinelUrl?: string; sentinelKey?: string;
  flushIntervalMs?: number; batchSize?: number;
}

export class SIEMExporter {
  private buffer: AuditLog[] = [];
  private timer: ReturnType<typeof setInterval> | null = null;
  private log: pino.Logger;
  private cfg: SIEMConfig;

  constructor(cfg: SIEMConfig, log: pino.Logger) {
    this.cfg = cfg;
    this.log = log;
    this.timer = setInterval(() => this.flush().catch(e => this.log.error({ e })), cfg.flushIntervalMs ?? 10_000);
    this.log.info({ cfg: { splunkUrl: !!cfg.splunkUrl, sentinelUrl: !!cfg.sentinelUrl } }, 'SIEM exporter initialised');
  }

  async export(event: AuditLog): Promise<void> {
    this.buffer.push(event);
    if (this.buffer.length >= (this.cfg.batchSize ?? 50)) await this.flush();
  }

  async flush(): Promise<void> {
    if (!this.buffer.length) return;
    const batch = this.buffer.splice(0, this.buffer.length);
    const promises: Promise<void>[] = [];
    if (this.cfg.splunkUrl)  promises.push(this.sendToSplunk(batch));
    if (this.cfg.sentinelUrl) promises.push(this.sendToSentinel(batch));
    await Promise.allSettled(promises);
    this.log.debug({ count: batch.length }, '[SIEM] Flushed');
  }

  private async sendToSplunk(batch: AuditLog[]): Promise<void> {
    const body = batch.map(e => ({
      time: new Date(e.createdAt).getTime() / 1000,
      host: 'entclaw-gateway', source: 'entclaw:audit', sourcetype: 'entclaw:json',
      event: { ...e, createdAt: undefined },
    }));
    const res = await fetch(this.cfg.splunkUrl!, {
      method: 'POST',
      headers: { Authorization: `Splunk ${this.cfg.splunkToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`Splunk HEC ${res.status}`);
  }

  private async sendToSentinel(batch: AuditLog[]): Promise<void> {
    const url = `${this.cfg.sentinelUrl!}/api/logs?api-version=2022-12-31`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Log-Type': 'EntClaw_Audit', 'x-ms-date': new Date().toUTCString(), 'Authorization': `SharedKey ${this.cfg.sentinelKey}` },
      body: JSON.stringify(batch.map(e => ({ TimeGenerated: new Date(e.createdAt).toISOString(), ...e }))),
    });
    if (!res.ok) throw new Error(`Sentinel ${res.status}`);
  }

  async stop(): Promise<void> { if (this.timer) clearInterval(this.timer); await this.flush(); this.log.info('SIEM stopped'); }
}
