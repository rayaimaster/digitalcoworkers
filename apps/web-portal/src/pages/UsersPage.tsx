import { useEffect, useState } from 'react'
import { RefreshCw, Save, Users } from 'lucide-react'
import toast from 'react-hot-toast'
import type { RoleName } from '@entclaw/types'
import { api } from '../services/api'
import { useAuthStore } from '../stores/auth'
import type { AdminTenant, ManagedUser } from '../types/api'

const ROLES: RoleName[] = ['platform_admin', 'tenant_admin', 'it_admin', 'it_agent', 'end_user']

export function UsersPage() {
  const user = useAuthStore((state) => state.user)
  const [tenants, setTenants] = useState<AdminTenant[]>([])
  const [selectedTenant, setSelectedTenant] = useState('')
  const [users, setUsers] = useState<ManagedUser[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [draft, setDraft] = useState<Partial<ManagedUser>>({
    id: '',
    email: '',
    displayName: '',
    department: '',
    role: 'end_user',
  })

  const isPlatformAdmin = user?.role === 'platform_admin'

  const loadTenants = async () => {
    if (!isPlatformAdmin) return
    const response = await api.getTenants()
    const tenantItems = response.data
    setTenants(tenantItems)
    setSelectedTenant((current) => current || tenantItems[0]?.id || '')
  }

  const loadUsers = async (tenantId?: string) => {
    setLoading(true)
    try {
      const response = await api.getUsers(tenantId)
      setUsers(response.data)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load users')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    ;(async () => {
      try {
        await loadTenants()
      } catch (err) {
        toast.error(err instanceof Error ? err.message : 'Failed to load tenants')
      }
    })()
  }, [isPlatformAdmin])

  useEffect(() => {
    loadUsers(isPlatformAdmin ? selectedTenant || undefined : undefined)
  }, [isPlatformAdmin, selectedTenant])

  const save = async () => {
    setSaving(true)
    try {
      await api.upsertUser({
        ...draft,
        tenantId: isPlatformAdmin ? selectedTenant : undefined,
      })
      toast.success('User saved')
      setDraft({ id: '', email: '', displayName: '', department: '', role: 'end_user' })
      await loadUsers(isPlatformAdmin ? selectedTenant || undefined : undefined)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save user')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">User Administration</h1>
          <p className="text-gray-500 mt-1">Manage tenant user identities and role assignments for the support platform.</p>
        </div>
        <button onClick={() => loadUsers(isPlatformAdmin ? selectedTenant || undefined : undefined)} className="btn-ghost flex items-center gap-2" disabled={loading}>
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      <div className="card p-6 space-y-4">
        <div className="flex items-center gap-2">
          <Users className="w-4 h-4 text-brand-500" />
          <h2 className="font-semibold text-gray-900 dark:text-white">Create or Update User</h2>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-5 gap-4">
          {isPlatformAdmin && (
            <select className="input" value={selectedTenant} onChange={(e) => setSelectedTenant(e.target.value)}>
              <option value="">Select tenant</option>
              {tenants.map((tenant) => (
                <option key={tenant.id} value={tenant.id}>{tenant.name}</option>
              ))}
            </select>
          )}
          <input className="input" placeholder="User ID (optional)" value={draft.id ?? ''} onChange={(e) => setDraft((cur: Partial<ManagedUser>) => ({ ...cur, id: e.target.value }))} />
          <input className="input" placeholder="Email" value={draft.email ?? ''} onChange={(e) => setDraft((cur: Partial<ManagedUser>) => ({ ...cur, email: e.target.value }))} />
          <input className="input" placeholder="Display name" value={draft.displayName ?? ''} onChange={(e) => setDraft((cur: Partial<ManagedUser>) => ({ ...cur, displayName: e.target.value }))} />
          <input className="input" placeholder="Department" value={draft.department ?? ''} onChange={(e) => setDraft((cur: Partial<ManagedUser>) => ({ ...cur, department: e.target.value }))} />
          <select className="input" value={draft.role ?? 'end_user'} onChange={(e) => setDraft((cur: Partial<ManagedUser>) => ({ ...cur, role: e.target.value as RoleName }))}>
            {ROLES.map((role) => (
              <option key={role} value={role}>{role}</option>
            ))}
          </select>
        </div>
        <button onClick={save} disabled={saving || (isPlatformAdmin && !selectedTenant)} className="btn-primary flex items-center gap-2 w-fit">
          {saving ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
          Save User
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {users.map((managedUser) => (
          <button
            key={managedUser.id}
            onClick={() => setDraft({
              id: managedUser.id,
              email: managedUser.email,
              displayName: managedUser.displayName,
              department: managedUser.department,
              role: managedUser.role,
              externalId: managedUser.externalId,
            })}
            className="card p-5 text-left hover:border-brand-300 transition-colors"
          >
            <div className="font-semibold text-gray-900 dark:text-white">{managedUser.displayName}</div>
            <div className="text-sm text-gray-500">{managedUser.email}</div>
            <div className="text-xs text-gray-400 mt-2">
              Role: {managedUser.role}{managedUser.department ? ` · ${managedUser.department}` : ''}
            </div>
          </button>
        ))}
      </div>
    </div>
  )
}
