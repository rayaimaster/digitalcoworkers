import { useEffect, useState } from 'react'
import { Plus, RefreshCw, Save, Trash2, UploadCloud } from 'lucide-react'
import toast from 'react-hot-toast'
import { api } from '../services/api'
import { useAuthStore } from '../stores/auth'
import type { AdminTenant, MCPServerConfig } from '../types/api'

type MCPServerDraft = MCPServerConfig & {
  argsText: string
  envText: string
  allowedNamespacesText: string
  allowedToolsText: string
}

function toDraft(item: MCPServerConfig): MCPServerDraft {
  return {
    ...item,
    argsText: (item.args ?? []).join(', '),
    envText: Object.entries(item.env ?? {}).map(([key, value]) => `${key}=${value}`).join('\n'),
    allowedNamespacesText: (item.allowedNamespaces ?? []).join(', '),
    allowedToolsText: (item.allowedTools ?? []).join(', '),
  }
}

function createDraft(): MCPServerDraft {
  return {
    id: globalThis.crypto.randomUUID(),
    tenantId: 'default',
    name: 'New MCP Server',
    transport: 'http_sse',
    endpoint: '',
    command: '',
    args: [],
    env: {},
    authHeader: '',
    authSecretRef: '',
    allowedNamespaces: [],
    allowedTools: [],
    enabled: false,
    healthStatus: 'unknown',
    discoveredTools: [],
    updatedAt: new Date(),
    updatedBy: '',
    argsText: '',
    envText: '',
    allowedNamespacesText: '',
    allowedToolsText: '',
  }
}

function parseEnvText(value: string) {
  return Object.fromEntries(
    value
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        const separator = line.indexOf('=')
        if (separator === -1) return [line, '']
        return [line.slice(0, separator).trim(), line.slice(separator + 1).trim()]
      })
  )
}

function splitList(value: string) {
  return value.split(',').map((item) => item.trim()).filter(Boolean)
}

export function MCPServersPage() {
  const user = useAuthStore((state) => state.user)
  const isPlatformAdmin = user?.role === 'platform_admin'
  const [tenants, setTenants] = useState<AdminTenant[]>([])
  const [selectedTenant, setSelectedTenant] = useState('')
  const [items, setItems] = useState<MCPServerDraft[]>([])
  const [loading, setLoading] = useState(true)
  const [savingId, setSavingId] = useState<string | null>(null)
  const [syncingId, setSyncingId] = useState<string | null>(null)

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
      const response = await api.getMcpServers(tenantId)
      setItems(response.data.map(toDraft))
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load MCP servers')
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

  const updateItem = (id: string, updater: (current: MCPServerDraft) => MCPServerDraft) => {
    setItems((current) => current.map((item) => item.id === id ? updater(item) : item))
  }

  const save = async (item: MCPServerDraft) => {
    setSavingId(item.id)
    try {
      const response = await api.upsertMcpServer({
        ...item,
        args: splitList(item.argsText),
        env: parseEnvText(item.envText),
        allowedNamespaces: splitList(item.allowedNamespacesText),
        allowedTools: splitList(item.allowedToolsText),
      }, tenantParam)
      const saved = toDraft(response.data)
      setItems((current) => current.map((candidate) => candidate.id === item.id ? saved : candidate))
      toast.success(`${saved.name} saved`)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save MCP server')
    } finally {
      setSavingId(null)
    }
  }

  const syncTools = async (item: MCPServerDraft) => {
    setSyncingId(item.id)
    try {
      const response = await api.syncMcpServerTools(item.id, tenantParam)
      const saved = toDraft(response.data.server)
      setItems((current) => current.map((candidate) => candidate.id === item.id ? saved : candidate))
      toast.success(`Imported ${response.data.tools.length} tools from ${item.name}`)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to sync MCP tools')
    } finally {
      setSyncingId(null)
    }
  }

  const remove = async (item: MCPServerDraft) => {
    try {
      await api.deleteMcpServer(item.id, tenantParam)
      setItems((current) => current.filter((candidate) => candidate.id !== item.id))
      toast.success(`${item.name} deleted`)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to delete MCP server')
    }
  }

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">MCP Servers</h1>
          <p className="text-gray-500 mt-1">Register remote or stdio MCP servers, control transport, and import curated tools into EntClaw.</p>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={() => setItems((current) => [...current, createDraft()])} className="btn-ghost flex items-center gap-2">
            <Plus className="w-4 h-4" />
            New Server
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
                    Transport: {item.transport} · Health: {item.healthStatus} · Imported tools: {item.discoveredTools?.length ?? 0}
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
                <input className="input" value={item.name} onChange={(event) => updateItem(item.id, (current) => ({ ...current, name: event.target.value }))} placeholder="MCP server name" />
                <select className="input" value={item.transport} onChange={(event) => updateItem(item.id, (current) => ({ ...current, transport: event.target.value as MCPServerConfig['transport'] }))}>
                  <option value="http_sse">http_sse</option>
                  <option value="stdio">stdio</option>
                </select>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <input className="input" value={item.endpoint ?? ''} onChange={(event) => updateItem(item.id, (current) => ({ ...current, endpoint: event.target.value }))} placeholder="Endpoint URL" />
                <input className="input" value={item.command ?? ''} onChange={(event) => updateItem(item.id, (current) => ({ ...current, command: event.target.value }))} placeholder="Command for stdio transport" />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <input className="input" value={item.argsText} onChange={(event) => updateItem(item.id, (current) => ({ ...current, argsText: event.target.value }))} placeholder="Args (comma-separated)" />
                <input className="input" value={item.authHeader ?? ''} onChange={(event) => updateItem(item.id, (current) => ({ ...current, authHeader: event.target.value }))} placeholder="Authorization header" />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <input className="input" value={item.allowedNamespacesText} onChange={(event) => updateItem(item.id, (current) => ({ ...current, allowedNamespacesText: event.target.value }))} placeholder="Allowed namespaces" />
                <input className="input" value={item.allowedToolsText} onChange={(event) => updateItem(item.id, (current) => ({ ...current, allowedToolsText: event.target.value }))} placeholder="Allowed tools" />
              </div>

              <textarea className="input min-h-[140px] font-mono text-xs" value={item.envText} onChange={(event) => updateItem(item.id, (current) => ({ ...current, envText: event.target.value }))} placeholder={'ENV_NAME=value'} />

              <div className="flex items-center gap-2 flex-wrap">
                <button onClick={() => save(item)} disabled={savingId === item.id || (isPlatformAdmin && !selectedTenant)} className="btn-primary flex items-center gap-2">
                  {savingId === item.id ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                  Save
                </button>
                <button onClick={() => syncTools(item)} disabled={syncingId === item.id || !item.enabled} className="btn-ghost flex items-center gap-2">
                  {syncingId === item.id ? <RefreshCw className="w-4 h-4 animate-spin" /> : <UploadCloud className="w-4 h-4" />}
                  Sync Tools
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
