import { useEffect, useState } from 'react'
import { Plus, RefreshCw, Save, Trash2 } from 'lucide-react'
import toast from 'react-hot-toast'
import { api } from '../services/api'
import { useAuthStore } from '../stores/auth'
import type { AdminTenant, IntegrationTarget } from '../types/api'

type IntegrationDraft = IntegrationTarget & {
  configText: string
}

const INTEGRATION_KINDS: IntegrationTarget['kind'][] = [
  'knowledge_retrieval',
  'servicenow',
  'entra_graph',
  'infra_status_api',
  'cmdb_api',
  'generic_http',
]

function toDraft(item: IntegrationTarget): IntegrationDraft {
  return {
    ...item,
    configText: JSON.stringify(item.config ?? {}, null, 2),
  }
}

function createDraft(): IntegrationDraft {
  return {
    id: globalThis.crypto.randomUUID(),
    tenantId: 'default',
    name: 'New Integration',
    kind: 'generic_http',
    enabled: false,
    description: '',
    config: {},
    healthStatus: 'catalog_only',
    updatedAt: new Date(),
    updatedBy: '',
    configText: '{}',
  }
}

export function IntegrationsPage() {
  const user = useAuthStore((state) => state.user)
  const isPlatformAdmin = user?.role === 'platform_admin'
  const [tenants, setTenants] = useState<AdminTenant[]>([])
  const [selectedTenant, setSelectedTenant] = useState('')
  const [items, setItems] = useState<IntegrationDraft[]>([])
  const [loading, setLoading] = useState(true)
  const [savingId, setSavingId] = useState<string | null>(null)

  const tenantParam = isPlatformAdmin ? (selectedTenant || undefined) : undefined

  const loadTenants = async () => {
    if (!isPlatformAdmin) return
    const response = await api.getTenants()
    setTenants(response.data)
    setSelectedTenant((current) => current || response.data[0]?.id || '')
  }

  const load = async (tenantId?: string) => {
    setLoading(true)
    try {
      const response = await api.getIntegrations(tenantId)
      setItems(response.data.map(toDraft))
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load integrations')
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
    load(tenantParam)
  }, [tenantParam])

  const updateItem = (id: string, updater: (current: IntegrationDraft) => IntegrationDraft) => {
    setItems((current) => current.map((item) => item.id === id ? updater(item) : item))
  }

  const save = async (item: IntegrationDraft) => {
    setSavingId(item.id)
    try {
      let config: Record<string, unknown> = {}
      try {
        config = JSON.parse(item.configText || '{}') as Record<string, unknown>
      } catch {
        toast.error(`Config JSON is invalid for ${item.name}`)
        return
      }

      const response = await api.upsertIntegration({
        ...item,
        config,
      }, tenantParam)
      const saved = toDraft(response.data)
      setItems((current) => current.map((candidate) => candidate.id === item.id ? saved : candidate))
      toast.success(`${saved.name} saved`)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save integration')
    } finally {
      setSavingId(null)
    }
  }

  const remove = async (item: IntegrationDraft) => {
    try {
      await api.deleteIntegration(item.id, tenantParam)
      setItems((current) => current.filter((candidate) => candidate.id !== item.id))
      toast.success(`${item.name} removed`)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to delete integration')
    }
  }

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Integrations</h1>
          <p className="text-gray-500 mt-1">Configure real tool backends for infrastructure, ServiceNow, Entra, and knowledge retrieval.</p>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={() => setItems((current) => [...current, createDraft()])} className="btn-ghost flex items-center gap-2">
            <Plus className="w-4 h-4" />
            New Integration
          </button>
          <button onClick={() => load(tenantParam)} className="btn-ghost flex items-center gap-2" disabled={loading}>
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {isPlatformAdmin && (
        <div className="card p-4">
          <label className="label">Tenant</label>
          <select className="input max-w-sm" value={selectedTenant} onChange={(event) => setSelectedTenant(event.target.value)}>
            <option value="">Select tenant</option>
            {tenants.map((tenant) => (
              <option key={tenant.id} value={tenant.id}>{tenant.name}</option>
            ))}
          </select>
        </div>
      )}

      {loading ? (
        <div className="card p-12 flex items-center justify-center">
          <RefreshCw className="w-6 h-6 animate-spin text-brand-500" />
        </div>
      ) : (
        <div className="space-y-4">
          {items.map((item) => (
            <div key={item.id} className="card p-6 space-y-4">
              <div className="flex items-center justify-between gap-4 flex-wrap">
                <div>
                  <h2 className="font-semibold text-gray-900 dark:text-white">{item.name}</h2>
                  <div className="text-xs text-gray-400 mt-1">
                    Health: {item.healthStatus} · Updated {new Date(item.updatedAt).toLocaleString()}
                  </div>
                </div>
                <label className="flex items-center gap-3 text-sm text-gray-700 dark:text-gray-300">
                  <span>Enabled</span>
                  <input
                    type="checkbox"
                    checked={item.enabled}
                    onChange={(event) => updateItem(item.id, (current) => ({ ...current, enabled: event.target.checked }))}
                    className="h-4 w-4 rounded border-gray-300 text-brand-600 focus:ring-brand-500"
                  />
                </label>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <input className="input" value={item.name} onChange={(event) => updateItem(item.id, (current) => ({ ...current, name: event.target.value }))} placeholder="Integration name" />
                <select className="input" value={item.kind} onChange={(event) => updateItem(item.id, (current) => ({ ...current, kind: event.target.value as IntegrationTarget['kind'] }))}>
                  {INTEGRATION_KINDS.map((kind) => (
                    <option key={kind} value={kind}>{kind}</option>
                  ))}
                </select>
              </div>

              <input className="input" value={item.description ?? ''} onChange={(event) => updateItem(item.id, (current) => ({ ...current, description: event.target.value }))} placeholder="Description" />

              <textarea
                className="input min-h-[180px] font-mono text-xs"
                value={item.configText}
                onChange={(event) => updateItem(item.id, (current) => ({ ...current, configText: event.target.value }))}
                placeholder='{"baseUrl":"https://status.example.com","authHeader":"Bearer ..."}'
              />

              <div className="flex items-center gap-2 flex-wrap">
                <button onClick={() => save(item)} disabled={savingId === item.id || (isPlatformAdmin && !selectedTenant)} className="btn-primary flex items-center gap-2">
                  {savingId === item.id ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                  Save
                </button>
                <button onClick={() => remove(item)} className="btn-ghost text-red-600 flex items-center gap-2">
                  <Trash2 className="w-4 h-4" />
                  Delete
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
