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
export interface SurveyQuestions {
    questions: SurveyQuestion[];
}
export interface SurveyQuestion {
    id: string;
    type: "yesno" | "stars" | "freetext";
    text: string;
    optional?: boolean;
}
export interface SurveyResponseInput {
    sessionId: string;
    tenantId: string;
    resolved: boolean;
    stars: number;
    comments?: string;
}
export interface CsatReport {
    tenantId: string;
    periodDays: number;
    totalResponses: number;
    resolvedRate: number;
    averageStars: number;
    negativeCount: number;
    flaggedArticles: string[];
}
interface ChannelSender {
    sendMessage(sessionId: string, text: string): Promise<void>;
}
export declare class SurveyEngine {
    private readonly log;
    private readonly sender;
    private readonly delayMinutes;
    private readonly kbFlagArticle?;
    private pendingTimers;
    constructor(deps: {
        log: pino.Logger;
        sender: ChannelSender;
        delayMinutes?: number;
        kbFlagArticle?: (tenantId: string, articleId: string) => Promise<void>;
    });
    /**
     * Called when a session transitions to "resolved".
     * Schedules a survey to be sent after delayMinutes.
     */
    scheduleSurvey(sessionId: string, tenantId: string, threadId: string): void;
    /**
     * Cancel a pending survey (e.g., if session reopens).
     */
    cancelSurvey(sessionId: string): void;
    recordResponse(input: SurveyResponseInput): Promise<void>;
    private flagKbForSession;
    getCsatReport(tenantId: string, periodDays?: number): Promise<CsatReport>;
    private renderSurveyMessage;
    getSurveyQuestions(): SurveyQuestions;
}
export {};
//# sourceMappingURL=survey-engine.d.ts.map