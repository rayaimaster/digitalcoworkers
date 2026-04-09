import { useEffect, useState } from 'react'
import { Search, Filter, RefreshCw, Shield } from 'lucide-react'
import { api } from '../services/api'
import { format } from 'date-fns'

interface AuditLog {
  id: string; eventType: string; actor: string; sessionId?: string
  userId?: string; eventData: Record<string, unknown>; createdAt: string
}

const EVENT_COLORS: Record<string, string> = {
  'session.created':     'bg-blue-100 text-blue-700',
  'session.resolved':   'bg-emerald-100 text-emerald-700',
  'session.escalated':   'bg-orange-100 text-orange-700',
  'tool.called':         'bg-purple-100 text-purple-700',
  'tool.denied':         'bg-red-100 text-red-700',
  'pii.detected':       'bg-yellow-100 text-yellow-700',
  'pii.redacted':       'bg-yellow-100 text-yellow-800',
  'auth.denied':         'bg-red-100 text-red-700',
  'sla.breached':        'bg-red-100 text-red-700',
  'ticket.created':      'bg-cyan-100 text-cyan-700',
  'message.sent':        'bg-gray-100 text-gray-600',
}

const ACTOR_COLORS: Record<string, string> = {
  agent:  'bg-brand-100 text-brand-700',
  user:   'bg-gray-100 text-gray-600',
  system: 'bg-dark-700 text-gray-300',
  admin:  'bg-purple-100 text-purple-700',
}

export function AuditPage() {
  const [logs, setLogs] = useState<AuditLog[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState('')
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)

  const load = () => {
    setLoading(true)
    const params: Record<string, string> = { page: String(page) }
    if (filter) params.eventType = filter
    api.getAuditLogs(params)
      .then(r => {
        setLogs((r.items as AuditLog[]) ?? [])
        setTotal(r.total)
      })
      .catch(() => {})
      .finally(() => setLoading(false))
  }

  useEffect(() => { load() }, [page, filter])

  const filtered = logs.filter(l =>
    !search || l.eventType.includes(search) || l.actor.includes(search) || (l.sessionId ?? '').includes(search)
  )

  return (
    <div className="p-6 max-w-7xl mx-auto">
      {/* Header */}
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Audit Logs</h1>
          <p className="text-gray-500 mt-1">{total.toLocaleString()} events recorded — immutable, tamper-evident</p>
        </div>
        <div className="flex items-center gap-2 bg-emerald-50 dark:bg-emerald-900/20 px-4 py-2 rounded-lg border border-emerald-200 dark:border-emerald-800">
          <Shield className="w-4 h-4 text-emerald-600" />
          <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400">Tamper-evident storage</span>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap gap-3 mb-4">
        <div className="relative flex-1 min-w-64">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
          <input value={search} onChange={e => setSearch(e.target.value)}
            placeholder="Search by event, actor, session…"
            className="input pl-9" />
        </div>
        <select value={filter} onChange={e => { setFilter(e.target.value); setPage(1) }}
          className="input w-48">
          <option value="">All events</option>
          <option value="session.created">session.created</option>
          <option value="session.resolved">session.resolved</option>
          <option value="session.escalated">session.escalated</option>
          <option value="tool.called">tool.called</option>
          <option value="pii.detected">pii.detected</option>
          <option value="auth.denied">auth.denied</option>
          <option value="sla.breached">sla.breached</option>
        </select>
        <button onClick={load} className="btn-ghost flex items-center gap-2">
          <RefreshCw className="w-4 h-4" /> Refresh
        </button>
      </div>

      {/* Table */}
      <div className="card overflow-hidden">
        {loading ? (
          <div className="flex items-center justify-center py-16">
            <RefreshCw className="w-6 h-6 animate-spin text-brand-500" />
          </div>
        ) : filtered.length === 0 ? (
          <div className="text-center py-16 text-gray-400">
            <Shield className="w-12 h-12 mx-auto mb-3 opacity-30" />
            <p>No audit events found</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-gray-100 dark:border-gray-700 bg-gray-50 dark:bg-dark-700/50">
                  {['Timestamp', 'Event', 'Actor', 'Session', 'Details'].map(h => (
                    <th key={h} className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wider">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 dark:divide-gray-700/50">
                {filtered.map(log => (
                  <tr key={log.id} className="hover:bg-gray-50 dark:hover:bg-dark-700/30">
                    <td className="px-4 py-3 text-gray-500 whitespace-nowrap">
                      {format(new Date(log.createdAt), 'MMM d, HH:mm:ss')}
                    </td>
                    <td className="px-4 py-3">
                      <span className={`badge ${EVENT_COLORS[log.eventType] ?? 'bg-gray-100 text-gray-600'}`}>
                        {log.eventType}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <span className={`badge ${ACTOR_COLORS[log.actor] ?? 'bg-gray-100 text-gray-600'}`}>
                        {log.actor}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-gray-400">
                      {log.sessionId ? (
                        <span className="text-brand-600 hover:underline cursor-pointer">{log.sessionId.slice(0, 10)}…</span>
                      ) : '—'}
                    </td>
                    <td className="px-4 py-3 text-xs text-gray-500 max-w-xs truncate">
                      {JSON.stringify(log.eventData ?? {}).slice(0, 60)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Pagination */}
      {total > 20 && (
        <div className="flex items-center justify-between mt-4">
          <p className="text-sm text-gray-500">
            Showing {(page - 1) * 20 + 1}–{Math.min(page * 20, total)} of {total}
          </p>
          <div className="flex gap-2">
            <button onClick={() => setPage(p => Math.max(1, p - 1))} disabled={page === 1}
              className="btn-ghost text-sm">← Prev</button>
            <button onClick={() => setPage(p => p + 1)} disabled={page * 20 >= total}
              className="btn-ghost text-sm">Next →</button>
          </div>
        </div>
      )}
    </div>
  )
}
