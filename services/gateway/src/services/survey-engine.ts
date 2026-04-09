/**
 * Satisfaction Survey Engine
 *
 * Triggers in-channel surveys N minutes after a session is resolved.
 * Stores responses and feeds negative outcomes back to the KB for review.
 *
 * CSAT is calculated as:
 *   - % of "resolved = true" responses
 *   - average star rating
 */
import type pino from "pino";

// ─── Interfaces ──────────────────────────────────────────────

export interface SurveyQuestions {
  questions: SurveyQuestion[];
}

export interface SurveyQuestion {
  id:       string;
  type:     "yesno" | "stars" | "freetext";
  text:     string;
  optional?: boolean;
}

export interface SurveyResponseInput {
  sessionId: string;
  tenantId:  string;
  resolved:  boolean;
  stars:     number;
  comments?: string;
}

export interface CsatReport {
  tenantId:          string;
  periodDays:        number;
  totalResponses:     number;
  resolvedRate:      number;   // 0–1
  averageStars:      number;  // 1–5
  negativeCount:     number;
  flaggedArticles:   string[];
}

// Default survey questions
const DEFAULT_SURVEY: SurveyQuestions = {
  questions: [
    {
      id:   "resolved",
      type: "yesno",
      text: "Was your issue resolved?",
    },
    {
      id:   "stars",
      type: "stars",
      text: "How would you rate your experience? (1–5 stars)",
    },
    {
      id:   "comments",
      type: "freetext",
      text: "Any additional comments? (optional)",
      optional: true,
    },
  ],
};

// ─── Prisma helper ───────────────────────────────────────────

let _prisma: import("@prisma/client").PrismaClient | null = null;

async function getPrisma(): Promise<import("@prisma/client").PrismaClient> {
  if (!_prisma) {
    const { PrismaClient, loadWorkspaceEnv } = await import("@entclaw/db");
    loadWorkspaceEnv();
    _prisma = new PrismaClient();
  }
  return _prisma;
}

// ─── Channel sender interface ────────────────────────────────

interface ChannelSender {
  sendMessage(sessionId: string, text: string): Promise<void>;
}

// ─── Survey Engine ───────────────────────────────────────────

export class SurveyEngine {
  private readonly log:             pino.Logger;
  private readonly sender:          ChannelSender;
  private readonly delayMinutes:     number;
  private readonly kbFlagArticle?:  (tenantId: string, articleId: string) => Promise<void>;
  private pendingTimers = new Map<string, ReturnType<typeof setTimeout>>();

  constructor(deps: {
    log:             pino.Logger;
    sender:          ChannelSender;
    delayMinutes?:   number;
    kbFlagArticle?:  (tenantId: string, articleId: string) => Promise<void>;
  }) {
    this.log           = deps.log;
    this.sender        = deps.sender;
    this.delayMinutes = deps.delayMinutes ?? Number(process.env["SURVEY_DELAY_MINUTES"] ?? 5);
    this.kbFlagArticle = deps.kbFlagArticle;
  }

  // ── Survey dispatch ───────────────────────────────────────

  /**
   * Called when a session transitions to "resolved".
   * Schedules a survey to be sent after delayMinutes.
   */
  scheduleSurvey(sessionId: string, tenantId: string, threadId: string): void {
    const existing = this.pendingTimers.get(sessionId);
    if (existing) clearTimeout(existing);

    const ms = this.delayMinutes * 60 * 1000;
    const timer = setTimeout(async () => {
      this.pendingTimers.delete(sessionId);
      try {
        const body = this.renderSurveyMessage(DEFAULT_SURVEY);
        await this.sender.sendMessage(sessionId, body);
        this.log.info({ sessionId }, "Survey dispatched");
      } catch (err) {
        this.log.error({ err, sessionId }, "Failed to dispatch survey");
      }
    }, ms);

    this.pendingTimers.set(sessionId, timer);
    this.log.debug({ sessionId, delayMinutes: this.delayMinutes }, "Survey scheduled");
  }

  /**
   * Cancel a pending survey (e.g., if session reopens).
   */
  cancelSurvey(sessionId: string): void {
    const timer = this.pendingTimers.get(sessionId);
    if (timer) {
      clearTimeout(timer);
      this.pendingTimers.delete(sessionId);
    }
  }

