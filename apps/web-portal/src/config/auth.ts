import type { RoleName } from '@entclaw/types'

const VALID_ROLES: RoleName[] = ['platform_admin', 'tenant_admin', 'it_admin', 'it_agent', 'end_user']

function resolveDevBypassRole(value: string | undefined): RoleName {
  const normalized = value?.trim()
  return VALID_ROLES.includes(normalized as RoleName) ? (normalized as RoleName) : 'platform_admin'
}

export const AUTH_BYPASS_ENABLED = import.meta.env.DEV && import.meta.env.VITE_DISABLE_AUTH === 'true'

export const DEV_BYPASS_TOKEN = 'dev-token'
export const AUTH_LOGIN_URL = `${import.meta.env.VITE_API_URL ?? ''}/api/v1/auth/login`
export const DEV_BYPASS_ROLE = resolveDevBypassRole(import.meta.env.VITE_DEV_BYPASS_ROLE)

export const DEV_BYPASS_USER = {
  email: 'dev@local',
  name: 'Dev User',
  role: DEV_BYPASS_ROLE,
} as const
