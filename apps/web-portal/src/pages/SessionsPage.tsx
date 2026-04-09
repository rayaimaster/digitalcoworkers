import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { RefreshCw, MessageSquare, ArrowRight } from 'lucide-react'
import { api } from '../services/api'
import type { SessionListItem } from '../types/api'

const PRIORITY_STYLES: Record<number, string> = {
  1: 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-300',
  2: 'bg-orange-100 text-orange-700 dark:bg-orange-900/30 dark:text-orange-300',
  3: 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300',
  4: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300',
}

function formatDate(value: string) {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString()
}

export function SessionsPage() {
  const [sessions, setSessions] = useState<SessionListItem[]>([])
  const [loading, setLoading] = useState(true)

  const loadSessions = async () => {
    setLoading(true)
    try {
      const response = await api.getSessions('default')
      setSessions(response.data as SessionListItem[])
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadSessions().catch(() => setLoading(false))
  }, [])

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-6">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Active Sessions</h1>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
            Current conversations tracked in the Redis session store.
          </p>
        </div>
        <button onClick={() => loadSessions()} className="btn-ghost flex items-center gap-2" disabled={loading}>
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      <div className="card overflow-hidden">
        {sessions.length === 0 ? (
          <div className="p-10 text-center text-sm text-gray-500 dark:text-gray-400">
            {loading ? 'Loading sessions...' : 'No active sessions found yet.'}
          </div>
        ) : (
          <div className="divide-y divide-gray-100 dark:divide-gray-700">
            {sessions.map((session) => (
              <div key={session.id} className="p-5 flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
                <div className="space-y-2 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-semibold text-gray-900 dark:text-white">
                      {session.id}
                    </span>
                    <span className={`badge ${PRIORITY_STYLES[session.priority] ?? PRIORITY_STYLES[3]}`}>
                      P{session.priority}
                    </span>
                    <span className="badge bg-gray-100 text-gray-600 dark:bg-dark-700 dark:text-gray-300">
                      {session.state}
                    </span>
                    <span className="badge bg-brand-50 text-brand-600 dark:bg-brand-900/30 dark:text-brand-300">
                      {session.channel}
                    </span>
                  </div>
                  <div className="text-sm text-gray-500 dark:text-gray-400 flex flex-wrap gap-x-4 gap-y-1">
                    <span>Tenant: {session.tenantId}</span>
                    <span>Created: {formatDate(session.createdAt)}</span>
                    <span>Updated: {formatDate(session.updatedAt)}</span>
                  </div>
                </div>

                <Link
                  to={`/sessions/${session.id}`}
                  className="btn-primary inline-flex items-center justify-center gap-2 md:self-stretch"
                >
                  <MessageSquare className="w-4 h-4" />
                  Open Session
                  <ArrowRight className="w-4 h-4" />
                </Link>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
