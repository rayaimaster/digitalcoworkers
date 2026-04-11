import type pino from 'pino';
import type { IntegrationTarget, NormalizedInfraStatus } from '@entclaw/types';
export declare class InfraTools {
    private readonly log;
    constructor(log: pino.Logger);
    infraStatus(system: string, integration?: IntegrationTarget): Promise<NormalizedInfraStatus>;
    cmdbLookup(params: {
        system?: string;
        ciId?: string;
    }, integration?: IntegrationTarget): Promise<Record<string, unknown>>;
}
//# sourceMappingURL=infra-tools.d.ts.map