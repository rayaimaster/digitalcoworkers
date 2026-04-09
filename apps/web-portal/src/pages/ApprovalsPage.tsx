import { useEffect, useState } from 'react'
import { CheckCircle2, RefreshCw, ShieldAlert, XCircle } from 'lucide-react'
import toast from 'react-hot-toast'
import { api } from '../services/api'
import type { ApprovalRequest } from '../types/api'

export function ApprovalsPage() {
  const [approvals, setApprovals] = useState<ApprovalRequest[]>([])
  const [loading, setLoading] = useState(true)

  const load = async () => {
    setLoading(true)
    try {
      const response = await api.getApprovals()
      setApprovals(response.data as ApprovalRequest[])
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load approvals')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
  }, [])

  const resolve = async (id: string, status: 'approved' | 'denied') => {
    try {
      await api.resolveApproval({ id, status })
      toast.success(`Approval ${status}`)
      await load()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : `Failed to mark approval ${status}`)
    }
  }

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Approval Queue</h1>
          <p className="text-gray-500 mt-1">Review destructive or high-risk tool requests before execution proceeds.</p>
        </div>
        <button onClick={load} className="btn-ghost flex items-center gap-2" disabled={loading}>
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      <div className="space-y-4">
        {approvals.map((approval) => (
          <div key={approval.id} className="card p-5 space-y-4">
            <div className="flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-amber-500" />
              <div className="font-semibold text-gray-900 dark:text-white">{approval.toolName}</div>
              <span className="badge bg-amber-100 text-amber-700">{approval.status}</span>
            </div>
            <div className="text-sm text-gray-500">
              Session {approval.sessionId} · Risk {approval.riskLevel} · Requested by {approval.requestedByAgent}
            </div>
            <div className="text-sm text-gray-700 dark:text-gray-300">{approval.justification}</div>
            {approval.status === 'pending' && (
              <div className="flex items-center gap-2">
                <button onClick={() => resolve(approval.id, 'approved')} className="btn-primary flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4" />
                  Approve
                </button>
                <button onClick={() => resolve(approval.id, 'denied')} className="btn-ghost flex items-center gap-2">
                  <XCircle className="w-4 h-4" />
                  Deny
                </button>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  )
}
