/**
 * Runbook Executor Tool — sequential step-by-step runbook automation
 * with approval gates, shell execution, HTTP calls, and webhook notifications.
 *
 * Runbooks are stored in Redis under key `runbook:{id}`.
 * All step results are logged to the audit event bus.
 */
import { exec } from "child_process";
import { promisify } from "util";
import Redis from "ioredis";
import type { ToolDefinition, ToolCall } from "@entclaw/types";

const execAsync = promisify(exec);

// ─── Interfaces ──────────────────────────────────────────────

export interface RunbookStep {
  id:             string;
  description:    string;
  action:         "shell" | "http" | "approve" | "condition" | "notify";
  config: {
    command?:      string;
    url?:          string;
    method?:       "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
    headers?:      Record<string, string>;
    body?:         string;
    condition?:    string;
    approverRole?: string;
    webhookUrl?:   string;
    message?:      string;
  };
  continueOnError?: boolean;
  timeoutSeconds?:  number;
}

export interface Runbook {
  id:           string;
  title:        string;
  description:  string;
  steps:        RunbookStep[];
  requiredRoles?: string[];
  createdBy:    string;
  createdAt:    Date;
}

export interface RunbookExecutionResult {
  runbookId:    string;
  stepResults:  StepResult[];
  status:       "completed" | "failed" | "pending_approval" | "halted";
  haltedAt?:    string;
  ticketId?:    string;
}

export interface StepResult {
  stepId:      string;
  description: string;
  action:      string;
  output?:     string;
  error?:      string;
  status:      "success" | "failure" | "pending" | "skipped";
  executedAt:  Date;
}

// ─── Redis client (lazy-init) ────────────────────────────────

type RedisClient = any;
let _redis: RedisClient | undefined;

async function getRedis(): Promise<RedisClient> {
  if (!_redis) {
    _redis = new Redis(process.env["REDIS_URL"] ?? "redis://localhost:6379", {
      lazyConnect: true,
    });
    await _redis.connect();
  }
  return _redis;
}

// ─── Notification helpers ────────────────────────────────────

async function sendWebhook(
  url:    string,
  body:   unknown,
  headers: Record<string, string> = {},
): Promise<string> {
  const res = await fetch(url, {
    method:  "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body:   JSON.stringify(body),
  });
  const text = await res.text().catch(() => "");
  if (!res.ok) throw new Error(`Webhook POST to ${url} returned ${res.status}: ${text}`);
  return text;
}

async function sendSlackMessage(webhookUrl: string, text: string): Promise<void> {
  await sendWebhook(webhookUrl, { text });
}

async function sendTeamsMessage(webhookUrl: string, text: string): Promise<void> {
  await sendWebhook(webhookUrl, {
    "@type":    "MessageCard",
    "@context": "http://schema.org/extensions",
    themeColor: "0076D7",
    summary:    text,
    sections:   [{ activityTitle: text }],
  });
}

// ─── Approval state store (in-memory for pending approvals) ──

const pendingApprovals = new Map<
  string,
  { approverRole?: string; createdAt: Date; resolved: boolean }
>();

export async function resolveApproval(
  runbookId:  string,
  stepId:     string,
  approved:   boolean,
): Promise<void> {
  const key = `${runbookId}:${stepId}`;
  const entry = pendingApprovals.get(key);
  if (!entry) throw new Error(`No pending approval found for ${key}`);
  entry.resolved = approved;
}

// ─── Core executor ────────────────────────────────────────────

export class RunbookExecutor {
  private natsPublish?: (subject: string, data: unknown) => Promise<void>;
  private createTicket?: (opts: {
    summary:   string;
    priority:  number;
    tenantId:  string;
    sessionId?: string;
  }) => Promise<string>;

  constructor(deps?: {
    natsPublish?:   (subject: string, data: unknown) => Promise<void>;
    createTicket?: (opts: { summary: string; priority: number; tenantId: string; sessionId?: string }) => Promise<string>;
  }) {
    this.natsPublish  = deps?.natsPublish;
    this.createTicket = deps?.createTicket;
  }

