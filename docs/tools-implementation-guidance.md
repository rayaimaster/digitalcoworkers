# Tools Implementation Guidance

## Purpose

This guide explains how tools work in EntClaw, where governance lives, how runtime execution happens, and how to turn a cataloged or stubbed tool into a real integration.

Use this as the reference when implementing or upgrading tools such as `infra_status`, `ticket_create`, `user_lookup`, or future MCP-backed tools.

## Mental Model

In EntClaw, a tool has three layers:

1. Tool Catalog
   Admin-managed metadata and policy. This controls whether a tool is enabled, what channels may use it, whether it requires approval, and how it is described to the model.

2. Agent allowlist
   Even if a tool exists in the catalog, an agent only sees it if it is included in that agent's `allowedTools`.

3. Runtime implementation
   The actual code that runs when the model calls the tool.

If any one of those layers is missing, the tool is not truly usable.

## Current Architecture

### Portal

- `apps/web-portal/src/pages/ToolsPage.tsx`
  Dedicated Tool Catalog admin console.
- `apps/web-portal/src/pages/AgentsPage.tsx`
  Agent-level `allowedTools` management.
- `apps/web-portal/src/services/api.ts`
  Portal calls to tool admin APIs.

### Gateway

- `services/gateway/src/routes/tools.ts`
  Tool Catalog admin API.
- `services/gateway/src/services/agent-config-store.ts`
  Persists tenant-specific tool catalog entries and policies in Redis.
- `services/gateway/src/services/tool-catalog.ts`
  Built-in tool catalog defaults.
- `services/gateway/src/services/message-router.ts`
  Publishes inbound messages to runtime via NATS.

### Runtime

- `services/agent-runtime/src/tools/registry.ts`
  Source of executable tool implementations and runtime governance checks.
- `services/agent-runtime/src/services/tool-catalog-store.ts`
  Loads tenant-specific tool catalog overrides from Redis.
- `services/agent-runtime/src/agents/orchestrator.ts`
  Hydrates tenant tool catalog before each run.
- `services/agent-runtime/src/loop/react-loop.ts`
  Exposes tools to the model, executes tool calls, and feeds results back into the loop.

## Tool Lifecycle

### 1. Catalog and policy

The Tool Catalog stores:

- name
- description
- enabled or disabled state
- source (`builtin` or `custom`)
- runtime availability
- policy:
  - category
  - required permissions
  - approval requirement
  - destructive flag
  - tenant scoping
  - timeout
  - rate limit
  - input sensitivity
  - MCP namespace
  - allowed channels
  - risk level
  - audit events

### 2. Agent exposure

An agent only receives tools that are:

- enabled in the Tool Catalog
- present in that agent's `allowedTools`

This means a tool can exist globally but still be withheld from `triage`, `resolver`, or `escalation`.

### 3. Model selection

During the ReAct loop, the runtime sends the model the currently available tools for that tenant and agent context.

The model may decide to call one based on:

- the user message
- the tool descriptions
- the system prompt
- prior tool results in the conversation

### 4. Runtime enforcement

Before execution, the registry checks:

- allowlist membership
- catalog disabled state
- required permissions
- tenant context
- allowed channel
- input sensitivity
- rate limit
- approval requirement

### 5. Tool execution

If the checks pass, the tool implementation runs and returns a normalized result.

### 6. Tool result loopback

The result is appended back into the conversation as a `tool` message, and the model continues reasoning with the new information.

## What the Tool Catalog Does and Does Not Do

The Tool Catalog does:

- enable or disable a tool
- change its description
- change governance and policy
- control channel visibility and approval behavior

The Tool Catalog does not:

- implement the tool's real backend logic
- create external vendor credentials automatically
- make a catalog-only tool executable

If a tool is marked `Catalog Only`, it is metadata without a matching runtime implementation.

## Implementation Pattern for Real Tools

When a tool should talk to a real external system, use this pattern:

1. Create a dedicated client file under `services/agent-runtime/src/tools/`
2. Read configuration from environment variables
3. Use `fetch` for HTTP calls
4. Normalize the vendor response into a stable EntClaw result shape
5. Keep vendor-specific logic in the client, not inline in `registry.ts`
6. Make the registry call the client
7. Preserve governance in the registry policy

This is the same general pattern already used by the ITSM integrations in:

- `services/agent-runtime/src/tools/itsm-tools.ts`

## Recommended Result Shape

Return structured JSON with stable fields that the model can reason over predictably.

For operational status tools, prefer a shape like:

```json
{
  "system": "vpn",
  "status": "operational",
  "summary": "All VPN gateways are healthy",
  "since": "2026-04-03T12:00:00Z",
  "incidents": [],
  "source": "grafana",
  "checkedAt": "2026-04-03T12:03:14Z"
}
```

