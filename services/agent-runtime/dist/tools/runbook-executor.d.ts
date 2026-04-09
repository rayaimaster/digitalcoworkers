import type { ToolDefinition } from "@entclaw/types";
export interface RunbookStep {
    id: string;
    description: string;
    action: "shell" | "http" | "approve" | "condition" | "notify";
    config: {
        command?: string;
        url?: string;
        method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
        headers?: Record<string, string>;
        body?: string;
        condition?: string;
        approverRole?: string;
        webhookUrl?: string;
        message?: string;
    };
    continueOnError?: boolean;
    timeoutSeconds?: number;
}
export interface Runbook {
    id: string;
    title: string;
    description: string;
    steps: RunbookStep[];
    requiredRoles?: string[];
    createdBy: string;
    createdAt: Date;
}
export interface RunbookExecutionResult {
    runbookId: string;
    stepResults: StepResult[];
    status: "completed" | "failed" | "pending_approval" | "halted";
    haltedAt?: string;
    ticketId?: string;
}
export interface StepResult {
    stepId: string;
    description: string;
    action: string;
    output?: string;
    error?: string;
    status: "success" | "failure" | "pending" | "skipped";
    executedAt: Date;
}
export declare function resolveApproval(runbookId: string, stepId: string, approved: boolean): Promise<void>;
export declare class RunbookExecutor {
    private natsPublish?;
    private createTicket?;
    constructor(deps?: {
        natsPublish?: (subject: string, data: unknown) => Promise<void>;
        createTicket?: (opts: {
            summary: string;
            priority: number;
            tenantId: string;
            sessionId?: string;
        }) => Promise<string>;
    });
    saveRunbook(runbook: Runbook): Promise<void>;
    getRunbook(id: string): Promise<Runbook | null>;
    deleteRunbook(id: string): Promise<void>;
    execute(runbookId: string, tenantId: string, sessionId?: string, variables?: Record<string, string>): Promise<RunbookExecutionResult>;
    private executeStep;
    private interpolate;
    private logAudit;
}
export declare const runbookToolDefinition: ToolDefinition;
//# sourceMappingURL=runbook-executor.d.ts.map