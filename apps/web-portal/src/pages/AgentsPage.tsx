import { useEffect, useMemo, useState } from 'react'
import { Bot, RefreshCw, Save, RotateCcw, Wrench, ShieldCheck } from 'lucide-react'
import { Link } from 'react-router-dom'
import toast from 'react-hot-toast'
import type { AgentType, ManagedAgentConfig } from '@entclaw/types'
import type { AgentConfigUpdateRequest, ManagedToolCatalogItem, Skill } from '../types/api'
import { api } from '../services/api'

interface AgentDraft extends ManagedAgentConfig {
  allowedToolsText: string
  fallbackChainText: string
}

const PROVIDERS = ['openai', 'azure-openai', 'ollama', 'vllm', 'lmstudio']

function toDraft(config: ManagedAgentConfig): AgentDraft {
  return {
    ...config,
    allowedToolsText: config.allowedTools.join(', '),
    fallbackChainText: config.fallbackChain.join(', '),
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

export function AgentsPage() {
  const [drafts, setDrafts] = useState<AgentDraft[]>([])
  const [toolCatalog, setToolCatalog] = useState<ManagedToolCatalogItem[]>([])
  const [skillCatalog, setSkillCatalog] = useState<Skill[]>([])
  const [loading, setLoading] = useState(true)
  const [savingAgent, setSavingAgent] = useState<AgentType | null>(null)
  const [resettingAgent, setResettingAgent] = useState<AgentType | null>(null)

  const load = async () => {
    setLoading(true)
    try {
      const [configs, tools, skills] = await Promise.all([
        api.getAgentConfigs(),
        api.getAgentTools(),
        api.getSkills(),
      ])
      setDrafts((configs.data as ManagedAgentConfig[]).map(toDraft))
      setToolCatalog(tools.data as ManagedToolCatalogItem[])
      setSkillCatalog(skills.data as Skill[])
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load agent configs')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
  }, [])

  const activeCount = useMemo(
    () => drafts.filter((draft) => draft.enabled).length,
    [drafts]
  )

  const updateDraft = (agentType: AgentType, updater: (draft: AgentDraft) => AgentDraft) => {
    setDrafts((current) => current.map((draft) => (
      draft.agentType === agentType ? updater(draft) : draft
    )))
  }

  const saveAgent = async (draft: AgentDraft) => {
    setSavingAgent(draft.agentType)
    try {
      const payload: AgentConfigUpdateRequest = {
        enabled: draft.enabled,
        systemPrompt: draft.systemPrompt,
        modelProvider: draft.modelProvider,
        modelName: draft.modelName,
        fallbackChain: splitList(draft.fallbackChainText),
        allowedTools: splitList(draft.allowedToolsText),
        skills: draft.skills ?? [],
        maxIterations: draft.maxIterations,
        confidenceThreshold: draft.confidenceThreshold,
        loopConfig: draft.loopConfig,
      }
      const response = await api.updateAgentConfig(draft.agentType, payload)
      const updated = toDraft(response.data as ManagedAgentConfig)
      setDrafts((current) => current.map((item) => item.agentType === updated.agentType ? updated : item))
      toast.success(`${updated.displayName} updated`)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to update agent')
    } finally {
      setSavingAgent(null)
    }
  }

  const resetAgent = async (agentType: AgentType) => {
    setResettingAgent(agentType)
    try {
      const response = await api.resetAgentConfig(agentType)
      const updated = toDraft(response.data as ManagedAgentConfig)
      setDrafts((current) => current.map((item) => item.agentType === updated.agentType ? updated : item))
      toast.success(`${updated.displayName} reset to defaults`)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to reset agent')
    } finally {
      setResettingAgent(null)
    }
  }

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">AI Agent Control</h1>
          <p className="text-gray-500 mt-1">
            Tune routing, model selection, prompts, and tool access for each production agent.
          </p>
        </div>
        <button onClick={load} className="btn-ghost flex items-center gap-2" disabled={loading}>
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="card p-5">
          <div className="text-sm text-gray-500 dark:text-gray-400">Enabled Agents</div>
          <div className="text-3xl font-bold mt-2 text-gray-900 dark:text-white">{activeCount}</div>
          <div className="text-xs text-gray-400 mt-1">of {drafts.length || 3} configured agents</div>
        </div>
        <div className="card p-5">
          <div className="text-sm text-gray-500 dark:text-gray-400">Available Tools</div>
          <div className="text-3xl font-bold mt-2 text-gray-900 dark:text-white">{toolCatalog.filter((tool) => tool.enabled).length}</div>
          <div className="text-xs text-gray-400 mt-1">selectively assignable per agent</div>
        </div>
        <div className="card p-5">
          <div className="text-sm text-gray-500 dark:text-gray-400">Control Surface</div>
          <div className="text-3xl font-bold mt-2 text-gray-900 dark:text-white">Live</div>
          <div className="text-xs text-gray-400 mt-1">backed by gateway admin APIs</div>
        </div>
      </div>

      {toolCatalog.length > 0 && (
        <div className="card p-5">
          <div className="flex items-center gap-2 mb-4">
            <Wrench className="w-4 h-4 text-brand-500" />
            <h2 className="font-semibold text-gray-900 dark:text-white">Tool Catalog</h2>
          </div>
          <div className="flex items-center justify-between gap-4 mb-4 flex-wrap">
            <p className="text-sm text-gray-500 dark:text-gray-400">
              Enabled tools are available for agent assignment. Edit policies in the dedicated Tool Catalog console.
            </p>
            <Link to="/tools" className="btn-ghost text-sm">Manage Tools</Link>
          </div>
          <div className="flex flex-wrap gap-2">
            {toolCatalog.map((tool) => (
              <span
                key={tool.name}
                title={`${tool.description} (${tool.enabled ? 'enabled' : 'disabled'})`}
                className={`badge ${
                  tool.enabled
                    ? 'bg-gray-100 text-gray-700 dark:bg-dark-700 dark:text-gray-200'
                    : 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300'
                }`}
              >
                {tool.name}
              </span>
            ))}
          </div>
        </div>
      )}

      {skillCatalog.length > 0 && (
        <div className="card p-5">
          <div className="flex items-center gap-2 mb-4">
            <ShieldCheck className="w-4 h-4 text-brand-500" />
            <h2 className="font-semibold text-gray-900 dark:text-white">Skill Catalog</h2>
          </div>
          <div className="flex flex-wrap gap-2">
            {skillCatalog.map((skill) => (
              <span
                key={skill.id}
                title={skill.description}
                className="badge bg-brand-50 text-brand-700 dark:bg-brand-900/30 dark:text-brand-300"
              >
                {skill.name}
              </span>
            ))}
          </div>
        </div>
      )}

      {loading ? (
        <div className="card p-12 flex items-center justify-center">
          <RefreshCw className="w-6 h-6 animate-spin text-brand-500" />
        </div>
      ) : (
        <div className="space-y-6">
          {drafts.map((draft) => (
            <div key={draft.agentType} className="card p-6 space-y-5">
              <div className="flex items-start justify-between gap-4 flex-wrap">
                <div className="min-w-0">
                  <div className="flex items-center gap-3 flex-wrap">
                    <div className="w-10 h-10 rounded-xl bg-brand-100 dark:bg-brand-900/30 flex items-center justify-center">
                      <Bot className="w-5 h-5 text-brand-600 dark:text-brand-300" />
                    </div>
                    <div>
                      <h2 className="text-lg font-semibold text-gray-900 dark:text-white">{draft.displayName}</h2>
                      <p className="text-sm text-gray-500 dark:text-gray-400">{draft.description}</p>
                    </div>
                    <span className={`badge ${draft.enabled ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300' : 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300'}`}>
                      {draft.enabled ? 'Enabled' : 'Paused'}
                    </span>
                  </div>
                  <div className="text-xs text-gray-400 mt-3">
                    Last updated {formatDate(draft.updatedAt)}{draft.updatedBy ? ` by ${draft.updatedBy}` : ''}
                  </div>
                </div>

                <label className="flex items-center gap-3 text-sm text-gray-700 dark:text-gray-300">
                  <span className="inline-flex items-center gap-1">
                    <ShieldCheck className="w-4 h-4 text-brand-500" />
                    Enabled
                  </span>
                  <input
                    type="checkbox"
                    checked={draft.enabled}
                    onChange={(event) => updateDraft(draft.agentType, (current) => ({
                      ...current,
                      enabled: event.target.checked,
                    }))}
                    className="h-4 w-4 rounded border-gray-300 text-brand-600 focus:ring-brand-500"
                  />
                </label>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
                <div>
                  <label className="label">Model Provider</label>
                  <select
                    value={draft.modelProvider}
                    onChange={(event) => updateDraft(draft.agentType, (current) => ({ ...current, modelProvider: event.target.value }))}
                    className="input"
                  >
                    {PROVIDERS.map((provider) => (
                      <option key={provider} value={provider}>{provider}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="label">Model Name</label>
                  <input
                    value={draft.modelName}
                    onChange={(event) => updateDraft(draft.agentType, (current) => ({ ...current, modelName: event.target.value }))}
                    className="input"
                    placeholder="gpt-4o-mini"
                  />
                </div>
                <div>
                  <label className="label">Max Iterations</label>
                  <input
                    type="number"
                    min={1}
                    max={50}
                    value={draft.maxIterations}
                    onChange={(event) => updateDraft(draft.agentType, (current) => ({ ...current, maxIterations: Number(event.target.value) || current.maxIterations }))}
                    className="input"
                  />
                </div>
                <div>
                  <label className="label">Confidence Threshold</label>
                  <input
                    type="number"
                    min={0}
                    max={1}
                    step="0.05"
                    value={draft.confidenceThreshold}
                    onChange={(event) => updateDraft(draft.agentType, (current) => ({ ...current, confidenceThreshold: Number(event.target.value) }))}
                    className="input"
                  />
                </div>
              </div>

              <div>
                <label className="label">System Prompt</label>
                <textarea
                  value={draft.systemPrompt}
                  onChange={(event) => updateDraft(draft.agentType, (current) => ({ ...current, systemPrompt: event.target.value }))}
                  className="input min-h-[140px] py-3"
                />
              </div>

              <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
                <div>
                  <label className="label">Allowed Tools</label>
                  <input
                    value={draft.allowedToolsText}
                    onChange={(event) => updateDraft(draft.agentType, (current) => ({ ...current, allowedToolsText: event.target.value }))}
                    className="input"
                    placeholder="kb_search, ticket_create"
                  />
                </div>
                <div>
                  <label className="label">Fallback Chain</label>
                  <input
                    value={draft.fallbackChainText}
                    onChange={(event) => updateDraft(draft.agentType, (current) => ({ ...current, fallbackChainText: event.target.value }))}
                    className="input"
                    placeholder="gpt-4o-mini, gpt-4.1-mini"
                  />
                </div>
              </div>

              {skillCatalog.length > 0 && (
                <div>
                  <label className="label">Bound Skills</label>
                  <div className="flex flex-wrap gap-2">
                    {skillCatalog.map((skill) => {
                      const selected = (draft.skills ?? []).includes(skill.id)
                      return (
                        <label
                          key={skill.id}
                          className={`inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm transition-colors ${
                            selected
                              ? 'border-brand-300 bg-brand-50 text-brand-700 dark:border-brand-700 dark:bg-brand-900/30 dark:text-brand-300'
                              : 'border-gray-200 bg-white text-gray-600 dark:border-gray-700 dark:bg-dark-800 dark:text-gray-300'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={selected}
                            onChange={(event) => updateDraft(draft.agentType, (current) => ({
                              ...current,
                              skills: event.target.checked
                                ? [...new Set([...(current.skills ?? []), skill.id])]
                                : (current.skills ?? []).filter((skillId) => skillId !== skill.id),
                            }))}
                            className="h-4 w-4 rounded border-gray-300 text-brand-600 focus:ring-brand-500"
                          />
                          <span>{skill.name}</span>
                        </label>
                      )
                    })}
                  </div>
                  <div className="text-xs text-gray-400 mt-2">
                    Bound skills extend the live system prompt and allowed tools for this agent at runtime.
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">
                <div>
                  <label className="label">Repeat Threshold</label>
                  <input
                    type="number"
                    min={1}
                    max={10}
                    value={draft.loopConfig.genericRepeatThreshold}
                    onChange={(event) => updateDraft(draft.agentType, (current) => ({
                      ...current,
                      loopConfig: { ...current.loopConfig, genericRepeatThreshold: Number(event.target.value) || current.loopConfig.genericRepeatThreshold },
                    }))}
                    className="input"
                  />
                </div>
                <div>
                  <label className="label">Ping-Pong Cycles</label>
                  <input
                    type="number"
                    min={1}
                    max={10}
                    value={draft.loopConfig.pingPongCycles}
                    onChange={(event) => updateDraft(draft.agentType, (current) => ({
                      ...current,
                      loopConfig: { ...current.loopConfig, pingPongCycles: Number(event.target.value) || current.loopConfig.pingPongCycles },
                    }))}
                    className="input"
                  />
                </div>
                <div>
                  <label className="label">No-Progress Threshold</label>
                  <input
                    type="number"
                    min={1}
                    max={10}
                    value={draft.loopConfig.noProgressThreshold}
                    onChange={(event) => updateDraft(draft.agentType, (current) => ({
                      ...current,
                      loopConfig: { ...current.loopConfig, noProgressThreshold: Number(event.target.value) || current.loopConfig.noProgressThreshold },
                    }))}
                    className="input"
                  />
                </div>
                <div>
                  <label className="label">Circuit Breaker</label>
                  <input
                    type="number"
                    min={1}
                    max={50}
                    value={draft.loopConfig.globalCircuitBreaker}
                    onChange={(event) => updateDraft(draft.agentType, (current) => ({
                      ...current,
                      loopConfig: { ...current.loopConfig, globalCircuitBreaker: Number(event.target.value) || current.loopConfig.globalCircuitBreaker },
                    }))}
                    className="input"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between gap-3 flex-wrap pt-2 border-t border-gray-100 dark:border-gray-700">
                <div className="text-xs text-gray-400">
                  Escalation rules remain preserved server-side in this first admin console version.
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => resetAgent(draft.agentType)}
                    disabled={resettingAgent === draft.agentType}
                    className="btn-ghost flex items-center gap-2"
                  >
                    {resettingAgent === draft.agentType ? <RefreshCw className="w-4 h-4 animate-spin" /> : <RotateCcw className="w-4 h-4" />}
                    Reset Defaults
                  </button>
                  <button
                    onClick={() => saveAgent(draft)}
                    disabled={savingAgent === draft.agentType}
                    className="btn-primary flex items-center gap-2"
                  >
                    {savingAgent === draft.agentType ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                    Save Changes
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
