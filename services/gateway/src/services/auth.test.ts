import { describe, expect, it, vi } from 'vitest'
import { AuthService } from './auth.js'

const log = {
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
  debug: vi.fn(),
} as any

describe('AuthService', () => {
  it('resolves the local development bearer token with fallback tenant context', async () => {
    const auth = new AuthService({
      issuerUrl: 'https://login.microsoftonline.com/example',
      audience: 'api://entclaw',
    }, log)

    const identity = await auth.getIdentityFromAuthorization('Bearer dev-token', {
      tenantId: 'tenant-dev',
      userId: 'dev-session-user',
    })

    expect(identity).toMatchObject({
      tenantId: 'tenant-dev',
      userId: 'dev-session-user',
      email: 'dev@local',
      role: 'platform_admin',
    })
  })

  it('honors DEV_BYPASS_ROLE for the local development bearer token', async () => {
    process.env.DEV_BYPASS_ROLE = 'it_agent'

    const auth = new AuthService({
      issuerUrl: 'https://login.microsoftonline.com/example',
      audience: 'api://entclaw',
    }, log)

    const identity = await auth.getIdentityFromAuthorization('Bearer dev-token', {
      tenantId: 'tenant-dev',
      userId: 'dev-session-user',
    })

    expect(identity?.role).toBe('it_agent')
    delete process.env.DEV_BYPASS_ROLE
  })

  it('enforces the centralized permission matrix for management actions', async () => {
    const auth = new AuthService({
      issuerUrl: 'https://login.microsoftonline.com/example',
      audience: 'api://entclaw',
    }, log)

    const allowed = await auth.checkAccess({
      userId: 'admin-1',
      tenantId: 'tenant-a',
      email: 'admin@example.com',
      displayName: 'Admin',
      role: 'platform_admin',
    }, 'manage_models')

    const denied = await auth.checkAccess({
      userId: 'user-1',
      tenantId: 'tenant-a',
      email: 'user@example.com',
      displayName: 'User',
      role: 'end_user',
    }, 'manage_models')

    expect(allowed).toBe(true)
    expect(denied).toBe(false)
  })

  it('allows tenant admins to manage users but not ordinary agents to manage connectors', async () => {
    const auth = new AuthService({
      issuerUrl: 'https://login.microsoftonline.com/example',
      audience: 'api://entclaw',
    }, log)

    const tenantAdminCanManageUsers = await auth.checkAccess({
      userId: 'tenant-admin-1',
      tenantId: 'tenant-a',
      email: 'tenant-admin@example.com',
      displayName: 'Tenant Admin',
      role: 'tenant_admin',
    }, 'manage_users')

    const agentCanManageConnectors = await auth.checkAccess({
      userId: 'agent-1',
      tenantId: 'tenant-a',
      email: 'agent@example.com',
      displayName: 'Agent',
      role: 'it_agent',
    }, 'manage_connectors')

    expect(tenantAdminCanManageUsers).toBe(true)
    expect(agentCanManageConnectors).toBe(false)
  })
})
