import { useEffect, useState } from 'react'
import { Database, Plus, RefreshCw, ExternalLink, Search, Trash2 } from 'lucide-react'
import { api } from '../services/api'
import toast from 'react-hot-toast'

interface KBSource {
  id: string; source_type: string; status: string; last_sync_at?: string; sync_schedule?: string
}

export function KnowledgePage() {
  const [sources, setSources] = useState<KBSource[]>([])
  const [loading, setLoading] = useState(true)
  const [adding, setAdding] = useState(false)
  const [newSource, setNewSource] = useState({ source_type: 'confluence', domain: '', space_key: '', username: '', api_token: '' })

  const load = () => {
    setLoading(true)
    api.getKBSources()
      .then(r => setSources(r.items as KBSource[]))
      .catch(() => {})
      .finally(() => setLoading(false))
  }

  useEffect(() => { load() }, [])

  const triggerSync = async (sourceId: string) => {
    try {
      await api.triggerKBSourceSync(sourceId)
      toast.success('Ingestion triggered! Check status shortly.')
    } catch {
      toast.error('Failed to trigger ingestion')
    }
  }

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault()
    setAdding(true)
    try {
      await api.createKBSource({
        source_type: newSource.source_type,
        connection_config: newSource.source_type === 'confluence'
          ? { domain: newSource.domain, space_key: newSource.space_key, username: newSource.username, api_token: newSource.api_token }
          : { site_id: newSource.domain },
        sync_schedule: '0 2 * * *',
      })
      toast.success('Knowledge source added! Trigger an ingestion to start indexing.')
      setNewSource({ source_type: 'confluence', domain: '', space_key: '', username: '', api_token: '' })
      load()
    } catch {
      toast.error('Failed to add source')
    } finally {
      setAdding(false)
    }
  }

  const deleteSource = async (sourceId: string) => {
    try {
      await api.deleteKBSource(sourceId)
      toast.success('Knowledge source removed')
      load()
    } catch {
      toast.error('Failed to remove source')
    }
  }

  const TYPE_COLORS: Record<string, string> = {
    confluence: 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300',
    sharepoint: 'bg-teal-100 text-teal-700 dark:bg-teal-900/30 dark:text-teal-300',
    manual:     'bg-gray-100 text-gray-600 dark:bg-dark-700 dark:text-gray-300',
  }

  return (
    <div className="p-6 max-w-5xl mx-auto">
      {/* Header */}
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Knowledge Base</h1>
          <p className="text-gray-500 mt-1">Manage knowledge sources for AI grounding</p>
        </div>
        <div className="flex gap-2">
          <button onClick={load} className="btn-ghost flex items-center gap-2">
            <RefreshCw className="w-4 h-4" /> Refresh
          </button>
          <button onClick={() => setAdding(!adding)} className="btn-primary flex items-center gap-2">
            <Plus className="w-4 h-4" /> Add Source
          </button>
        </div>
      </div>

      {/* Add Source Form */}
      {adding && (
        <div className="card p-6 mb-6">
          <h3 className="font-semibold mb-4 text-gray-900 dark:text-white">Add Knowledge Source</h3>
          <form onSubmit={handleAdd} className="grid grid-cols-2 gap-4">
            <div>
              <label className="label">Source Type</label>
              <select value={newSource.source_type} onChange={e => setNewSource(s => ({ ...s, source_type: e.target.value }))}
                className="input">
                <option value="confluence">Confluence Cloud</option>
                <option value="sharepoint">SharePoint</option>
                <option value="manual">Manual Upload</option>
              </select>
            </div>
            {newSource.source_type === 'confluence' && (
              <>
                <div>
                  <label className="label">Atlassian Domain</label>
                  <input value={newSource.domain} onChange={e => setNewSource(s => ({ ...s, domain: e.target.value }))}
                    className="input" placeholder="your-company" required />
                </div>
                <div>
                  <label className="label">Space Key</label>
                  <input value={newSource.space_key} onChange={e => setNewSource(s => ({ ...s, space_key: e.target.value }))}
                    className="input" placeholder="IT" required />
                </div>
                <div>
                  <label className="label">Email / Username</label>
                  <input value={newSource.username} onChange={e => setNewSource(s => ({ ...s, username: e.target.value }))}
                    className="input" placeholder="you@company.com" required />
                </div>
                <div>
                  <label className="label">API Token</label>
                  <input type="password" value={newSource.api_token}
                    onChange={e => setNewSource(s => ({ ...s, api_token: e.target.value }))}
                    className="input" placeholder="••••••••••••" required />
                </div>
              </>
            )}
            {newSource.source_type === 'sharepoint' && (
              <div className="col-span-2">
                <label className="label">SharePoint Site ID</label>
                <input value={newSource.domain} onChange={e => setNewSource(s => ({ ...s, domain: e.target.value }))}
                  className="input" placeholder="your-company.sharepoint.com/sites/IT" required />
              </div>
            )}
            <div className="col-span-2 flex justify-end gap-2">
              <button type="button" onClick={() => setAdding(false)} className="btn-ghost">Cancel</button>
              <button type="submit" disabled={adding} className="btn-primary flex items-center gap-2">
                {adding ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
                Add &amp; Trigger Ingestion
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Source List */}
      {loading ? (
        <div className="flex items-center justify-center py-16">
          <RefreshCw className="w-6 h-6 animate-spin text-brand-500" />
        </div>
      ) : sources.length === 0 ? (
        <div className="card p-16 text-center text-gray-400">
          <Database className="w-12 h-12 mx-auto mb-4 opacity-30" />
          <p className="text-lg font-medium mb-1">No knowledge sources configured</p>
          <p className="text-sm">Add Confluence, SharePoint, or manual content to enable AI-grounded answers.</p>
        </div>
      ) : (
        <div className="space-y-4">
          {sources.map(source => (
            <div key={source.id} className="card p-5 flex items-center gap-4">
              <div className="w-10 h-10 rounded-lg bg-brand-100 dark:bg-brand-900/30 flex items-center justify-center flex-shrink-0">
                <Database className="w-5 h-5 text-brand-600 dark:text-brand-300" />
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2">
                  <span className={`badge ${TYPE_COLORS[source.source_type] ?? 'bg-gray-100 text-gray-600'}`}>
                    {source.source_type}
                  </span>
                  <span className={`badge ${source.status === 'active' ? 'bg-emerald-100 text-emerald-700' : source.status === 'error' ? 'bg-red-100 text-red-700' : 'bg-yellow-100 text-yellow-700'}`}>
                    {source.status}
                  </span>
                </div>
                <p className="text-sm font-medium mt-1 text-gray-900 dark:text-white">{source.id}</p>
                {source.last_sync_at && (
                  <p className="text-xs text-gray-400 mt-0.5">Last synced: {new Date(source.last_sync_at).toLocaleString()}</p>
                )}
              </div>
              <div className="flex items-center gap-2 flex-shrink-0">
                <button onClick={() => triggerSync(source.id)}
                  className="btn-ghost text-xs flex items-center gap-1">
                  <RefreshCw className="w-3.5 h-3.5" /> Sync
                </button>
                <button
                  onClick={() => deleteSource(source.id)}
                  className="text-gray-400 hover:text-red-500 transition-colors p-1"
                  title="Delete source"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Stats */}
      {!loading && sources.length > 0 && (
        <div className="mt-8 grid grid-cols-3 gap-4">
          {[
            { label: 'Total Sources', value: sources.length },
            { label: 'Active', value: sources.filter(s => s.status === 'active').length },
            { label: 'Last Sync', value: sources[0]?.last_sync_at ? new Date(sources[0].last_sync_at).toLocaleDateString() : 'Never' },
          ].map(({ label, value }) => (
            <div key={label} className="card p-4 text-center">
              <div className="text-2xl font-bold text-gray-900 dark:text-white">{value}</div>
              <div className="text-xs text-gray-500 mt-1">{label}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