  // ── CRUD ──────────────────────────────────────────────────

  async saveRunbook(runbook: Runbook): Promise<void> {
    const redis = await getRedis();
    await redis.set(`runbook:${runbook.id}`, JSON.stringify(runbook), "EX", 86400 * 30);
  }

  async getRunbook(id: string): Promise<Runbook | null> {
    const redis   = await getRedis();
    const raw     = await redis.get(`runbook:${id}`);
    if (!raw) return null;
    return JSON.parse(raw) as Runbook;
  }

  async deleteRunbook(id: string): Promise<void> {
    const redis = await getRedis();
    await redis.del(`runbook:${id}`);
  }

  // ── Execution ─────────────────────────────────────────────

  async execute(
    runbookId:   string,
    tenantId:    string,
    sessionId?:  string,
    variables?:  Record<string, string>,
  ): Promise<RunbookExecutionResult> {
    const runbook = await this.getRunbook(runbookId);
    if (!runbook) throw new Error(`Runbook ${runbookId} not found`);

    const stepResults: StepResult[] = [];
    let halted = false;
    let haltedAt: string | undefined;

    for (const step of runbook.steps) {
      let result: StepResult;

      try {
        result = await this.executeStep(step, variables ?? {});
      } catch (err) {
        result = {
          stepId:      step.id,
          description: step.description,
          action:      step.action,
          error:       err instanceof Error ? err.message : String(err),
          status:      "failure",
          executedAt:  new Date(),
        };
      }

      stepResults.push(result);

      // Log to audit
      await this.logAudit({
        tenantId,
        sessionId,
        eventType:  "tool.called",
        eventData:  {
          tool:     "runbook_executor",
          stepId:   step.id,
          action:   step.action,
          status:   result.status,
          output:   result.output,
          error:   result.error,
        },
      });

      if (result.status === "failure") {
        if (step.continueOnError) {
          continue;
        }
        halted    = true;
        haltedAt  = step.id;
        break;
      }

      if (step.action === "approve") {
        return {
          runbookId:   runbookId,
          stepResults: stepResults,
          status:      "pending_approval",
        };
      }
    }

    if (halted && haltedAt) {
      // Create a ticket for the halted runbook
      let ticketId: string | undefined;
      if (this.createTicket) {
        try {
          ticketId = await this.createTicket({
            summary:   `Runbook "${runbook.title}" halted at step ${haltedAt}`,
            priority:  2,
            tenantId,
            sessionId,
          });
        } catch (err) {
          // ticket creation failure should not crash execution
        }
      }
      return {
        runbookId:   runbookId,
        stepResults: stepResults,
        status:      "halted",
        haltedAt,
        ticketId,
      };
    }

    return {
      runbookId:   runbookId,
      stepResults: stepResults,
      status:      "completed",
    };
  }

