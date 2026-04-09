"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.SurveyEngine = void 0;
// Default survey questions
const DEFAULT_SURVEY = {
    questions: [
        {
            id: "resolved",
            type: "yesno",
            text: "Was your issue resolved?",
        },
        {
            id: "stars",
            type: "stars",
            text: "How would you rate your experience? (1–5 stars)",
        },
        {
            id: "comments",
            type: "freetext",
            text: "Any additional comments? (optional)",
            optional: true,
        },
    ],
};
// ─── Prisma helper ───────────────────────────────────────────
let _prisma = null;
async function getPrisma() {
    if (!_prisma) {
        const { PrismaClient } = await import("@entclaw/db");
        _prisma = new PrismaClient();
    }
    return _prisma;
}
// ─── Survey Engine ───────────────────────────────────────────
class SurveyEngine {
    log;
    sender;
    delayMinutes;
    kbFlagArticle;
    pendingTimers = new Map();
    constructor(deps) {
        this.log = deps.log;
        this.sender = deps.sender;
        this.delayMinutes = deps.delayMinutes ?? Number(process.env["SURVEY_DELAY_MINUTES"] ?? 5);
        this.kbFlagArticle = deps.kbFlagArticle;
    }
    // ── Survey dispatch ───────────────────────────────────────
    /**
     * Called when a session transitions to "resolved".
     * Schedules a survey to be sent after delayMinutes.
     */
    scheduleSurvey(sessionId, tenantId, threadId) {
        const existing = this.pendingTimers.get(sessionId);
        if (existing)
            clearTimeout(existing);
        const ms = this.delayMinutes * 60 * 1000;
        const timer = setTimeout(async () => {
            this.pendingTimers.delete(sessionId);
            try {
                const body = this.renderSurveyMessage(DEFAULT_SURVEY);
                await this.sender.sendMessage(sessionId, body);
                this.log.info({ sessionId }, "Survey dispatched");
            }
            catch (err) {
                this.log.error({ err, sessionId }, "Failed to dispatch survey");
            }
        }, ms);
        this.pendingTimers.set(sessionId, timer);
        this.log.debug({ sessionId, delayMinutes: this.delayMinutes }, "Survey scheduled");
    }
    /**
     * Cancel a pending survey (e.g., if session reopens).
     */
    cancelSurvey(sessionId) {
        const timer = this.pendingTimers.get(sessionId);
        if (timer) {
            clearTimeout(timer);
            this.pendingTimers.delete(sessionId);
        }
    }
    // ── Response handling ─────────────────────────────────────
    async recordResponse(input) {
        const prisma = await getPrisma();
        const record = await prisma.surveyResponse.create({
            data: {
                session_id: input.sessionId,
                tenant_id: input.tenantId,
                resolved: input.resolved,
                stars: Math.min(5, Math.max(1, input.stars)),
                comments: input.comments ?? null,
            },
        });
        this.log.info({ sessionId: input.sessionId, resolved: input.resolved, stars: input.stars }, "Survey response recorded");
        // Feed negative outcomes back to KB
        if (!input.resolved && this.kbFlagArticle) {
            await this.flagKbForSession(input.sessionId, input.tenantId);
        }
    }
    async flagKbForSession(sessionId, tenantId) {
        if (!this.kbFlagArticle)
            return;
        const prisma = await getPrisma();
        const session = await prisma.session.findUnique({
            where: { id: sessionId },
            include: { messages: { orderBy: { createdAt: "desc" }, take: 10 } },
        });
        if (!session)
            return;
        // Find the most recent KB article that was used in this session
        const kbToolCalls = await prisma.toolCall.findMany({
            where: { sessionId, toolName: "kb_search" },
            orderBy: { calledAt: "desc" },
            take: 1,
        });
        for (const tc of kbToolCalls) {
            const params = tc.inputParams;
            const query = params["query"] ?? "";
            if (query) {
                try {
                    await this.kbFlagArticle(tenantId, query);
                    this.log.info({ sessionId, query }, "KB article flagged for review");
                }
                catch (err) {
                    this.log.warn({ err, sessionId }, "Failed to flag KB article");
                }
            }
        }
    }
    // ── CSAT Reporting ─────────────────────────────────────────
    async getCsatReport(tenantId, periodDays = 30) {
        const prisma = await getPrisma();
        const since = new Date();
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
        const totalStars = responses.reduce((s, r) => s + r.stars, 0);
        const negativeCount = responses.filter((r) => !r.resolved).length;
        // Collect flagged article queries
        const flaggedSet = new Set();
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
            resolvedRate: resolvedCount / totalResponses,
            averageStars: totalStars / totalResponses,
            negativeCount,
            flaggedArticles: Array.from(flaggedSet),
        };
    }
    // ── Rendering ─────────────────────────────────────────────
    renderSurveyMessage(survey) {
        const lines = ["📋 *Post-Resolution Survey*\n", "We'd love your feedback!\n"];
        for (const q of survey.questions) {
            if (q.type === "yesno") {
                lines.push(`*${q.text}*\nPlease reply: yes / no\n`);
            }
            else if (q.type === "stars") {
                lines.push(`*${q.text}*\nPlease reply with a number 1–5 (★)\n`);
            }
            else if (q.type === "freetext") {
                lines.push(`*${q.text}*\nPlease reply with your comments\n`);
            }
        }
        return lines.join("\n");
    }
    getSurveyQuestions() {
        return DEFAULT_SURVEY;
    }
}
exports.SurveyEngine = SurveyEngine;
//# sourceMappingURL=survey-engine.js.map