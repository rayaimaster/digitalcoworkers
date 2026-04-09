import { describe, expect, it, vi } from 'vitest'
import type { DatabaseService } from '@entclaw/db'
import type { ApprovalRequest, UserIdentity } from '@entclaw/types'
import { ToolRegistry } from './registry.js'

const log = {
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
  debug: vi.fn(),
} as any

const identity: UserIdentity = {
  userId: 'user-1',
  tenantId: 'tenant-a',
  email: 'user@example.com',
  displayName: 'User Example',
  role: 'end_user',
}

describe('ToolRegistry', () => {
  it('queues approval instead of executing high-risk tools directly', async () => {
    const requestApproval = vi.fn(async (): Promise<ApprovalRequest> => ({
      id: 'approval-1',
      tenantId: 'tenant-a',
      sessionId: 'session-1',
      toolName: 'password_reset',
      requestedByAgent: 'resolver',
      requestedByUserId: 'user-1',
      requestedByEmail: 'user@example.com',
      riskLevel: 'high',
      justification: 'Password reset requires approval',
      payload: { email: 'user@example.com' },
      status: 'pending',
      requestedAt: new Date(),
    }))

    const registry = new ToolRegistry(log, {
      approvals: { requestApproval } as any,
    })

    const result = await registry.execute({
      name: 'password_reset',
      args: { email: 'user@example.com' },
      sessionId: 'session-1',
      tenantId: 'tenant-a',
      agentType: 'resolver',
      identity,
    })

    expect(requestApproval).toHaveBeenCalledOnce()
    expect(result).toMatchObject({
      success: false,
      approvalRequired: true,
      approvalId: 'approval-1',
    })
  })

  it('uses the DB-backed KB search when a tenant-scoped knowledge repository is available', async () => {
    const search = vi.fn(async () => [
      {
        article: {
          id: 'kb-1',
          tenantId: 'tenant-a',
          source: 'manual',
          title: 'VPN Guide',
          content: 'Reset your VPN by reconnecting.',
          ingestedAt: new Date(),
        },
        chunk: 'Reset your VPN by reconnecting.',
        score: 0.91,
        rank: 1,
      },
    ])

    const db = {
      knowledge: { search },
    } as unknown as DatabaseService

    const registry = new ToolRegistry(log, { db })
    const result = await registry.execute({
      name: 'kb_search',
      args: { query: 'vpn reset' },
      sessionId: 'session-1',
      tenantId: 'tenant-a',
      agentType: 'resolver',
      identity,
    })

    expect(search).toHaveBeenCalledWith({
      tenantId: 'tenant-a',
      query: 'vpn reset',
      topK: undefined,
      categoryFilter: undefined,
    })
    expect(JSON.stringify(result)).toContain('VPN Guide')
  })

  it('denies tool execution when input sensitivity exceeds the declared policy', async () => {
    const registry = new ToolRegistry(log)
    const result = await registry.execute({
      name: 'kb_search',
      args: { query: 'Reset password for alice@example.com and use secret token 1234567890123456' },
      sessionId: 'session-1',
      tenantId: 'tenant-a',
      agentType: 'resolver',
      identity,
    })

    expect(result).toMatchObject({
      success: false,
      denied: true,
    })
    expect(String('error' in result ? result.error : '')).toContain('sensitivity')
  })

  it('honors tenant tool catalog overrides for list and execution', async () => {
    const registry = new ToolRegistry(log, {
      catalogStore: {
        getAll: vi.fn(async () => [{
          name: 'kb_search',
          description: 'Tenant specific KB search',
          enabled: false,
          source: 'builtin',
          runtimeAvailable: true,
          updatedAt: new Date().toISOString(),
          policy: {
            toolName: 'kb_search',
            category: 'knowledge',
            requiredPermissions: [],
            requiresApproval: false,
            destructive: false,
            tenantScoped: true,
            timeoutMs: 10000,
            rateLimitPerMinute: 24,
            inputSensitivity: 'internal',
            mcpNamespace: 'knowledge',
            allowedChannels: ['web'],
            riskLevel: 'low',
            auditEvents: ['tool.called'],
          },
        }]),
      } as any,
    })

    await registry.hydrateTenantCatalog('tenant-a')

    expect(registry.listTools(undefined, 'tenant-a').some((tool) => tool.name === 'kb_search')).toBe(false)

    const result = await registry.execute({
      name: 'kb_search',
      args: { query: 'vpn reset' },
      sessionId: 'session-1',
      tenantId: 'tenant-a',
      agentType: 'resolver',
      identity,
    })

    expect(result).toMatchObject({
      success: false,
      denied: false,
    })
    expect(String('error' in result ? result.error : '')).toContain('disabled')
  })
})
