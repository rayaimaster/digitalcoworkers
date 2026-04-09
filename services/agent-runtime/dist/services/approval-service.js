"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ApprovalService = void 0;
const node_crypto_1 = require("node:crypto");
class ApprovalService {
    db;
    nats;
    log;
    constructor(db, nats, log) {
        this.db = db;
        this.nats = nats;
        this.log = log;
    }
    async requestApproval(input) {
        const request = {
            id: (0, node_crypto_1.randomUUID)(),
            tenantId: input.tenantId,
            sessionId: input.sessionId,
            toolName: input.toolName,
            requestedByAgent: input.requestedByAgent,
            requestedByUserId: input.user?.userId,
            requestedByEmail: input.user?.email,
            riskLevel: input.riskLevel,
            justification: input.justification,
            payload: input.payload,
            status: 'pending',
            requestedAt: new Date(),
            expiresAt: new Date(Date.now() + 15 * 60 * 1000),
        };
        await this.db.approvals.create(request, {
            channelId: input.channelId,
            user: input.user,
        });
        await this.nats.publish('approval.required', {
            sessionId: input.sessionId,
            approvalId: request.id,
            toolName: input.toolName,
            riskLevel: input.riskLevel,
            justification: input.justification,
            payload: input.payload,
        });
        this.log.info({ approvalId: request.id, toolName: input.toolName, sessionId: input.sessionId }, 'Approval request created');
        return request;
    }
}
exports.ApprovalService = ApprovalService;
//# sourceMappingURL=approval-service.js.map