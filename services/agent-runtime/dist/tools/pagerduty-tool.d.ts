/**
 * PagerDuty Tool - on-call lookup and incident creation
 */
import type pino from "pino";
interface PDToolDeps {
    pagerdutyKey: string;
    pagerdutyServiceId: string;
    log: pino.Logger;
}
export declare class PagerDutyTool {
    private key;
    private serviceId;
    private log;
    constructor({ pagerdutyKey, pagerdutyServiceId, log }: PDToolDeps);
    onCallLookup(escalationPolicyId?: string): Promise<unknown>;
    createIncident(opts: {
        title: string;
        urgency?: string;
        body?: string;
    }): Promise<unknown>;
}
export {};
//# sourceMappingURL=pagerduty-tool.d.ts.map