import type pino from 'pino';
import type { MCPDiscoveredTool, MCPServerConfig } from '@entclaw/types';
export declare class MCPBridge {
    #private;
    private readonly log;
    constructor(log: pino.Logger);
    discoverTools(server: MCPServerConfig): Promise<MCPDiscoveredTool[]>;
    callTool(server: MCPServerConfig, toolName: string, args: Record<string, unknown>): Promise<unknown>;
}
//# sourceMappingURL=mcp-bridge.d.ts.map