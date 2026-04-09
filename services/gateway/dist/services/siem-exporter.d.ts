/**
 * SIEM Exporter — batch exports audit logs to Splunk HEC and/or Azure Sentinel
 */
import type pino from 'pino';
import type { AuditLog } from '@entclaw/types';
interface SIEMConfig {
    splunkUrl?: string;
    splunkToken?: string;
    sentinelUrl?: string;
    sentinelKey?: string;
    flushIntervalMs?: number;
    batchSize?: number;
}
export declare class SIEMExporter {
    private buffer;
    private timer;
    private log;
    private cfg;
    constructor(cfg: SIEMConfig, log: pino.Logger);
    export(event: AuditLog): Promise<void>;
    flush(): Promise<void>;
    private sendToSplunk;
    private sendToSentinel;
    stop(): Promise<void>;
}
export {};
//# sourceMappingURL=siem-exporter.d.ts.map