import { useEffect, useState } from 'react'
import { Bot, Plus, RefreshCw, Save } from 'lucide-react'
import toast from 'react-hot-toast'
import { api } from '../services/api'
import type { ModelRoutingRule } from '../types/api'

const PROVIDERS = ['azure-openai', 'openai', 'ollama', 'vllm', 'lmstudio', 'bedrock']

export function ModelRoutingPage() {
  const [rules, setRules] = useState<ModelRoutingRule[]>([])
  const [loading, setLoading] = useState(true)

  const load = async () => {
    setLoading(true)
    try {
      const response = await api.getModelRoutingRules()
      setRules(response.data as ModelRoutingRule[])
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load model routing rules')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
  }, [])

  const addRule = () => {
    setRules((current) => current.concat({
      id: crypto.randomUUID(),
      scope: 'tenant',
      provider: 'azure-openai',
      model: 'gpt-4o',
      fallbackChain: ['gpt-4o-mini'],
      enabled: true,
      updatedAt: new Date(),
    }))
  }

  const save = async () => {
    try {
      await api.updateModelRoutingRules(rules)
      toast.success('Model routing updated')
      await load()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save model routing')
    }
  }

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Model Routing</h1>
          <p className="text-gray-500 mt-1">Control provider/model selection and fallback order by scope and agent.</p>
        </div>
        <div className="flex gap-2">
          <button onClick={load} className="btn-ghost flex items-center gap-2" disabled={loading}>
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button onClick={addRule} className="btn-ghost flex items-center gap-2">
            <Plus className="w-4 h-4" />
            Add Rule
          </button>
          <button onClick={save} className="btn-primary flex items-center gap-2">
            <Save className="w-4 h-4" />
            Save
          </button>
        </div>
      </div>

      <div className="space-y-4">
        {rules.map((rule, index) => (
          <div key={rule.id} className="card p-5 space-y-4">
            <div className="flex items-center gap-2">
              <Bot className="w-4 h-4 text-brand-500" />
              <div className="font-semibold text-gray-900 dark:text-white">Rule {index + 1}</div>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
              <select className="input" value={rule.scope} onChange={(e) => setRules((cur) => cur.map((item) => item.id === rule.id ? { ...item, scope: e.target.value as ModelRoutingRule['scope'] } : item))}>
                <option value="global">global</option>
                <option value="tenant">tenant</option>
                <option value="agent">agent</option>
              </select>
              <select className="input" value={rule.agentType ?? ''} onChange={(e) => setRules((cur) => cur.map((item) => item.id === rule.id ? { ...item, agentType: e.target.value ? e.target.value as ModelRoutingRule['agentType'] : undefined } : item))}>
                <option value="">all agents</option>
                <option value="triage">triage</option>
                <option value="resolver">resolver</option>
                <option value="escalation">escalation</option>
              </select>
              <select className="input" value={rule.provider} onChange={(e) => setRules((cur) => cur.map((item) => item.id === rule.id ? { ...item, provider: e.target.value } : item))}>
                {PROVIDERS.map((provider) => (
                  <option key={provider} value={provider}>{provider}</option>
                ))}
              </select>
              <input className="input" value={rule.model} onChange={(e) => setRules((cur) => cur.map((item) => item.id === rule.id ? { ...item, model: e.target.value } : item))} />
            </div>
            <input
              className="input"
              value={rule.fallbackChain.join(', ')}
              onChange={(e) => setRules((cur) => cur.map((item) => item.id === rule.id ? { ...item, fallbackChain: e.target.value.split(',').map((value) => value.trim()).filter(Boolean) } : item))}
            />
          </div>
        ))}
      </div>
    </div>
  )
}