Avoid returning raw vendor payloads directly unless they are also wrapped in a normalized structure.

## `infra_status` Example

### Current state

`infra_status` exists as a built-in runtime tool, but it is currently stubbed. It logs the request and returns a synthetic `"operational"` response.

This means:

- it is visible to the model
- it participates in policy enforcement
- it does not yet check a real VPN or network system

### Why `infra_status` is a good first real integration

It is already:

- cataloged
- allowed for `triage` and `resolver`
- low-risk
- non-destructive
- approval-free by default

That makes it an ideal first tool to connect to a real backend.

### Best backend options

Choose one source of truth first:

1. Internal status API
   Best if your organization already exposes VPN health in one place.

2. Monitoring platform API
   Good if VPN health is already tracked in Grafana, Datadog, Azure Monitor, Prometheus, or similar.

3. VPN vendor API
   Best if you need direct device or gateway status from Palo Alto GlobalProtect, Cisco, Fortinet, or another VPN platform.

4. Runbook or probe wrapper
   Use if there is no API but there is an approved script or operational endpoint you can call safely.

### Recommended first implementation

Start with an internal HTTP endpoint or monitoring API.

Suggested environment variables:

```bash
INFRA_STATUS_API_URL=https://status.company.internal
INFRA_STATUS_API_TOKEN=replace-me
INFRA_STATUS_SOURCE=status-api
```

Additional useful options:

```bash
INFRA_STATUS_TIMEOUT_MS=5000
INFRA_STATUS_AUTH_MODE=bearer
INFRA_STATUS_VERIFY_TLS=true
```

If you need tenant-specific routing later, prefer one of these patterns:

- a tenant-aware status API that infers scope from the bearer token
- a gateway endpoint such as `/status/v1/tenants/:tenantId/systems/:system`
- a service registry lookup keyed by tenant and system name

### What "confirm real world infra status" should mean

To make `infra_status` a real tool, it should stop returning synthetic `"operational"` data and instead call an actual source of truth that knows whether the VPN service is healthy right now.

The simplest acceptable implementation is:

1. receive a request like `{ "system": "vpn" }`
2. call a real HTTP API owned by your status platform, monitoring platform, or VPN vendor
3. map the upstream response into a stable EntClaw result
4. return that normalized result to the model

That means the tool is no longer answering from hard-coded logic. It is answering from:

- live service status
- current incident state
- current degradation or outage data
- current timestamp from the real check

### Recommended upstream API contract

If you own the status API, a contract like this works well:

Request:

```http
GET /status/v1/systems/vpn
Authorization: Bearer <token>
Accept: application/json
```

Example response:

```json
{
  "system": "vpn",
  "status": "operational",
  "summary": "All VPN gateways are healthy",
  "since": "2026-04-09T22:31:04Z",
  "checkedAt": "2026-04-09T22:34:10Z",
  "incidents": [],
  "regions": [
    { "name": "us-east", "status": "operational" },
    { "name": "ca-central", "status": "operational" }
  ]
}
```

If the source system uses a different shape, normalize it before returning it to the model.

### Status normalization rules

Different systems use different status words, so normalize them into a consistent set before returning the result.

Recommended normalized values:

- `operational`
- `degraded`
- `partial_outage`
- `major_outage`
- `maintenance`
- `unknown`

Example mapping:

- `ok`, `healthy`, `green` -> `operational`
- `warn`, `yellow`, `degraded_performance` -> `degraded`
- `partial`, `minor_outage` -> `partial_outage`
- `critical`, `down`, `red` -> `major_outage`
- `maint`, `scheduled` -> `maintenance`

This matters because the model reasons much better over a stable vocabulary than over raw vendor-specific labels.

### Recommended auth patterns

Use one of these auth patterns, in this order of preference:

1. Bearer token
   Best for internal service APIs.
2. mTLS or internal mesh identity
   Best if the runtime runs inside a trusted service network.
3. Vendor API key
   Acceptable for external monitoring APIs if securely stored in env or secret manager.

Keep secrets out of Tool Catalog metadata and out of prompts. They should live in:

- runtime environment variables
- Kubernetes secrets
- Azure Key Vault or another secret store

### Runtime behavior on failures

A real `infra_status` tool should distinguish these cases:

1. healthy upstream result
2. upstream says system is degraded or down
3. upstream request failed
4. upstream request timed out
5. upstream returned malformed data

Recommended model-facing behavior:

- if upstream says the system is healthy, return `status: "operational"`
- if upstream says degraded or down, return that exact normalized status plus incidents
- if the API call itself fails, return `status: "unknown"` with an error summary rather than pretending the system is healthy

