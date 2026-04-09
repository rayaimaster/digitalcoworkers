import { useEffect, useState } from 'react'
import { TrendingUp, Clock, CheckCircle, AlertTriangle, Bot, RefreshCw, Users } from 'lucide-react'
import { api } from '../services/api'
import { AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, BarChart, Bar } from 'recharts'
import type { DashboardSummary } from '../types/api'
import type { ManagedAgentConfig } from '@entclaw/types'

function StatCard({ icon: Icon, label, value, sub, color }: {
  icon: React.ElementType; label: string; value: string | number; sub?: string; color: string
}) {
  return (
    <div className="card p-5 flex items-start justify-between gap-4">
      <div>
        <p className="text-sm text-gray-500 dark:text-gray-400">{label}</p>
        <p className="text-3xl font-bold mt-1 text-gray-900 dark:text-white">{value}</p>
        {sub && <p className="text-xs text-gray-400 mt-1">{sub}</p>}
      </div>
      <div className={`p-3 rounded-xl ${color} flex-shrink-0`}>
        <Icon className="w-5 h-5" />
      </div>
    </div>
  )
}

const DEMO_DATA: DashboardSummary = {
  deflectionRate: 73.4, avgResponseMs: 1840, resolvedToday: 47, activeSessions: 12,
  slaCompliance: 96.2,
  topCategories: [
    { category: 'Password / Access', count: 38 },
    { category: 'VPN / Network', count: 27 },
    { category: 'Software Install', count: 19 },
    { category: 'Hardware', count: 12 },
    { category: 'Account', count: 8 },
  ],
  sessionsByDay: [
    { date: 'Mon', count: 34 }, { date: 'Tue', count: 52 }, { date: 'Wed', count: 61 },
    { date: 'Thu', count: 48 }, { date: 'Fri', count: 39 }, { date: 'Sat', count: 12 }, { date: 'Sun', count: 8 },
  ],
}

const CHART_TOOLTIP_STYLE = { backgroundColor: '#1e293b', border: 'none', borderRadius: '8px', color: '#fff', fontSize: '12px' }
const FALLBACK_AGENTS = [
  { name: 'Triage Agent', status: 'active', color: '#22c55e' },
  { name: 'Resolver Agent', status: 'active', color: '#22c55e' },
  { name: 'Escalation Agent', status: 'paused', color: '#eab308' },
]

