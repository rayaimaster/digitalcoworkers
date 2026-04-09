import { randomUUID } from 'node:crypto'
import type pino from 'pino'
import type { ChannelId } from '@entclaw/types'
import type { DatabaseService } from '@entclaw/db'
import type { AgentType, ApprovalRequest, ToolExecutionPolicy, UserIdentity } from '@entclaw/types'
import type { NATSBus } from './nats-bus.js'

export class ApprovalService {
  constructor(
    private readonly db: DatabaseService,
    private readonly nats: NATSBus,
    private readonly log: pino.Logger
  ) {}

  async requestApproval(input: {
    tenantId: string
    sessionId: string
    toolName: string
    requestedByAgent: AgentType
    channelId?: ChannelId
    justification: string
    payload: Record<string, unknown>
    riskLevel: ToolExecutionPolicy['riskLevel']
    user?: UserIdentity
  }): Promise<ApprovalRequest> {
    const request: ApprovalRequest = {
      id: randomUUID(),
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
    }

    await this.db.approvals.create(request, {
      channelId: input.channelId,
      user: input.user,
    })
    await this.nats.publish('approval.required', {
      sessionId: input.sessionId,
      approvalId: request.id,
      toolName: input.toolName,
      riskLevel: input.riskLevel,
      justification: input.justification,
      payload: input.payload,
    })
    this.log.info({ approvalId: request.id, toolName: input.toolName, sessionId: input.sessionId }, 'Approval request created')
    return request
  }
}
