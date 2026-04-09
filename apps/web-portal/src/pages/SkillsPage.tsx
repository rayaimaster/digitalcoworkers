import { useEffect, useState } from 'react'
import { Plus, RefreshCw, Save, Trash2, Wrench } from 'lucide-react'
import toast from 'react-hot-toast'
import { api } from '../services/api'
import type { Skill } from '../types/api'

const EMPTY_SKILL: Omit<Skill, 'updatedAt'> = {
  id: '',
  name: '',
  description: '',
  systemPrompt: '',
  additionalInstructions: '',
  allowedTools: [],
  enabled: true,
  isPublic: false,
  triggerType: 'event',
  triggerConfig: {},
}

export function SkillsPage() {
  const [skills, setSkills] = useState<Skill[]>([])
  const [loading, setLoading] = useState(true)
  const [draft, setDraft] = useState({ ...EMPTY_SKILL, allowedToolsText: '' })

  const load = async () => {
    setLoading(true)
    try {
      const response = await api.getSkills()
      setSkills(response.data as Skill[])
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load skills')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
  }, [])

  const saveSkill = async () => {
    try {
      await api.upsertSkill({
        ...draft,
        allowedTools: draft.allowedToolsText.split(',').map((item) => item.trim()).filter(Boolean),
      })
      toast.success('Skill saved')
      setDraft({ ...EMPTY_SKILL, allowedToolsText: '' })
      await load()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save skill')
    }
  }

  const removeSkill = async (id: string) => {
    try {
      await api.deleteSkill(id)
      toast.success('Skill deleted')
      await load()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to delete skill')
    }
  }

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Skills</h1>
          <p className="text-gray-500 mt-1">Manage reusable instructions and tool bundles for tenant workflows.</p>
        </div>
        <button onClick={load} className="btn-ghost flex items-center gap-2" disabled={loading}>
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      <div className="card p-6 space-y-4">
        <div className="flex items-center gap-2">
          <Plus className="w-4 h-4 text-brand-500" />
          <h2 className="font-semibold text-gray-900 dark:text-white">Create or Update Skill</h2>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <input className="input" placeholder="Skill ID (optional)" value={draft.id} onChange={(e) => setDraft((cur) => ({ ...cur, id: e.target.value }))} />
          <input className="input" placeholder="Skill name" value={draft.name} onChange={(e) => setDraft((cur) => ({ ...cur, name: e.target.value }))} />
        </div>
        <textarea className="input min-h-[88px]" placeholder="Description" value={draft.description} onChange={(e) => setDraft((cur) => ({ ...cur, description: e.target.value }))} />
        <textarea className="input min-h-[120px]" placeholder="System prompt" value={draft.systemPrompt ?? ''} onChange={(e) => setDraft((cur) => ({ ...cur, systemPrompt: e.target.value }))} />
        <textarea className="input min-h-[100px]" placeholder="Additional instructions" value={draft.additionalInstructions ?? ''} onChange={(e) => setDraft((cur) => ({ ...cur, additionalInstructions: e.target.value }))} />
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <input className="input" placeholder="Allowed tools (comma-separated)" value={draft.allowedToolsText} onChange={(e) => setDraft((cur) => ({ ...cur, allowedToolsText: e.target.value }))} />
          <select className="input" value={draft.triggerType ?? 'event'} onChange={(e) => setDraft((cur) => ({ ...cur, triggerType: e.target.value as Skill['triggerType'] }))}>
            <option value="event">event</option>
            <option value="keyword">keyword</option>
            <option value="intent">intent</option>
            <option value="schedule">schedule</option>
          </select>
          <label className="flex items-center gap-3 text-sm text-gray-700 dark:text-gray-300">
            <input type="checkbox" checked={draft.enabled} onChange={(e) => setDraft((cur) => ({ ...cur, enabled: e.target.checked }))} />
            Enabled
          </label>
        </div>
        <button onClick={saveSkill} className="btn-primary flex items-center gap-2 w-fit">
          <Save className="w-4 h-4" />
          Save Skill
        </button>
      </div>

      <div className="space-y-4">
        {skills.map((skill) => (
          <div key={skill.id} className="card p-5 flex items-start justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <Wrench className="w-4 h-4 text-brand-500" />
                <div className="font-semibold text-gray-900 dark:text-white">{skill.name}</div>
              </div>
              <div className="text-sm text-gray-500">{skill.description}</div>
              <div className="text-xs text-gray-400">Tools: {skill.allowedTools.join(', ') || 'none'}</div>
            </div>
            <button onClick={() => removeSkill(skill.id)} className="text-gray-400 hover:text-red-500 transition-colors p-1" title="Delete skill">
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
        ))}
      </div>
    </div>
  )
}
