import type pino from "pino";
export declare class ServiceNowClient {
    #private;
    private readonly instanceUrl;
    private readonly username;
    private readonly password;
    private readonly log;
    constructor(log: pino.Logger, config?: {
        instanceUrl?: string;
        username?: string;
        password?: string;
    });
    isConfigured(): boolean;
    private authHeader;
    private baseUrl;
    ticketCreate(params: {
        caller?: string;
        shortDescription: string;
        description: string;
        priority?: number;
        category?: string;
    }): Promise<{
        id: string;
        sysId: string;
        status: string;
    }>;
    ticketUpdate(sysId: string, updates: {
        state?: string;
        assignedTo?: string;
        notes?: string;
        priority?: number;
    }): Promise<void>;
    ticketSearch(params: {
        query?: string;
        state?: string;
        assignedTo?: string;
        limit?: number;
    }): Promise<Array<{
        sysId: string;
        number: string;
        state: string;
        shortDescription: string;
        priority: string;
    }>>;
    ticketClose(sysId: string, resolutionNote?: string): Promise<void>;
}
export declare class JiraClient {
    private readonly jiraUrl;
    private readonly email;
    private readonly apiToken;
    private readonly log;
    constructor(log: pino.Logger, config?: {
        jiraUrl?: string;
        email?: string;
        apiToken?: string;
    });
    isConfigured(): boolean;
    private authHeader;
    ticketCreate(params: {
        summary: string;
        description: string;
        priority?: number;
        requesterEmail?: string;
        labels?: string[];
    }): Promise<{
        id: string;
        key: string;
        status: string;
    }>;
    ticketUpdate(issueKey: string, updates: {
        status?: string;
        assignee?: string;
        comment?: string;
        priority?: number;
    }): Promise<void>;
    ticketSearch(params: {
        query?: string;
        status?: string;
        limit?: number;
    }): Promise<Array<{
        key: string;
        summary: string;
        status: string;
        priority: string;
    }>>;
    ticketClose(issueKey: string, resolutionNote?: string): Promise<void>;
}
//# sourceMappingURL=itsm-tools.d.ts.map