Do **not** silently fall back to `"operational"` if the API fails. That would make the tool misleading.

### Suggested input contract

The current tool only takes `system`, which is enough for a first pass:

```json
{
  "system": "vpn"
}
```

If needed later, extend it with:

- `gateway`
- `region`
- `site`
- `tenant`

### Suggested client

Create:

- `services/agent-runtime/src/tools/infra-tools.ts`

Example skeleton:

```ts
import type pino from "pino";

export class InfraStatusClient {
  private readonly baseUrl: string;
  private readonly token: string;
  private readonly source: string;
  private readonly log: pino.Logger;

  constructor(log: pino.Logger) {
    this.baseUrl = process.env.INFRA_STATUS_API_URL ?? "";
    this.token = process.env.INFRA_STATUS_API_TOKEN ?? "";
    this.source = process.env.INFRA_STATUS_SOURCE ?? "status-api";
    this.log = log;

    if (!this.baseUrl) {
      this.log.warn("Infra status endpoint not configured — using stub");
    }
  }

  async getStatus(system: string) {
    if (!this.baseUrl) {
      return {
        system,
        status: "unknown",
        summary: "Infra status endpoint not configured",
        incidents: [],
        source: this.source,
        checkedAt: new Date().toISOString(),
      };
    }

    const response = await fetch(`${this.baseUrl.replace(/\/$/, "")}/status/${encodeURIComponent(system)}`, {
      headers: this.token ? { Authorization: `Bearer ${this.token}` } : {},
    });

    if (!response.ok) {
      throw new Error(`Infra status API error: ${response.status}`);
    }

    const data = await response.json() as Record<string, unknown>;
    return {
      system,
      status: String(data.status ?? "unknown"),
      summary: String(data.summary ?? ""),
      since: typeof data.since === "string" ? data.since : undefined,
      incidents: Array.isArray(data.incidents) ? data.incidents : [],
      source: this.source,
      checkedAt: new Date().toISOString(),
      raw: data,
    };
  }
}
```

### More complete real-world example

This version shows the important pieces needed for a production-useful first implementation:

```ts
import type pino from "pino";

type InfraStatus = "operational" | "degraded" | "partial_outage" | "major_outage" | "maintenance" | "unknown";

function normalizeStatus(value: unknown): InfraStatus {
  const text = String(value ?? "").toLowerCase();
  if (["ok", "healthy", "green", "operational", "up"].includes(text)) return "operational";
  if (["degraded", "warn", "warning", "yellow", "degraded_performance"].includes(text)) return "degraded";
  if (["partial", "partial_outage", "minor_outage"].includes(text)) return "partial_outage";
  if (["critical", "down", "outage", "major_outage", "red"].includes(text)) return "major_outage";
  if (["maintenance", "maint", "scheduled"].includes(text)) return "maintenance";
  return "unknown";
}

export class InfraStatusClient {
  private readonly baseUrl: string;
  private readonly token: string;
  private readonly source: string;
  private readonly timeoutMs: number;
  private readonly log: pino.Logger;

  constructor(log: pino.Logger) {
    this.baseUrl = process.env.INFRA_STATUS_API_URL ?? "";
    this.token = process.env.INFRA_STATUS_API_TOKEN ?? "";
    this.source = process.env.INFRA_STATUS_SOURCE ?? "status-api";
    this.timeoutMs = Number(process.env.INFRA_STATUS_TIMEOUT_MS ?? "5000");
    this.log = log;
  }

  async getStatus(system: string) {
    const checkedAt = new Date().toISOString();

    if (!this.baseUrl) {
      return {
        system,
        status: "unknown",
        summary: "Infra status endpoint not configured",
        incidents: [],
        source: this.source,
        checkedAt,
      };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const response = await fetch(
        `${this.baseUrl.replace(/\\/$/, "")}/status/v1/systems/${encodeURIComponent(system)}`,
        {
          method: "GET",
          headers: {
            Accept: "application/json",
            ...(this.token ? { Authorization: `Bearer ${this.token}` } : {}),
          },
          signal: controller.signal,
        },
      );

      if (!response.ok) {
        return {
          system,
          status: "unknown",
          summary: `Infra status API returned ${response.status}`,
          incidents: [],
          source: this.source,
          checkedAt,
        };
      }

      const data = await response.json() as Record<string, unknown>;
      const incidents = Array.isArray(data.incidents) ? data.incidents : [];

      return {
        system,
        status: normalizeStatus(data.status),
        summary: String(data.summary ?? ""),
        since: typeof data.since === "string" ? data.since : undefined,
        incidents,
        source: this.source,
        checkedAt: typeof data.checkedAt === "string" ? data.checkedAt : checkedAt,
        raw: data,
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.log.warn({ err, system }, "[infra_status_api_failed]");
      return {
        system,
        status: "unknown",
        summary: `Failed to query infra status API: ${message}`,
        incidents: [],
        source: this.source,
        checkedAt,
      };
    } finally {
      clearTimeout(timer);
    }
  }
}
```

