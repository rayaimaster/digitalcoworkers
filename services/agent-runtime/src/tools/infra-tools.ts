import type pino from 'pino'
import type { IntegrationTarget, NormalizedInfraStatus } from '@entclaw/types'

function replaceTemplate(template: string, values: Record<string, string>) {
  return Object.entries(values).reduce(
    (output, [key, value]) => output.replaceAll(`{${key}}`, encodeURIComponent(value)),
    template
  )
}

function normalizeIncidents(value: unknown) {
  if (!Array.isArray(value)) return []
  return value.flatMap((candidate) => {
    const incident = candidate as Record<string, unknown>
    const title = typeof incident.title === 'string'
      ? incident.title
      : typeof incident.name === 'string'
        ? incident.name
        : ''
    if (!title) return []
    return [{
      id: typeof incident.id === 'string' ? incident.id : undefined,
      title,
      severity: typeof incident.severity === 'string' ? incident.severity : undefined,
      startedAt: typeof incident.startedAt === 'string'
        ? incident.startedAt
        : typeof incident.startTime === 'string'
          ? incident.startTime
          : undefined,
      url: typeof incident.url === 'string' ? incident.url : undefined,
    }]
  })
}

function normalizeStatus(raw: unknown): NormalizedInfraStatus['status'] {
  if (raw === 'operational' || raw === 'healthy' || raw === 'up') return 'operational'
  if (raw === 'degraded' || raw === 'partial_outage' || raw === 'warning') return 'degraded'
  if (raw === 'major_outage' || raw === 'down' || raw === 'critical') return 'major_outage'
  return 'unknown'
}

function buildHeaders(config: Record<string, unknown>) {
  const headers: Record<string, string> = {
    Accept: 'application/json',
  }
  if (typeof config.authHeader === 'string' && config.authHeader.trim()) {
    headers.Authorization = config.authHeader
  }
  if (typeof config.apiKeyHeader === 'string' && typeof config.apiKey === 'string') {
    headers[String(config.apiKeyHeader)] = String(config.apiKey)
  }
  if (typeof config.headers === 'object' && config.headers != null && !Array.isArray(config.headers)) {
    for (const [key, value] of Object.entries(config.headers as Record<string, unknown>)) {
      if (typeof value === 'string') {
        headers[key] = value
      }
    }
  }
  return headers
}

function asConfig(target?: IntegrationTarget) {
  return target?.config ?? {}
}

export class InfraTools {
  constructor(private readonly log: pino.Logger) {}

  async infraStatus(system: string, integration?: IntegrationTarget): Promise<NormalizedInfraStatus> {
    const config = asConfig(integration)
    const baseUrl = typeof config.baseUrl === 'string' ? config.baseUrl.trim() : ''
    const checkedAt = new Date().toISOString()

    if (!integration?.enabled || !baseUrl) {
      return {
        system,
        status: 'unknown',
        source: integration?.name ?? 'infra_status_api',
        checkedAt,
        message: 'Infrastructure status integration is not configured.',
        incidents: [],
      }
    }

    const pathTemplate = typeof config.statusPathTemplate === 'string' ? config.statusPathTemplate : '/status/{system}'
    const endpoint = `${baseUrl.replace(/\/$/, '')}${replaceTemplate(pathTemplate, { system })}`
    const timeoutMs = typeof config.timeoutMs === 'number' ? config.timeoutMs : 10_000

    const response = await fetch(endpoint, {
      method: 'GET',
      headers: buildHeaders(config),
      signal: AbortSignal.timeout(timeoutMs),
    })

    if (!response.ok) {
      this.log.warn({ endpoint, status: response.status }, 'infra_status upstream returned non-success')
      return {
        system,
        status: 'unknown',
        source: integration.name,
        checkedAt,
        message: `Infra status API returned HTTP ${response.status}.`,
        incidents: [],
      }
    }

    const raw = await response.json() as Record<string, unknown>
    return {
      system,
      status: normalizeStatus(raw.status),
      source: integration.name,
      checkedAt,
      since: typeof raw.since === 'string' ? raw.since : undefined,
      message: typeof raw.message === 'string' ? raw.message : undefined,
      incidents: normalizeIncidents(raw.incidents),
      raw,
    }
  }

  async cmdbLookup(
    params: { system?: string; ciId?: string },
    integration?: IntegrationTarget
  ): Promise<Record<string, unknown>> {
    const config = asConfig(integration)
    const baseUrl = typeof config.baseUrl === 'string' ? config.baseUrl.trim() : ''
    const checkedAt = new Date().toISOString()

    if (!integration?.enabled || !baseUrl) {
      return {
        source: integration?.name ?? 'cmdb_api',
        checkedAt,
        configured: false,
        message: 'CMDB integration is not configured.',
        system: params.system,
        ciId: params.ciId,
      }
    }

    const pathTemplate = typeof config.lookupPathTemplate === 'string' ? config.lookupPathTemplate : '/cmdb/{lookup}'
    const lookup = params.ciId ?? params.system ?? 'unknown'
    const endpoint = `${baseUrl.replace(/\/$/, '')}${replaceTemplate(pathTemplate, { lookup })}`
    const response = await fetch(endpoint, {
      method: 'GET',
      headers: buildHeaders(config),
      signal: AbortSignal.timeout(typeof config.timeoutMs === 'number' ? config.timeoutMs : 10_000),
    })

    if (!response.ok) {
      return {
        source: integration.name,
        checkedAt,
        configured: true,
        message: `CMDB API returned HTTP ${response.status}.`,
        system: params.system,
        ciId: params.ciId,
      }
    }

    const raw = await response.json() as Record<string, unknown>
    return {
      source: integration.name,
      checkedAt,
      configured: true,
      ...raw,
    }
  }
}
