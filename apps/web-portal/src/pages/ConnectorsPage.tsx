import { useEffect, useState } from 'react'
import { PlugZap, RefreshCw, Save } from 'lucide-react'
import toast from 'react-hot-toast'
import { api } from '../services/api'
import { useAuthStore } from '../stores/auth'
import type { AdminTenant, ConnectorGovernance } from '../types/api'

interface ConnectorDraft extends ConnectorGovernance {
  scopesText: string
  allowedDomainsText: string
}

function toDraft(item: ConnectorGovernance): ConnectorDraft {
  return {
    ...item,
    scopesText: (item.scopes ?? []).join(', '),
    allowedDomainsText: (item.allowedDomains ?? []).join(', '),
  }
}

function fromDraft(item: ConnectorDraft): ConnectorGovernance {
  const { scopesText, allowedDomainsText, ...rest } = item
  return {
    ...rest,
    scopes: scopesText.split(',').map((value) => value.trim()).filter(Boolean),
    allowedDomains: allowedDomainsText.split(',').map((value) => value.trim()).filter(Boolean),
  }
}

export function ConnectorsPage() {
  const user = useAuthStore((state) => state.user)
  const [tenants, setTenants] = useState<AdminTenant[]>([])
  const [selectedTenant, setSelectedTenant] = useState('')
  const [connectors, setConnectors] = useState<ConnectorDraft[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)

  const isPlatformAdmin = user?.role === 'platform_admin'

  const loadTenants = async () => {
    if (!isPlatformAdmin) return
    const response = await api.getTenants()
    setTenants(response.data)
    setSelectedTenant((current) => current || response.data[0]?.id || '')
  }

  const load = async (tenantId?: string) => {
    setLoading(true)
    try {
      const response = await api.getConnectors(tenantId)
      setConnectors(response.data.map(toDraft))
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load connectors')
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
    load(isPlatformAdmin ? selectedTenant || undefined : undefined)
  }, [isPlatformAdmin, selectedTenant])

  const updateConnector = (channelId: ConnectorGovernance['channelId'], updater: (draft: ConnectorDraft) => ConnectorDraft) => {
    setConnectors((current) => current.map((connector) => (
      connector.channelId === channelId ? updater(connector) : connector
    )))
  }

  const save = async () => {
    setSaving(true)
    try {
      await api.updateConnectors(connectors.map(fromDraft), isPlatformAdmin ? selectedTenant || undefined : undefined)
      toast.success('Connector governance saved')
      await load(isPlatformAdmin ? selectedTenant || undefined : undefined)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save connectors')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Connector Governance</h1>
          <p className="text-gray-500 mt-1">Manage channel enablement, auth modes, scopes, and tenant-facing connector policy.</p>
        </div>
        <button onClick={() => load(isPlatformAdmin ? selectedTenant || undefined : undefined)} className="btn-ghost flex items-center gap-2" disabled={loading}>
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {isPlatformAdmin && (
        <div className="card p-4">
          <label className="label">Tenant</label>
          <select className="input max-w-sm" value={selectedTenant} onChange={(e) => setSelectedTenant(e.target.value)}>
            <option value="">Select tenant</option>
            {tenants.map((tenant) => (
              <option key={tenant.id} value={tenant.id}>{tenant.name}</option>
            ))}
          </select>
        </div>
      )}

      <div className="space-y-4">
        {connectors.map((connector) => (
          <div key={connector.channelId} className="card p-6 space-y-4">
            <div className="flex items-center justify-between gap-4 flex-wrap">
              <div>
                <div className="flex items-center gap-2">
                  <PlugZap className="w-4 h-4 text-brand-500" />
                  <h2 className="font-semibold text-gray-900 dark:text-white capitalize">{connector.channelId}</h2>
                </div>
                <div className="text-sm text-gray-500 mt-1">Status: {connector.status ?? 'pending'}</div>
              </div>
              <label className="flex items-center gap-3 text-sm text-gray-700 dark:text-gray-300">
                <span>Enabled</span>
                <input
                  type="checkbox"
                  checked={connector.enabled}
                  onChange={(event) => updateConnector(connector.channelId, (current) => ({ ...current, enabled: event.target.checked }))}
                  className="h-4 w-4 rounded border-gray-300 text-brand-600 focus:ring-brand-500"
                />
              </label>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              <select className="input" value={connector.mode} onChange={(e) => updateConnector(connector.channelId, (current) => ({ ...current, mode: e.target.value as ConnectorGovernance['mode'] }))}>
                <option value="disabled">disabled</option>
                <option value="inbound">inbound</option>
                <option value="outbound">outbound</option>
                <option value="bidirectional">bidirectional</option>
              </select>
              <select className="input" value={connector.authMode ?? ''} onChange={(e) => updateConnector(connector.channelId, (current) => ({ ...current, authMode: e.target.value as ConnectorGovernance['authMode'] }))}>
                <option value="">auth mode</option>
                <option value="bearer">bearer</option>
                <option value="oauth2">oauth2</option>
                <option value="service_principal">service_principal</option>
              </select>
              <input className="input" placeholder="Status" value={connector.status ?? ''} onChange={(e) => updateConnector(connector.channelId, (current) => ({ ...current, status: e.target.value as ConnectorGovernance['status'] }))} />
              <input className="input" placeholder="Client ID" value={connector.clientId ?? ''} onChange={(e) => updateConnector(connector.channelId, (current) => ({ ...current, clientId: e.target.value }))} />
              <input className="input" placeholder="Webhook URL" value={connector.webhookUrl ?? ''} onChange={(e) => updateConnector(connector.channelId, (current) => ({ ...current, webhookUrl: e.target.value }))} />
              <input className="input" placeholder="From Address" value={connector.fromAddress ?? ''} onChange={(e) => updateConnector(connector.channelId, (current) => ({ ...current, fromAddress: e.target.value }))} />
              <input className="input" placeholder="External Tenant ID" value={connector.externalTenantId ?? ''} onChange={(e) => updateConnector(connector.channelId, (current) => ({ ...current, externalTenantId: e.target.value }))} />
            </div>

            <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
              <input className="input" placeholder="Scopes (comma-separated)" value={connector.scopesText} onChange={(e) => updateConnector(connector.channelId, (current) => ({ ...current, scopesText: e.target.value }))} />
              <input className="input" placeholder="Allowed email domains (comma-separated)" value={connector.allowedDomainsText} onChange={(e) => updateConnector(connector.channelId, (current) => ({ ...current, allowedDomainsText: e.target.value }))} />
            </div>
          </div>
        ))}
      </div>

      <button onClick={save} disabled={saving || (isPlatformAdmin && !selectedTenant)} className="btn-primary flex items-center gap-2 w-fit">
        {saving ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
        Save Connector Governance
      </button>
    </div>
  )
}
