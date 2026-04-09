import { useEffect, useState } from 'react'
import { Building2, RefreshCw, Save } from 'lucide-react'
import toast from 'react-hot-toast'
import { api } from '../services/api'
import type { AdminTenant } from '../types/api'

export function TenantsPage() {
  const [tenants, setTenants] = useState<AdminTenant[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [draft, setDraft] = useState<Partial<AdminTenant>>({ id: '', name: '', slug: '' })

  const load = async () => {
    setLoading(true)
    try {
      const response = await api.getTenants()
      setTenants(response.data)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load tenants')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
  }, [])

  const save = async () => {
    setSaving(true)
    try {
      await api.upsertTenant(draft)
      toast.success('Tenant saved')
      setDraft({ id: '', name: '', slug: '' })
      await load()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save tenant')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Tenant Administration</h1>
          <p className="text-gray-500 mt-1">Create and update organizational tenants for the shared control plane.</p>
        </div>
        <button onClick={load} className="btn-ghost flex items-center gap-2" disabled={loading}>
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      <div className="card p-6 space-y-4">
        <div className="flex items-center gap-2">
          <Building2 className="w-4 h-4 text-brand-500" />
          <h2 className="font-semibold text-gray-900 dark:text-white">Create or Update Tenant</h2>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <input className="input" placeholder="Tenant ID (optional)" value={draft.id ?? ''} onChange={(e) => setDraft((cur: Partial<AdminTenant>) => ({ ...cur, id: e.target.value }))} />
          <input className="input" placeholder="Tenant name" value={draft.name ?? ''} onChange={(e) => setDraft((cur: Partial<AdminTenant>) => ({ ...cur, name: e.target.value }))} />
          <input className="input" placeholder="Tenant slug" value={draft.slug ?? ''} onChange={(e) => setDraft((cur: Partial<AdminTenant>) => ({ ...cur, slug: e.target.value }))} />
        </div>
        <button onClick={save} disabled={saving} className="btn-primary flex items-center gap-2 w-fit">
          {saving ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
          Save Tenant
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {tenants.map((tenant) => (
          <button
            key={tenant.id}
            onClick={() => setDraft({ id: tenant.id, name: tenant.name, slug: tenant.slug })}
            className="card p-5 text-left hover:border-brand-300 transition-colors"
          >
            <div className="flex items-center gap-2 mb-2">
              <Building2 className="w-4 h-4 text-brand-500" />
              <div className="font-semibold text-gray-900 dark:text-white">{tenant.name}</div>
            </div>
            <div className="text-sm text-gray-500">Slug: {tenant.slug}</div>
            <div className="text-xs text-gray-400 mt-2">Users: {tenant.userCount ?? 0}</div>
          </button>
        ))}
      </div>
    </div>
  )
}