  // ── Response handling ─────────────────────────────────────

  async recordResponse(input: SurveyResponseInput): Promise<void> {
    const prisma = await getPrisma();

    const record = await prisma.surveyResponse.create({
      data: {
        session_id: input.sessionId,
        tenant_id:  input.tenantId,
        resolved:   input.resolved,
        stars:      Math.min(5, Math.max(1, input.stars)),
        comments:   input.comments ?? null,
      },
    });

    this.log.info(
      { sessionId: input.sessionId, resolved: input.resolved, stars: input.stars },
      "Survey response recorded",
    );

    // Feed negative outcomes back to KB
    if (!input.resolved && this.kbFlagArticle) {
      await this.flagKbForSession(input.sessionId, input.tenantId);
    }
  }

  private async flagKbForSession(sessionId: string, tenantId: string): Promise<void> {
    if (!this.kbFlagArticle) return;

    const prisma = await getPrisma();
    const session = await prisma.session.findUnique({
      where:   { id: sessionId },
      include: { messages: { orderBy: { createdAt: "desc" }, take: 10 } },
    });

    if (!session) return;

    // Find the most recent KB article that was used in this session
    const kbToolCalls = await prisma.toolCall.findMany({
      where:  { sessionId, toolName: "kb_search" },
      orderBy: { calledAt: "desc" },
      take:   1,
    });

    for (const tc of kbToolCalls) {
      const params = tc.inputParams as Record<string, string>;
      const query  = params["query"] ?? "";
      if (query) {
        try {
          await this.kbFlagArticle(tenantId, query);
          this.log.info({ sessionId, query }, "KB article flagged for review");
        } catch (err) {
          this.log.warn({ err, sessionId }, "Failed to flag KB article");
        }
      }
    }
  }

  // ── CSAT Reporting ─────────────────────────────────────────

  async getCsatReport(tenantId: string, periodDays = 30): Promise<CsatReport> {
    const prisma   = await getPrisma();
    const since     = new Date();
    since.setDate(since.getDate() - periodDays);

    const responses = await prisma.surveyResponse.findMany({
      where: { tenant_id: tenantId, created_at: { gte: since } },
    });

    const totalResponses = responses.length;
    if (totalResponses === 0) {
      return {
        tenantId, periodDays, totalResponses: 0,
        resolvedRate: 0, averageStars: 0, negativeCount: 0, flaggedArticles: [],
      };
    }

    const resolvedCount = responses.filter((r) => r.resolved).length;
    const totalStars    = responses.reduce((s, r) => s + r.stars, 0);
    const negativeCount = responses.filter((r) => !r.resolved).length;

    // Collect flagged article queries
    const flaggedSet = new Set<string>();
    for (const r of responses) {
      if (!r.resolved && r.comments) {
        // Simple heuristic: flag any KB-related keywords in comments
        const kbTerms = ["article", "knowledge base", "kb", "documentation", "guide"];
        for (const term of kbTerms) {
          if (r.comments.toLowerCase().includes(term)) {
            flaggedSet.add(term);
          }
        }
      }
    }

    return {
      tenantId,
      periodDays,
      totalResponses,
      resolvedRate:    resolvedCount / totalResponses,
      averageStars:    totalStars / totalResponses,
      negativeCount,
      flaggedArticles: Array.from(flaggedSet),
    };
  }

  // ── Rendering ─────────────────────────────────────────────

  private renderSurveyMessage(survey: SurveyQuestions): string {
    const lines = ["📋 *Post-Resolution Survey*\n", "We'd love your feedback!\n"];
    for (const q of survey.questions) {
      if (q.type === "yesno") {
        lines.push(`*${q.text}*\nPlease reply: yes / no\n`);
      } else if (q.type === "stars") {
        lines.push(`*${q.text}*\nPlease reply with a number 1–5 (★)\n`);
      } else if (q.type === "freetext") {
        lines.push(`*${q.text}*\nPlease reply with your comments\n`);
      }
    }
    return lines.join("\n");
  }

  getSurveyQuestions(): SurveyQuestions {
    return DEFAULT_SURVEY;
  }
}
