import { useEffect, useState } from 'react'
import { RefreshCw, Save } from 'lucide-react'
import toast from 'react-hot-toast'
import { api } from '../services/api'
import { useAuthStore } from '../stores/auth'
import type { AdminTenant, IntegrationTarget, MCPServerConfig, ToolBinding } from '../types/api'

export function ToolBindingsPage() {
  const user = useAuthStore((state) => state.user)
  const isPlatformAdmin = user?.role === 'platform_admin'
  const [tenants, setTenants] = useState<AdminTenant[]>([])
  const [selectedTenant, setSelectedTenant] = useState('')
  const [bindings, setBindings] = useState<ToolBinding[]>([])
  const [integrations, setIntegrations] = useState<IntegrationTarget[]>([])
  const [mcpServers, setMcpServers] = useState<MCPServerConfig[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)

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
      const [bindingsResponse, integrationsResponse, mcpResponse] = await Promise.all([
        api.getToolBindings(tenantId),
        api.getIntegrations(tenantId),
        api.getMcpServers(tenantId),
      ])
      setBindings(bindingsResponse.data)
      setIntegrations(integrationsResponse.data)
      setMcpServers(mcpResponse.data)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load tool bindings')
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

  const updateBinding = (toolName: string, updater: (current: ToolBinding) => ToolBinding) => {
    setBindings((current) => current.map((binding) => binding.toolName === toolName ? updater(binding) : binding))
  }

  const save = async () => {
    setSaving(true)
    try {
      await api.updateToolBindings(bindings, tenantParam)
      toast.success('Tool bindings updated')
      await load(tenantParam)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save tool bindings')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Tool Bindings</h1>
          <p className="text-gray-500 mt-1">Choose whether each governed tool executes through a direct integration target or an MCP server.</p>
        </div>
        <button onClick={() => load(tenantParam)} className="btn-ghost flex items-center gap-2" disabled={loading}>
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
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
          {bindings.map((binding) => (
            <div key={binding.toolName} className="card p-5 space-y-4">
              <div className="flex items-center justify-between gap-4 flex-wrap">
                <div>
                  <h2 className="font-semibold text-gray-900 dark:text-white">{binding.toolName}</h2>
                  <div className="text-xs text-gray-400 mt-1">Health: {binding.healthStatus}</div>
                </div>
                <label className="flex items-center gap-3 text-sm text-gray-700 dark:text-gray-300">
                  <span>Enabled</span>
                  <input
                    type="checkbox"
                    checked={binding.enabled}
                    onChange={(event) => updateBinding(binding.toolName, (current) => ({ ...current, enabled: event.target.checked }))}
                    className="h-4 w-4 rounded border-gray-300 text-brand-600 focus:ring-brand-500"
                  />
                </label>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-5 gap-4">
                <select className="input" value={binding.backendKind} onChange={(event) => updateBinding(binding.toolName, (current) => ({ ...current, backendKind: event.target.value as ToolBinding['backendKind'] }))}>
                  <option value="direct">direct</option>
                  <option value="mcp">mcp</option>
                </select>
                <select className="input" value={binding.integrationTargetId ?? ''} onChange={(event) => updateBinding(binding.toolName, (current) => ({ ...current, integrationTargetId: event.target.value || undefined }))} disabled={binding.backendKind !== 'direct'}>
                  <option value="">Integration target</option>
                  {integrations.map((integration) => (
                    <option key={integration.id} value={integration.id}>{integration.name}</option>
                  ))}
                </select>
                <select className="input" value={binding.mcpServerId ?? ''} onChange={(event) => updateBinding(binding.toolName, (current) => ({ ...current, mcpServerId: event.target.value || undefined }))} disabled={binding.backendKind !== 'mcp'}>
                  <option value="">MCP server</option>
                  {mcpServers.map((server) => (
                    <option key={server.id} value={server.id}>{server.name}</option>
                  ))}
                </select>
                <input className="input" value={binding.remoteToolName ?? ''} onChange={(event) => updateBinding(binding.toolName, (current) => ({ ...current, remoteToolName: event.target.value || undefined }))} placeholder="Remote tool name" disabled={binding.backendKind !== 'mcp'} />
                <input className="input" value={binding.namespace ?? ''} onChange={(event) => updateBinding(binding.toolName, (current) => ({ ...current, namespace: event.target.value || undefined }))} placeholder="Namespace" disabled={binding.backendKind !== 'mcp'} />
              </div>
            </div>
          ))}
        </div>
      )}

      <button onClick={save} disabled={saving || (isPlatformAdmin && !selectedTenant)} className="btn-primary flex items-center gap-2 w-fit">
        {saving ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
        Save Tool Bindings
      </button>
    </div>
  )
}
