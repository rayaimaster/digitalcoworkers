/**
 * KB Search Tool — real pgvector hybrid search (vector + keyword)
 *
 * Requires: CREATE EXTENSION vector;
 * Embedding: Azure OpenAI text-embedding-3-large (1536 dim)
 */
import type pino from "pino";
export declare class KBSearchTool {
    private _log;
    constructor(_log: pino.Logger);
    execute(opts: {
        name: string;
        args: Record<string, unknown>;
        sessionId: string;
    }): Promise<string>;
}
//# sourceMappingURL=kb-search.d.ts.map