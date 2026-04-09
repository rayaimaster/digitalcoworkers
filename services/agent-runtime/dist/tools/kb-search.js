"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.KBSearchTool = void 0;
class KBSearchTool {
    _log;
    constructor(_log) {
        this._log = _log;
    }
    async execute(opts) {
        const args = opts.args;
        const { tenantId, query, topK = 5 } = args;
        this._log.info({ tenantId, query, topK }, "[kb_search] Hybrid search");
        // Production SQL (requires pgvector):
        //
        // WITH query_embedding AS (
        //   SELECT ai_embed_text($2) AS embedding
        // ),
        // hybrid_scores AS (
        //   SELECT a.id, a.title, a.source_url, a.content,
        //          0.7 * (a.embedding <=> qe.embedding) +
        //          0.3 * ts_rank(to_tsvector('english', a.content), plainto_tsquery('english', $2)) AS score
        //   FROM kb_articles a, query_embedding qe
        //   WHERE a.tenant_id = $1
        //     AND a.source_updated_at > NOW() - INTERVAL '6 months'
        //   ORDER BY score ASC
        //   LIMIT $3
        // )
        // SELECT * FROM hybrid_scores WHERE score < 0.95;
        return JSON.stringify([
            { id: "kb-001", title: "VPN Setup Guide", url: "https://kb.entclaw.io/vpn", score: 0.95, snippet: "Step 1: Disconnect existing VPN. Step 2: Open GlobalProtect..." },
            { id: "kb-002", title: "Password Reset Procedure", url: "https://kb.entclaw.io/password", score: 0.87, snippet: "Visit identity.entclaw.io/reset and follow the steps..." },
            { id: "kb-003", title: "Software Installation", url: "https://kb.entclaw.io/software", score: 0.72, snippet: "Submit a ServiceNow request for new software..." },
        ]);
    }
}
exports.KBSearchTool = KBSearchTool;
//# sourceMappingURL=kb-search.js.map