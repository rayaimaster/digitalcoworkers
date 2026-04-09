import Fastify from 'fastify'
import { describe, expect, it, vi } from 'vitest'
import type { ApprovalRequest, UserIdentity } from '@entclaw/types'
import { registerApprovalRoutes } from './approvals.js'

const identity: UserIdentity = {
  userId: 'admin-1',
  tenantId: 'tenant-a',
  email: 'admin@example.com',
  displayName: 'Admin User',
  role: 'platform_admin',
}

describe('registerApprovalRoutes', () => {
  it('publishes a runtime-only approved tool continuation event after approval', async () => {
    const app = Fastify()
    const publish = vi.fn(async () => undefined)
    const log = vi.fn()
    const approval: ApprovalRequest = {
      id: 'approval-1',
      tenantId: 'tenant-a',
      sessionId: 'session-1',
      toolName: 'ticket_close',
      requestedByAgent: 'resolver',
      requestedByUserId: 'user-1',
      requestedByEmail: 'user@example.com',
      riskLevel: 'high',
      justification: 'Ticket closure requires approval',
      payload: {
        toolName: 'ticket_close',
        toolArgs: { ticketId: 'INC-100' },
        continuation: {
          sessionId: 'session-1',
          agentTask: 'resolve',
        },
      },
      status: 'approved',
      requestedAt: new Date(),
      resolvedAt: new Date(),
      resolvedBy: 'admin@example.com',
    }

    await registerApprovalRoutes({
      fastify: app,
      auth: {
        getIdentityFromAuthorization: vi.fn(async () => identity),
        checkAccess: vi.fn(async () => true),
      } as any,
      audit: { log } as any,
      db: {
        approvals: {
          list: vi.fn(async () => []),
          resolve: vi.fn(async () => approval),
        },
      } as any,
      nats: { publish } as any,
    })

    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/approvals?tenantId=tenant-a',
      headers: { authorization: 'Bearer dev-token' },
      payload: {
        id: 'approval-1',
        status: 'approved',
      },
    })

    expect(response.statusCode).toBe(200)
    expect(publish).toHaveBeenCalledWith('tool.approved', expect.objectContaining({
      sessionId: 'session-1',
      approvalId: 'approval-1',
      toolName: 'ticket_close',
    }))
    expect(publish).toHaveBeenCalledWith('tool.approved.runtime', expect.objectContaining({
      sessionId: 'session-1',
      approvalId: 'approval-1',
      toolName: 'ticket_close',
      payload: approval.payload,
      tenantId: 'tenant-a',
    }))

    const publicToolEvent = publish.mock.calls.find((call) => call[0] === 'tool.approved')?.[1] as Record<string, unknown> | undefined
    expect(publicToolEvent).toBeDefined()
    expect(publicToolEvent).not.toHaveProperty('payload')

    await app.close()
  })
})
