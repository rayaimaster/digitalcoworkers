import { useEffect, useMemo, useState } from 'react'
import { Plus, RefreshCw, Save, ShieldCheck, Trash2, Wrench } from 'lucide-react'
import toast from 'react-hot-toast'
import type { ChannelId } from '@entclaw/types'
import type { ManagedToolCatalogItem } from '../types/api'
import { api } from '../services/api'

type ToolDraft = ManagedToolCatalogItem & {
  requiredPermissionsText: string
  auditEventsText: string
}

const CHANNELS: ChannelId[] = ['web', 'slack', 'teams', 'email']
const CATEGORIES = ['knowledge', 'itsm', 'directory', 'infra', 'workflow'] as const
const INPUT_SENSITIVITY = ['public', 'internal', 'restricted'] as const
const RISK_LEVELS = ['low', 'medium', 'high', 'critical'] as const

function emptyDraft(): ToolDraft {
  return {
    name: '',
    description: '',
    enabled: true,
    source: 'custom',
    runtimeAvailable: false,
    updatedAt: new Date().toISOString(),
    updatedBy: '',
    policy: {
      toolName: '',
      category: 'workflow',
      requiredPermissions: [],
      requiresApproval: false,
      destructive: false,
      tenantScoped: true,
      timeoutMs: 10000,
      rateLimitPerMinute: 10,
      inputSensitivity: 'internal',
      mcpNamespace: 'custom',
      allowedChannels: ['web', 'slack', 'teams', 'email'],
      riskLevel: 'low',
      auditEvents: ['tool.called'],
    },
    requiredPermissionsText: '',
    auditEventsText: 'tool.called',
  }
}

function toDraft(tool: ManagedToolCatalogItem): ToolDraft {
  return {
    ...tool,
    policy: {
      ...tool.policy,
      requiredPermissions: [...tool.policy.requiredPermissions],
      allowedChannels: tool.policy.allowedChannels ? [...tool.policy.allowedChannels] : [],
      auditEvents: [...tool.policy.auditEvents],
    },
    requiredPermissionsText: tool.policy.requiredPermissions.join(', '),
    auditEventsText: tool.policy.auditEvents.join(', '),
  }
}

function splitList(value: string) {
  return value
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean)
}

function formatDate(value: string) {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString()
}