export function DashboardPage() {
  const [data, setData] = useState<DashboardSummary>(DEMO_DATA)
  const [agentConfigs, setAgentConfigs] = useState<ManagedAgentConfig[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    Promise.allSettled([api.getDashboard(), api.getAgentConfigs()])
      .then(([dashboard, agents]) => {
        if (dashboard.status === 'fulfilled') {
          setData(dashboard.value.data as DashboardSummary)
        }
        if (agents.status === 'fulfilled') {
          setAgentConfigs(agents.value.data as ManagedAgentConfig[])
        }
      })
      .finally(() => setLoading(false))
  }, [])

  const priorityBreakdown = [
    { label: 'P1 Critical', count: 1, color: 'bg-red-500', textColor: 'text-red-600' },
    { label: 'P2 High', count: 3, color: 'bg-orange-400', textColor: 'text-orange-500' },
    { label: 'P3 Medium', count: 7, color: 'bg-yellow-400', textColor: 'text-yellow-500' },
    { label: 'P4 Low', count: 1, color: 'bg-green-400', textColor: 'text-green-500' },
  ]

  const agents = agentConfigs.length
    ? agentConfigs.map((config) => ({
      name: config.displayName,
      status: config.enabled ? 'active' : 'paused',
      color: config.enabled ? '#22c55e' : '#eab308',
    }))
    : FALLBACK_AGENTS
  const onlineCount = agents.filter((agent) => agent.status === 'active').length

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Operations Dashboard</h1>
          <p className="text-gray-500 mt-0.5">Real-time IT helpdesk performance overview</p>
        </div>
        <button onClick={() => window.location.reload()} className="btn-ghost flex items-center gap-2">
          <RefreshCw className="w-4 h-4" /> Refresh
        </button>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard icon={TrendingUp}    label="AI Deflection Rate" value={`${data.deflectionRate}%`}
          sub="Resolved by AI without human" color="bg-emerald-50 text-emerald-600 dark:bg-emerald-900/30 dark:text-emerald-400" />
        <StatCard icon={Clock}         label="Avg Response Time" value={`${Math.round(data.avgResponseMs / 1000)}s`}
          sub="End-to-end latency" color="bg-blue-50 text-blue-600 dark:bg-blue-900/30 dark:text-blue-400" />
        <StatCard icon={CheckCircle}   label="Resolved Today" value={data.resolvedToday}
          sub="+12% vs yesterday" color="bg-brand-50 text-brand-600 dark:bg-brand-900/30 dark:text-brand-400" />
        <StatCard icon={AlertTriangle} label="SLA Compliance" value={`${data.slaCompliance}%`}
          sub="P1+P2 within SLA" color="bg-purple-50 text-purple-600 dark:bg-purple-900/30 dark:text-purple-400" />
      </div>

      {/* Active Sessions */}
      <div className="card p-5">
        <div className="flex items-center justify-between mb-4">
          <h3 className="font-semibold text-gray-900 dark:text-white">Active Sessions by Priority</h3>
          <a href="/sessions" className="text-sm text-brand-600 hover:text-brand-700 font-medium">View all →</a>
        </div>
        <div className="flex gap-3 flex-wrap">
          {priorityBreakdown.map(({ label, count, color, textColor }) => (
            <div key={label} className="flex items-center gap-2 px-4 py-2 rounded-lg border border-gray-100 dark:border-gray-700 bg-gray-50 dark:bg-dark-700">
              <div className={`w-2.5 h-2.5 rounded-full ${color}`} />
              <span className="text-sm font-medium text-gray-700 dark:text-gray-300">{label}</span>
              <span className={`text-sm font-bold ${textColor}`}>{count}</span>
            </div>
          ))}
        </div>
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Sessions by Day */}
        <div className="card p-5">
          <h3 className="font-semibold text-gray-900 dark:text-white mb-4">Sessions This Week</h3>
          <ResponsiveContainer width="100%" height={220}>
            <AreaChart data={data.sessionsByDay} margin={{ top: 5, right: 10, left: -20, bottom: 0 }}>
              <defs>
                <linearGradient id="gSessions" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%"  stopColor="#6366f1" stopOpacity={0.25} />
                  <stop offset="95%" stopColor="#6366f1" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" />
              <XAxis dataKey="date" tick={{ fontSize: 11 }} />
              <YAxis tick={{ fontSize: 11 }} />
              <Tooltip contentStyle={CHART_TOOLTIP_STYLE} />
              <Area type="monotone" dataKey="count" stroke="#6366f1" strokeWidth={2} fill="url(#gSessions)" />
            </AreaChart>
          </ResponsiveContainer>
        </div>

        {/* Top Categories */}
        <div className="card p-5">
          <h3 className="font-semibold text-gray-900 dark:text-white mb-4">Top IT Categories</h3>
          <ResponsiveContainer width="100%" height={220}>
            <BarChart data={data.topCategories} layout="vertical" margin={{ top: 0, right: 20, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" />
              <XAxis type="number" tick={{ fontSize: 11 }} />
              <YAxis dataKey="category" type="category" tick={{ fontSize: 10 }} width={130} />
              <Tooltip contentStyle={CHART_TOOLTIP_STYLE} />
              <Bar dataKey="count" fill="#6366f1" radius={[0, 4, 4, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* AI Agents */}
      <div className="card p-5">
        <div className="flex items-center gap-2 mb-4">
          <Bot className="w-5 h-5 text-brand-500" />
          <h3 className="font-semibold text-gray-900 dark:text-white">Active AI Agents</h3>
          <span className="ml-auto badge bg-emerald-50 text-emerald-600 dark:bg-emerald-900/30 dark:text-emerald-400">
            {onlineCount} of {agents.length} online
          </span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          {agents.map(({ name, status, color }) => (
            <div key={name} className="flex items-center gap-3 p-3 rounded-lg border border-gray-100 dark:border-gray-700">
              <div className="relative">
                <div className="w-8 h-8 rounded-full bg-brand-100 dark:bg-brand-900 flex items-center justify-center">
                  <Bot className="w-4 h-4 text-brand-600 dark:text-brand-300" />
                </div>
                <div className="absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full border-2 border-white dark:border-dark-800" style={{ backgroundColor: color }} />
              </div>
              <div>
                <div className="text-sm font-medium text-gray-900 dark:text-white">{name}</div>
                <div className="text-xs capitalize" style={{ color }}>{status}</div>
              </div>
            </div>
          ))}
        </div>
      </div>

      {loading && (
        <div className="absolute inset-0 bg-white/50 dark:bg-dark-900/50 flex items-center justify-center">
          <RefreshCw className="w-6 h-6 animate-spin text-brand-500" />
        </div>
      )}
    </div>
  )
}
