import type pino from 'pino';
import type { MCPDiscoveredTool, MCPServerConfig } from '@entclaw/types';
export declare class MCPAdminService {
    #private;
    private readonly log;
    constructor(log: pino.Logger);
    discoverTools(server: MCPServerConfig): Promise<MCPDiscoveredTool[]>;
}
//# sourceMappingURL=mcp-admin-service.d.ts.map