export function ToolsPage() {
  const [tools, setTools] = useState<ManagedToolCatalogItem[]>([])
  const [draft, setDraft] = useState<ToolDraft>(emptyDraft())
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [deleting, setDeleting] = useState(false)

  const load = async (selectedName?: string) => {
    setLoading(true)
    try {
      const response = await api.getToolCatalog()
      const items = response.data as ManagedToolCatalogItem[]
      setTools(items)

      if (selectedName) {
        const match = items.find((item) => item.name === selectedName)
        if (match) {
          setDraft(toDraft(match))
          return
        }
      }

      if (draft.name) {
        const match = items.find((item) => item.name === draft.name)
        if (match) {
          setDraft(toDraft(match))
          return
        }
      }

      if (!draft.name && items.length > 0) {
        setDraft(toDraft(items[0]))
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load tool catalog')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
  }, [])

  const enabledCount = useMemo(
    () => tools.filter((tool) => tool.enabled).length,
    [tools]
  )
  const approvalCount = useMemo(
    () => tools.filter((tool) => tool.policy.requiresApproval).length,
    [tools]
  )
  const customCount = useMemo(
    () => tools.filter((tool) => tool.source === 'custom').length,
    [tools]
  )

  const createNew = () => {
    setDraft(emptyDraft())
  }

  const toggleChannel = (channel: ChannelId) => {
    setDraft((current: ToolDraft) => {
      const channels = new Set(current.policy.allowedChannels ?? [])
      if (channels.has(channel)) {
        channels.delete(channel)
      } else {
        channels.add(channel)
      }

      return {
        ...current,
        policy: {
          ...current.policy,
          allowedChannels: [...channels],
        },
      }
    })
  }

  const saveTool = async () => {
    if (!draft.name.trim()) {
      toast.error('Tool name is required')
      return
    }

    setSaving(true)
    try {
      const response = await api.upsertToolCatalogItem({
        name: draft.name.trim(),
        description: draft.description.trim(),
        enabled: draft.enabled,
        policy: {
          ...draft.policy,
          toolName: draft.name.trim(),
          requiredPermissions: splitList(draft.requiredPermissionsText),
          auditEvents: splitList(draft.auditEventsText),
          allowedChannels: draft.policy.allowedChannels ?? [],
          mcpNamespace: draft.policy.mcpNamespace?.trim() || undefined,
        },
      })
      const updated = response.data as ManagedToolCatalogItem
      toast.success(`${updated.name} saved`)
      await load(updated.name)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save tool')
    } finally {
      setSaving(false)
    }
  }

  const deleteTool = async () => {
    if (!draft.name) return
    setDeleting(true)
    try {
      const response = await api.deleteToolCatalogItem(draft.name)
      const reset = response.data as ManagedToolCatalogItem | null
      toast.success(draft.source === 'builtin' ? 'Tool reset to default' : 'Tool deleted')
      await load(reset?.name)
      if (!reset && tools.length > 1) {
        const next = tools.find((tool) => tool.name !== draft.name)
        if (next) {
          setDraft(toDraft(next))
        } else {
          createNew()
        }
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to update tool')
    } finally {
      setDeleting(false)
    }
  }

  const isExistingTool = tools.some((tool) => tool.name === draft.name)

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Tool Catalog</h1>
          <p className="text-gray-500 mt-1">
            Manage runtime-visible tools, policy guardrails, approval requirements, and channel access.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={createNew} className="btn-ghost flex items-center gap-2">
            <Plus className="w-4 h-4" />
            New Tool
          </button>
          <button onClick={() => load(draft.name)} className="btn-ghost flex items-center gap-2" disabled={loading}>
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="card p-5">
          <div className="text-sm text-gray-500 dark:text-gray-400">Enabled Tools</div>
          <div className="text-3xl font-bold mt-2 text-gray-900 dark:text-white">{enabledCount}</div>
          <div className="text-xs text-gray-400 mt-1">of {tools.length || 0} catalog entries</div>
        </div>
        <div className="card p-5">
          <div className="text-sm text-gray-500 dark:text-gray-400">Approval Gated</div>
          <div className="text-3xl font-bold mt-2 text-gray-900 dark:text-white">{approvalCount}</div>
          <div className="text-xs text-gray-400 mt-1">tools that pause for operator approval</div>
        </div>
        <div className="card p-5">
          <div className="text-sm text-gray-500 dark:text-gray-400">Custom Entries</div>
          <div className="text-3xl font-bold mt-2 text-gray-900 dark:text-white">{customCount}</div>
          <div className="text-xs text-gray-400 mt-1">tenant-defined catalog additions</div>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-[1.25fr_0.9fr] gap-6">
        <div className="card p-6 space-y-5">
          <div className="flex items-start justify-between gap-4 flex-wrap">
            <div>
              <div className="flex items-center gap-2">
                <Wrench className="w-4 h-4 text-brand-500" />
                <h2 className="font-semibold text-gray-900 dark:text-white">
                  {isExistingTool ? `Edit ${draft.name}` : 'Create Tool Catalog Entry'}
                </h2>
              </div>
              <p className="text-sm text-gray-500 mt-2">
                Built-in tools can be tuned and reset. Custom entries are useful for governance placeholders or future MCP integrations.
              </p>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <span className={`badge ${draft.runtimeAvailable ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300' : 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300'}`}>
                {draft.runtimeAvailable ? 'Runtime Available' : 'Catalog Only'}
              </span>
              <span className="badge bg-gray-100 text-gray-700 dark:bg-dark-700 dark:text-gray-200">
                {draft.source === 'builtin' ? 'Builtin' : 'Custom'}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="label">Tool Name</label>
              <input
                className="input"
                value={draft.name}
                disabled={isExistingTool}
                placeholder="cmdb_lookup"
                onChange={(event) => setDraft((current: ToolDraft) => ({
                  ...current,
                  name: event.target.value,
                  policy: {
                    ...current.policy,
                    toolName: event.target.value,
                  },
                }))}
              />
            </div>
            <div>
              <label className="label">MCP Namespace</label>
              <input
                className="input"
                value={draft.policy.mcpNamespace ?? ''}
                placeholder="workflow"
                onChange={(event) => setDraft((current: ToolDraft) => ({
                  ...current,
                  policy: {
                    ...current.policy,
                    mcpNamespace: event.target.value,
                  },
                }))}
              />
            </div>
          </div>

          <div>
            <label className="label">Description</label>
            <textarea
              className="input min-h-[88px]"
              value={draft.description}
              placeholder="Describe what this tool does and when it should be used."
              onChange={(event) => setDraft((current: ToolDraft) => ({ ...current, description: event.target.value }))}
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
            <div>
              <label className="label">Category</label>
              <select
                className="input"
                value={draft.policy.category}
                onChange={(event) => setDraft((current: ToolDraft) => ({
                  ...current,
                  policy: {
                    ...current.policy,
                    category: event.target.value as ToolDraft['policy']['category'],
                  },
                }))}
              >
                {CATEGORIES.map((category) => (
                  <option key={category} value={category}>{category}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="label">Risk Level</label>
              <select
                className="input"
                value={draft.policy.riskLevel}
                onChange={(event) => setDraft((current: ToolDraft) => ({
                  ...current,
                  policy: {
                    ...current.policy,
                    riskLevel: event.target.value as ToolDraft['policy']['riskLevel'],
                  },
                }))}
              >
                {RISK_LEVELS.map((risk) => (
                  <option key={risk} value={risk}>{risk}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="label">Input Sensitivity</label>
              <select
                className="input"
                value={draft.policy.inputSensitivity ?? 'internal'}
                onChange={(event) => setDraft((current: ToolDraft) => ({
                  ...current,
                  policy: {
                    ...current.policy,
                    inputSensitivity: event.target.value as ToolDraft['policy']['inputSensitivity'],
                  },
                }))}
              >
                {INPUT_SENSITIVITY.map((level) => (
                  <option key={level} value={level}>{level}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="label">Timeout (ms)</label>
              <input
                className="input"
                type="number"
                min={1000}
                max={300000}
                value={draft.policy.timeoutMs}
                onChange={(event) => setDraft((current: ToolDraft) => ({
                  ...current,
                  policy: {
                    ...current.policy,
                    timeoutMs: Number(event.target.value || 10000),
                  },
                }))}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="label">Required Permissions</label>
              <input
                className="input"
                value={draft.requiredPermissionsText}
                placeholder="manage_agents, escalate_session"
                onChange={(event) => setDraft((current: ToolDraft) => ({ ...current, requiredPermissionsText: event.target.value }))}
              />
            </div>
            <div>
              <label className="label">Audit Events</label>
              <input
                className="input"
                value={draft.auditEventsText}
                placeholder="tool.called, approval.requested"
                onChange={(event) => setDraft((current: ToolDraft) => ({ ...current, auditEventsText: event.target.value }))}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="label">Rate Limit / Min</label>
              <input
                className="input"
                type="number"
                min={1}
                max={1000}
                value={draft.policy.rateLimitPerMinute ?? 10}
                onChange={(event) => setDraft((current: ToolDraft) => ({
                  ...current,
                  policy: {
                    ...current.policy,
                    rateLimitPerMinute: Number(event.target.value || 10),
                  },
                }))}
              />
            </div>
            <label className="flex items-center gap-3 text-sm text-gray-700 dark:text-gray-300 pt-8">
              <input
                type="checkbox"
                checked={draft.enabled}
                onChange={(event) => setDraft((current: ToolDraft) => ({ ...current, enabled: event.target.checked }))}
              />
              Enabled
            </label>
            <label className="flex items-center gap-3 text-sm text-gray-700 dark:text-gray-300 pt-8">
              <input
                type="checkbox"
                checked={draft.policy.requiresApproval}
                onChange={(event) => setDraft((current: ToolDraft) => ({
                  ...current,
                  policy: {
                    ...current.policy,
                    requiresApproval: event.target.checked,
                  },
                }))}
              />
              Requires Approval
            </label>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <label className="flex items-center gap-3 text-sm text-gray-700 dark:text-gray-300">
              <input
                type="checkbox"
                checked={draft.policy.destructive}
                onChange={(event) => setDraft((current: ToolDraft) => ({
                  ...current,
                  policy: {
                    ...current.policy,
                    destructive: event.target.checked,
                  },
                }))}
              />
              Destructive Action
            </label>
            <label className="flex items-center gap-3 text-sm text-gray-700 dark:text-gray-300">
              <input
                type="checkbox"
                checked={draft.policy.tenantScoped}
                onChange={(event) => setDraft((current: ToolDraft) => ({
                  ...current,
                  policy: {
                    ...current.policy,
                    tenantScoped: event.target.checked,
                  },
                }))}
              />
              Tenant Scoped
            </label>
          </div>

          <div>
            <div className="label">Allowed Channels</div>
            <div className="flex flex-wrap gap-3">
              {CHANNELS.map((channel) => (
                <label key={channel} className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
                  <input
                    type="checkbox"
                    checked={(draft.policy.allowedChannels ?? []).includes(channel)}
                    onChange={() => toggleChannel(channel)}
                  />
                  {channel}
                </label>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 flex-wrap border-t border-gray-100 dark:border-gray-700 pt-5">
            <div className="text-xs text-gray-400">
              Last updated {draft.updatedAt ? formatDate(draft.updatedAt) : 'just now'}{draft.updatedBy ? ` by ${draft.updatedBy}` : ''}
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              {isExistingTool && (
                <button
                  onClick={deleteTool}
                  disabled={deleting}
                  className="btn-ghost flex items-center gap-2 text-red-600 dark:text-red-300"
                >
                  <Trash2 className="w-4 h-4" />
                  {draft.source === 'builtin' ? 'Reset to Default' : 'Delete Tool'}
                </button>
              )}
              <button onClick={saveTool} disabled={saving} className="btn-primary flex items-center gap-2">
                <Save className="w-4 h-4" />
                {saving ? 'Saving...' : 'Save Tool'}
              </button>
            </div>
          </div>
        </div>

        <div className="space-y-4">
          {loading ? (
            <div className="card p-10 flex items-center justify-center">
              <RefreshCw className="w-6 h-6 animate-spin text-brand-500" />
            </div>
          ) : tools.map((tool) => (
            <button
              key={tool.name}
              type="button"
              onClick={() => setDraft(toDraft(tool))}
              className={`card w-full p-5 text-left transition-colors ${
                draft.name === tool.name
                  ? 'border-brand-300 bg-brand-50/70 dark:bg-brand-900/20'
                  : ''
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-2">
                  <div className="flex items-center gap-2 flex-wrap">
                    <div className="font-semibold text-gray-900 dark:text-white">{tool.name}</div>
                    <span className={`badge ${tool.enabled ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300' : 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300'}`}>
                      {tool.enabled ? 'Enabled' : 'Disabled'}
                    </span>
                    {tool.policy.requiresApproval && (
                      <span className="badge bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-300">
                        Approval
                      </span>
                    )}
                  </div>
                  <p className="text-sm text-gray-500 dark:text-gray-400">{tool.description}</p>
                  <div className="flex items-center gap-2 flex-wrap text-xs text-gray-400">
                    <span>{tool.policy.category}</span>
                    <span>•</span>
                    <span>{tool.policy.riskLevel}</span>
                    <span>•</span>
                    <span>{tool.runtimeAvailable ? 'runtime-backed' : 'catalog-only'}</span>
                  </div>
                </div>
                <ShieldCheck className="w-4 h-4 text-brand-500 flex-shrink-0 mt-0.5" />
              </div>
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}