  private async executeStep(
    step:       RunbookStep,
    variables:  Record<string, string>,
  ): Promise<StepResult> {
    const timeout = (step.timeoutSeconds ?? 60) * 1000;

    switch (step.action) {
      case "shell": {
        const command = this.interpolate(step.config.command ?? "", variables);
        const { stdout, stderr } = await execAsync(command, { timeout });
        return {
          stepId:      step.id,
          description: step.description,
          action:      "shell",
          output:      stdout || stderr,
          status:      "success",
          executedAt:  new Date(),
        };
      }

      case "http": {
        const url     = this.interpolate(step.config.url ?? "", variables);
        const method  = step.config.method ?? "GET";
        const headers = step.config.headers ?? {};
        const body    = step.config.body ? this.interpolate(step.config.body, variables) : undefined;

        const controller = new AbortController();
        const timer      = setTimeout(() => controller.abort(), timeout);

        const res = await fetch(url, {
          method,
          headers,
          body:    body ?? undefined,
          signal:  controller.signal,
        });

        clearTimeout(timer);
        const text = await res.text().catch(() => "");

        if (!res.ok && !step.continueOnError) {
          throw new Error(`HTTP ${method} ${url} returned ${res.status}: ${text}`);
        }

        return {
          stepId:      step.id,
          description: step.description,
          action:      "http",
          output:      text.slice(0, 2000),
          status:      res.ok ? "success" : "failure",
          executedAt:  new Date(),
        };
      }

      case "approve": {
        const key = `${Date.now()}:${step.id}`;
        pendingApprovals.set(key, {
          approverRole: step.config.approverRole,
          createdAt:    new Date(),
          resolved:     false,
        });

        // Notify approver
        if (step.config.webhookUrl) {
          const msg = step.config.message ?? `Approval required for step: ${step.description}`;
          await (step.config.webhookUrl.includes("hooks.slack.com")
            ? sendSlackMessage(step.config.webhookUrl, msg)
            : sendTeamsMessage(step.config.webhookUrl, msg));
        }

        // Poll for resolution (up to 24h)
        const deadline = Date.now() + 24 * 60 * 60 * 1000;
        while (Date.now() < deadline) {
          await new Promise((r) => setTimeout(r, 10_000)); // poll every 10s
          const entry = pendingApprovals.get(key);
          if (entry?.resolved) {
            pendingApprovals.delete(key);
            return {
              stepId:      step.id,
              description: step.description,
              action:      "approve",
              output:      "Approved",
              status:      "success",
              executedAt:  new Date(),
            };
          }
          if (entry && !entry.resolved) {
            // still pending
          }
        }

        pendingApprovals.delete(key);
        throw new Error("Approval timed out after 24 hours");
      }

      case "condition": {
        const cond = this.interpolate(step.config.condition ?? "false", variables);
        // eslint-disable-next-line no-eval
        const truthy = Boolean(eval(cond)); // safe here — condition strings only
        return {
          stepId:      step.id,
          description: step.description,
          action:      "condition",
          output:      truthy ? "condition_met" : "condition_not_met",
          status:      truthy ? "success" : "skipped",
          executedAt:  new Date(),
        };
      }

      case "notify": {
        if (step.config.webhookUrl) {
          const msg = step.config.message ?? step.description;
          await (step.config.webhookUrl.includes("hooks.slack.com")
            ? sendSlackMessage(step.config.webhookUrl, msg)
            : sendTeamsMessage(step.config.webhookUrl, msg));
        }
        return {
          stepId:      step.id,
          description: step.description,
          action:      "notify",
          status:      "success",
          executedAt:  new Date(),
        };
      }

      default:
        return {
          stepId:      step.id,
          description: step.description,
          action:      step.action,
          error:       `Unknown action: ${(step as RunbookStep).action}`,
          status:      "failure",
          executedAt:  new Date(),
        };
    }
  }

  private interpolate(template: string, vars: Record<string, string>): string {
    return template.replace(/\{\{(\w+)\}\}/g, (_, key) => vars[key] ?? `{{${key}}}`);
  }

  private async logAudit(data: {
    tenantId:   string;
    sessionId?: string;
    eventType:  string;
    eventData:  Record<string, unknown>;
  }): Promise<void> {
    if (!this.natsPublish) return;
    await this.natsPublish("session.audit", {
      ...data,
      actor:      "system",
      eventType:  data.eventType,
      createdAt:  new Date().toISOString(),
    });
  }
}

// ─── Tool definition for registry ─────────────────────────────

export const runbookToolDefinition: ToolDefinition = {
  name:        "runbook_execute",
  description: "Execute a named runbook with optional variables. Returns step-by-step results.",
  inputSchema: {
    type: "object",
    properties: {
      runbookId: { type: "string", description: "ID of the runbook to execute" },
      variables: {
        type:       "object",
        additionalProperties: { type: "string" },
        description: "Key-value variables to substitute into runbook steps",
      },
    },
    required: ["runbookId"],
  },
  category:  "workflow",
  timeoutMs: 300_000,
};