### Registry wiring for a real API-backed tool

The runtime registry currently uses this stubbed body:

```ts
execute: async (args) => {
  const { system } = args as { system: string };
  this.log.info({ system }, "[infra_status]");
  return JSON.stringify({ system, status: "operational", since: new Date().toISOString(), incidents: [] });
},
```

Replace that with a client call:

```ts
const infraClient = new InfraStatusClient(this.log);

...

execute: async (args) => {
  const { system } = args as { system: string };
  this.log.info({ system }, "[infra_status]");
  return JSON.stringify(await infraClient.getStatus(system));
},
```

That change is the point where `infra_status` stops being a demo/stub tool and starts confirming actual infrastructure state.

### What the model will do with the real result

Once the real result is returned, the ReAct loop appends it as a `tool` message and the model reasons over it.

That means:

- if the API returns `operational`, the assistant will likely ask user-specific troubleshooting questions
- if the API returns `major_outage`, the assistant can explain there is an actual service outage
- if the API returns `degraded` plus incidents, the assistant can summarize the degradation and likely impact
- if the API returns `unknown`, the assistant can avoid making false claims and can say it could not verify current service health

### Example of a real outage result

For example, if the status API returns:

```json
{
  "system": "vpn",
  "status": "major_outage",
  "summary": "Primary VPN gateways are unreachable in us-east",
  "since": "2026-04-09T22:17:00Z",
  "incidents": [
    {
      "id": "inc-1042",
      "title": "VPN gateway outage",
      "severity": "sev1"
    }
  ],
  "source": "status-api",
  "checkedAt": "2026-04-09T22:35:12Z"
}
```

the assistant would have enough grounded context to say:

- the VPN is experiencing a real outage
- when it started
- whether an incident exists
- that the user likely does not need account-level troubleshooting first

That is the practical difference between a stub and a real integration.

### Validation checklist for a real `infra_status`

Before considering the tool production-ready, verify:

- it returns `unknown`, not `operational`, when the API is unavailable
- it returns normalized statuses only
- it includes `checkedAt`
- it includes `incidents` as an array
- it times out cleanly
- it logs upstream failures without leaking secrets
- it never returns raw credentials, host secrets, or sensitive topology unless policy explicitly allows that

### Registry change

In `services/agent-runtime/src/tools/registry.ts`:

1. instantiate `InfraStatusClient`
2. replace the current stub body of `infra_status`
3. return `JSON.stringify(await infraClient.getStatus(system))`

Keep the current policy unless you have a reason to tighten it.

### Governance guidance for `infra_status`

Recommended defaults:

- `requiresApproval: false`
- `destructive: false`
- `tenantScoped: true`
- `category: "infra"`
- `riskLevel: "low"`
- `allowedChannels: ["web", "slack", "teams", "email"]`

If the tool begins returning sensitive operational topology or internal hostnames, raise:

- `inputSensitivity`
- required permissions
- or restrict channels

## Implementation Checklist

For any real tool integration:

- add or update Tool Catalog defaults if needed
- ensure the agent allowlist includes the tool where appropriate
- create a dedicated client module
- read config from env vars
- normalize external responses
- handle missing config with a controlled fallback
- fail loudly on bad upstream responses
- keep destructive behavior behind approval when needed
- add unit tests for success and failure paths
- add one runtime test proving catalog overrides still work

## Testing Checklist

### Unit tests

Add tests for:

- successful API response mapping
- upstream error handling
- missing configuration behavior
- catalog disabled behavior
- channel restriction behavior

### Runtime tests

Verify:

- the tool is shown to the model only when allowed
- the tool is blocked when disabled in the Tool Catalog
- the tool result is emitted as `agent.tool_result`
- the agent can continue reasoning after the result is injected

## Common Mistakes

- implementing a real tool only in the Tool Catalog
- exposing a tool to an agent without adding runtime code
- returning raw HTML or huge vendor payloads to the model
- hiding upstream failures instead of returning a useful error
- putting approval and policy logic inside the client instead of the registry
- coupling tool configuration to the web portal instead of runtime env or tenant config

## Recommendation

If you want a fast, production-useful first step, implement `infra_status` against one internal status endpoint and leave Tool Catalog policy as-is.

If you want a stronger long-term design, add an `InfraStatusClient` abstraction with multiple backends:

- `status_api`
- `grafana`
- `azure_monitor`
- `vpn_vendor`

That gives you one stable tool contract while still letting each tenant or environment use a different source behind the scenes.
