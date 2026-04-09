import type pino from 'pino';
import type { ManagedToolCatalogItem } from '@entclaw/types';
export declare class ToolCatalogStore {
    private redis;
    private log;
    constructor(deps: {
        redisUrl: string;
        log: pino.Logger;
    });
    connect(): Promise<void>;
    disconnect(): Promise<void>;
    getAll(tenantId: string): Promise<ManagedToolCatalogItem[]>;
    private key;
}
//# sourceMappingURL=tool-catalog-store.d.ts.map