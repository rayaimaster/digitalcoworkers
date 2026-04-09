import { useEffect, useState } from 'react'
import { RefreshCw, Save, Shield } from 'lucide-react'
import toast from 'react-hot-toast'
import { api } from '../services/api'
import type { TenantConfig } from '../types/api'

export function TenantConfigPage() {
  const [config, setConfig] = useState<TenantConfig | null>(null)
  const [securityPoliciesText, setSecurityPoliciesText] = useState('{}')
  const [featuresText, setFeaturesText] = useState('{}')
  const [loading, setLoading] = useState(true)

  const load = async () => {
    setLoading(true)
    try {
      const response = await api.getTenantConfig()
      const next = response.data as TenantConfig
      setConfig(next)
      setSecurityPoliciesText(JSON.stringify(next.securityPolicies ?? {}, null, 2))
      setFeaturesText(JSON.stringify(next.features ?? {}, null, 2))
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load tenant config')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
  }, [])

  const save = async () => {
    try {
      await api.updateTenantConfig({
        securityPolicies: JSON.parse(securityPoliciesText),
        features: JSON.parse(featuresText),
      })
      toast.success('Tenant config saved')
      await load()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save tenant config')
    }
  }

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-6">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Tenant Configuration</h1>
          <p className="text-gray-500 mt-1">Control feature flags and security policy for the active tenant.</p>
        </div>
        <button onClick={load} className="btn-ghost flex items-center gap-2" disabled={loading}>
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      <div className="card p-6 space-y-4">
        <div className="flex items-center gap-2">
          <Shield className="w-4 h-4 text-brand-500" />
          <h2 className="font-semibold text-gray-900 dark:text-white">{config?.name ?? 'Tenant'} policy</h2>
        </div>
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          <textarea className="input min-h-[240px] font-mono text-xs" value={securityPoliciesText} onChange={(e) => setSecurityPoliciesText(e.target.value)} />
          <textarea className="input min-h-[240px] font-mono text-xs" value={featuresText} onChange={(e) => setFeaturesText(e.target.value)} />
        </div>
        <button onClick={save} className="btn-primary flex items-center gap-2 w-fit">
          <Save className="w-4 h-4" />
          Save Configuration
        </button>
      </div>
    </div>
  )
}
