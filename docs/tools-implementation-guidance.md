# Tools Implementation Guidance

## Purpose

This guide explains how tools work in the current EntClaw codebase and how to configure each tool so it becomes truly usable in a real environment.

It reflects the live implementation in:

- `services/agent-runtime/src/tools/registry.ts`
- `services/agent-runtime/src/tools/infra-tools.ts`
- `services/agent-runtime/src/tools/itsm-tools.ts`
- `services/agent-runtime/src/tools/ad-tools.ts`
- `services/agent-runtime/src/services/mcp-bridge.ts`
- `services/gateway/src/routes/integrations.ts`
- `services/gateway/src/routes/mcp-servers.ts`
- `services/gateway/src/routes/tool-bindings.ts`
- `apps/web-portal/src/pages/ToolsPage.tsx`
- `apps/web-portal/src/pages/AgentsPage.tsx`
- `apps/web-portal/src/pages/IntegrationsPage.tsx`
- `apps/web-portal/src/pages/MCPServersPage.tsx`
- `apps/web-portal/src/pages/ToolBindingsPage.tsx`

## Mental Model

In EntClaw, a tool is only truly functional when all of these are in place:

1. Tool Catalog
   Policy and visibility. This is managed in `/tools`.

2. Agent allowlist
   The tool must be in the target agent's `allowedTools`. This is managed in `/agents`.

3. Execution binding
   The tool must be bound to either:
   - a direct integration target, or
   - an MCP server.

4. Backend configuration
   The integration target or MCP server must be enabled and correctly configured.

5. Runtime prerequisites
   The underlying service must be available:
   - Postgres for knowledge/approvals/config
   - Redis for runbooks
   - NATS for runtime orchestration
   - external vendor APIs for ServiceNow / Entra / status APIs / MCP

If any one of these is missing, the tool may appear in the UI but still not do real work.

## Current Execution Model

### Governance plane

Governance comes from:

- Tool Catalog metadata in Redis via gateway admin APIs
- tenant-scoped tool bindings and integration configs in PostgreSQL-backed config storage
- runtime checks in `ToolRegistry.execute(...)`

Before execution, the runtime checks:

- tool is allowed for the agent
- tool is enabled in Tool Catalog
- required permissions
- tenant context
- allowed channels
- input sensitivity
- rate limits
- approval requirements

### Backend resolution

After governance checks, the runtime resolves each tool through one of two paths:

1. `direct`
   The runtime runs built-in code in `registry.ts` plus helper adapters like `infra-tools.ts`, `itsm-tools.ts`, and `ad-tools.ts`.

2. `mcp`
   The runtime delegates execution to an MCP server via `MCPBridge`.

This is controlled in `/tool-bindings`.

## Admin Surfaces You Use

When making a tool live, you will usually touch these pages in this order:

1. `/integrations`
   Configure direct backends such as ServiceNow, Entra, infra status API, CMDB API, or knowledge retrieval.

2. `/mcp-servers`
   Register MCP servers, provide transport/auth details, and import remote tools.

3. `/tool-bindings`
   Choose whether a tool uses `direct` or `mcp`, and wire it to the correct target.

4. `/tools`
   Enable the tool and set governance policy.

5. `/agents`
   Add the tool to the relevant agent allowlist.

## Common Activation Checklist

For any tool:

1. Enable the tool in `Tool Catalog`.
2. Ensure the agent can see it in `AI Agents`.
3. Configure the backend in `Integrations` or `MCP Servers`.
4. Bind the tool in `Tool Bindings`.
5. Restart `agent-runtime` if you changed env-based fallback credentials.
6. Test the tool through chat with a simple request.

## Tool Status Matrix

| Tool | Direct path status | Can be fully real by config today? | Notes |
| --- | --- | --- | --- |
| `kb_search` | Real | Yes | Requires KB data in Postgres |
| `doc_search` | Partial-real | Mostly | Reuses `kb_search`; no separate source-aware execution path yet |
| `ticket_create` | Real | Yes | ServiceNow-backed |
| `ticket_update` | Real | Yes | ServiceNow-backed |
| `ticket_search` | Real | Yes | ServiceNow-backed |
| `ticket_close` | Real | Yes | ServiceNow-backed, approval-gated |
| `user_lookup` | Real | Yes | Microsoft Graph-backed |
| `group_membership` | Real | Yes | Microsoft Graph-backed |
| `password_reset` | Stub-direct | No, not by direct config alone | Use MCP or add direct implementation |
| `infra_status` | Real | Yes | Generic HTTP-backed status API |
| `cmdb_lookup` | Real | Yes | Generic HTTP-backed CMDB API |
| `approval_request` | Real | Yes | Uses internal approval service |
| `runbook_execute` | Real | Yes | Requires Redis runbook definitions |
| `escalate_human` | Stub-direct | No, not by direct config alone | Use MCP or add direct implementation |
| `notify_channel` | Stub-direct | No, not by direct config alone | Use MCP or add direct implementation |
| `pagerduty_create_incident` | Stub-direct | No, not by direct config alone | Use MCP or add direct implementation |
| Imported MCP tool | Real if server works | Yes | Requires MCP server registration + binding |

## Important Current Limitation

`secretRef` and `authSecretRef` are metadata today. The current runtime does not resolve secrets from Key Vault or another secret manager during tool execution.

That means:

- direct integrations currently read credentials from the integration `config` JSON, or
- from runtime env fallbacks.

For local/dev, that is fine.
For production, treat this as a known gap and use your deployment system to inject runtime secrets safely.

## Tool-by-Tool Configuration

### 1. `kb_search`

#### What it does

Searches tenant knowledge chunks in PostgreSQL using full-text search over `kb_chunks` joined to `kb_articles`.

#### Current code path

- runtime entry: `services/agent-runtime/src/tools/registry.ts`
- DB search: `packages/db/src/index.ts`

#### How to make it fully functional

1. Ensure Postgres is running and the schema is applied.
2. Ensure knowledge data has actually been ingested into:
   - `kb_articles`
   - `kb_chunks`
3. In `/integrations`, keep `Knowledge Retrieval` enabled.
4. In `/tool-bindings`, bind `kb_search` to the direct `Knowledge Retrieval` integration.
5. In `/tools`, ensure `kb_search` is enabled.
6. In `/agents`, ensure the target agent includes `kb_search` in `allowedTools`.

#### Required backend/data

- PostgreSQL
- populated knowledge data

#### Config JSON

Current direct knowledge retrieval is built-in. The default config is:

```json
{
  "backend": "postgres-fts"
}
```

No extra credential config is required.

#### Notes

- If there is no data, the tool still runs but results will be empty.
- If the DB is unavailable, the tool is not meaningfully usable.

### 2. `doc_search`

#### What it does

Currently aliases to `kb_search`.

#### Current code path

- `doc_search` simply calls `kb_search` in the runtime registry.

#### How to make it fully functional

Use the exact same setup as `kb_search`:

1. enable `Knowledge Retrieval`
2. bind `doc_search` to direct knowledge retrieval
3. enable the tool in Tool Catalog
4. allow it on the agent

#### Important limitation

Today `doc_search` does not have a distinct source-aware retrieval path. It uses the same backend as `kb_search`, and the current SQL path does not enforce a separate document-source filter.

So:

- it is usable
- but it is not yet a distinct “documents-only” engine

### 3. `ticket_create`

### 4. `ticket_update`

### 5. `ticket_search`

### 6. `ticket_close`

#### What they do

These are the current ITSM tools. In the live runtime path, they are wired to ServiceNow.

#### Current code path

- dispatch: `services/agent-runtime/src/tools/registry.ts`
- client: `services/agent-runtime/src/tools/itsm-tools.ts`

#### How to make them fully functional

1. Open `/integrations`.
2. Edit the `ServiceNow` integration.
3. Enable it.
4. Set its `config` JSON.
5. Open `/tool-bindings`.
6. Bind:
   - `ticket_create`
   - `ticket_update`
   - `ticket_search`
   - `ticket_close`
   to the direct `ServiceNow` integration.
7. Open `/tools` and ensure these tools are enabled.
8. Open `/agents` and make sure the relevant agent can use them.

#### Recommended integration config JSON

```json
{
  "instanceUrl": "https://your-instance.service-now.com",
  "username": "entclaw-api-user",
  "password": "replace-me"
}
```

#### Optional env fallback

If you do not want to store credentials in the integration JSON, the direct ServiceNow client also reads these env vars from `agent-runtime`:

```bash
SN_INSTANCE_URL=https://your-instance.service-now.com
SN_USERNAME=entclaw-api-user
SN_PASSWORD=replace-me
```

These keys are referenced in the runtime code even though they are not yet fully documented in `.env.example`.

#### Approval behavior

- `ticket_close` requires approval by policy.
- The others do not, unless you change policy in Tool Catalog.

#### Current limitation

There is Jira client code in `itsm-tools.ts`, but the active runtime binding path is currently implemented for ServiceNow only.

If you want Jira in production today, the cleanest no-code-runtime option is to expose Jira operations through MCP and bind those tools to MCP.

### 7. `user_lookup`

### 8. `group_membership`

#### What they do

These call Microsoft Graph / Entra ID.

#### Current code path

- dispatch: `services/agent-runtime/src/tools/registry.ts`
- client: `services/agent-runtime/src/tools/ad-tools.ts`

#### How to make them fully functional

1. Open `/integrations`.
2. Edit `Entra Graph`.
3. Enable it.
4. Set its config JSON.
5. Open `/tool-bindings`.
6. Bind:
   - `user_lookup`
   - `group_membership`
   to direct `Entra Graph`.
7. Enable the tools in `/tools`.
8. Add them to the correct agent allowlists in `/agents`.

#### Required integration config JSON

```json
{
  "tenantId": "your-entra-tenant-id",
  "clientId": "your-app-client-id",
  "clientSecret": "replace-me"
}
```

#### Optional env fallback

The direct directory client also reads these runtime env vars:

```bash
ENTRA_TENANT_ID=your-entra-tenant-id
ENTRA_CLIENT_ID=your-app-client-id
ENTRA_CLIENT_SECRET=replace-me
```

#### Required app permissions

Your Entra app registration should have permissions sufficient for:

- user read
- group membership read

The exact Graph permissions depend on your org policy, but the runtime does require app-only token flow to succeed.

### 9. `password_reset`

#### Current state

This tool is approval-gated and runs through the same directory binding path, but the direct implementation in `ad-tools.ts` is still a stub. It currently returns a success-style message and does not perform a real reset.

#### Can config alone make it real?

No, not on the direct path.

#### Two ways to make it fully functional

Option 1: MCP, recommended right now

1. Register an MCP server that exposes a real password reset tool.
2. Sync/import the tool in `/mcp-servers`.
3. In `/tool-bindings`, bind `password_reset` to backend `mcp`.
4. Set:
   - `mcpServerId`
   - `remoteToolName`
   - optional `namespace`
5. Keep approval enabled in `/tools`.

Option 2: Code change

Implement a real Entra or identity-provider password reset initiation flow in `services/agent-runtime/src/tools/ad-tools.ts`, then keep the binding direct.

#### Recommendation

Do not rely on the current direct implementation for production resets.

### 10. `infra_status`

#### What it does

Calls a generic HTTP status API and normalizes the result.

#### Current code path

- dispatch: `services/agent-runtime/src/tools/registry.ts`
- adapter: `services/agent-runtime/src/tools/infra-tools.ts`

#### How to make it fully functional

1. Open `/integrations`.
2. Edit `Infrastructure Status API`.
3. Enable it.
4. Set a real HTTP config.
5. Open `/tool-bindings`.
6. Bind `infra_status` to direct `Infrastructure Status API`.
7. Enable the tool in `/tools`.
8. Add it to the desired agent allowlist in `/agents`.

#### Recommended config JSON

```json
{
  "baseUrl": "https://status.company.internal",
  "authHeader": "Bearer replace-me",
  "statusPathTemplate": "/status/{system}",
  "timeoutMs": 5000
}
```

#### Supported config keys

- `baseUrl`
- `authHeader`
- `headers`
- `apiKeyHeader`
- `apiKey`
- `statusPathTemplate`
- `timeoutMs`

#### Expected upstream behavior

The adapter expects a JSON response with fields like:

```json
{
  "status": "operational",
  "since": "2026-04-10T00:00:00Z",
  "message": "All VPN gateways are healthy",
  "incidents": []
}
```

#### Important behavior

If the integration is missing or the API fails, the tool returns `status: "unknown"`. It does not silently pretend the system is healthy anymore.

### 11. `cmdb_lookup`

#### What it does

Calls a generic HTTP CMDB lookup endpoint.

#### Current code path

- dispatch: `services/agent-runtime/src/tools/registry.ts`
- adapter: `services/agent-runtime/src/tools/infra-tools.ts`

#### How to make it fully functional

1. Open `/integrations`.
2. Edit `CMDB API`.
3. Enable it.
4. Set a real HTTP config.
5. Open `/tool-bindings`.
6. Bind `cmdb_lookup` to direct `CMDB API`.

#### Recommended config JSON

```json
{
  "baseUrl": "https://cmdb.company.internal",
  "authHeader": "Bearer replace-me",
  "lookupPathTemplate": "/cmdb/{lookup}",
  "timeoutMs": 5000
}
```

#### Supported config keys

- `baseUrl`
- `authHeader`
- `headers`
- `apiKeyHeader`
- `apiKey`
- `lookupPathTemplate`
- `timeoutMs`

### 12. `approval_request`

#### What it does

Creates an approval record in the internal approval system.

#### Current code path

- runtime creation: `services/agent-runtime/src/tools/registry.ts`
- persistence: approval service + DB repositories

#### How to make it fully functional

This tool does not need an external integration.

You need:

- Postgres available
- approval routes enabled in gateway
- the tool enabled in Tool Catalog
- the tool available to the agent

#### Binding

Keep it on the direct path.

#### Notes

This is already a real internal workflow tool, not a stub.

### 13. `runbook_execute`

#### What it does

Executes a runbook stored in Redis. Steps may include:

- shell
- http
- approve
- condition
- notify

#### Current code path

- `services/agent-runtime/src/tools/runbook-executor.ts`

#### How to make it fully functional

1. Ensure Redis is running.
2. Ensure `runbook_execute` is enabled in Tool Catalog.
3. Ensure the relevant agent may call it.
4. Keep the tool binding on the direct path.
5. Create runbooks in Redis under the key format:

```text
runbook:{id}
```

#### Current limitation

There is no dedicated admin UI for creating runbooks yet.

So today, fully enabling `runbook_execute` means you must seed runbook definitions programmatically or directly in Redis.

#### Sample stored runbook shape

```json
{
  "id": "vpn-diagnostics",
  "title": "VPN Diagnostics",
  "description": "Run approved VPN checks",
  "steps": [
    {
      "id": "check-health",
      "description": "Check VPN health endpoint",
      "action": "http",
      "config": {
        "url": "https://status.company.internal/status/vpn",
        "method": "GET"
      }
    }
  ],
  "createdBy": "admin",
  "createdAt": "2026-04-10T00:00:00.000Z"
}
```

### 14. `escalate_human`

### 15. `notify_channel`

### 16. `pagerduty_create_incident`

#### Current state

These three tools are still stubbed on the direct path:

- `escalate_human` returns `{ escalated: true, ... }`
- `notify_channel` returns `{ delivered: true, ... }`
- `pagerduty_create_incident` generates a fake incident id

#### Can config alone make them real on the direct path?

No.

#### Best way to make them fully functional today

Use MCP.

#### MCP-based activation steps

1. Build or register an MCP server that exposes real remote tools.
2. Open `/mcp-servers`.
3. Create the server entry.
4. Save it.
5. Click `Sync Tools`.
6. Open `/tool-bindings`.
7. For each tool, set:
   - `backendKind = mcp`
   - `mcpServerId = your server`
   - `remoteToolName = actual remote tool name`
   - optional `namespace`
8. Open `/tools` and verify policy.
9. Open `/agents` and ensure the agent can use the tool.

#### Example mapping

- local EntClaw tool: `notify_channel`
- remote MCP tool: `slack_send_message`

Set:

- `backendKind = mcp`
- `remoteToolName = slack_send_message`

The local tool name does not need to match the remote tool name.

## MCP Configuration Guide

### When to use MCP

Use MCP when:

- you already have an external tool server
- you want to avoid adding new direct adapter code
- the direct implementation is still a stub
- you want tenant-specific external tool backends

### Supported transports

The runtime currently supports:

- `http_sse`
- `stdio`

Production default should be `http_sse`.

`stdio` is blocked in shared production unless:

```bash
ALLOW_SHARED_STDIO_MCP=true
```

### MCP server setup in the portal

Go to `/mcp-servers` and configure:

- `name`
- `transport`
- `endpoint` for `http_sse`
- `command` and optional `args` for `stdio`
- `authHeader` if needed
- `allowedNamespaces`
- `allowedTools`
- optional `env`

Then click:

- `Save`
- `Sync Tools`

### What the runtime expects from an MCP server

The runtime currently does:

1. `initialize`
2. `tools/list`
3. `tools/call`

Your server must support those calls.

### Example `http_sse` server config

```json
{
  "name": "Operations MCP",
  "transport": "http_sse",
  "endpoint": "https://mcp.company.internal",
  "authHeader": "Bearer replace-me",
  "allowedNamespaces": ["infra", "workflow"],
  "allowedTools": ["notify_channel", "pagerduty_create_incident"],
  "enabled": true
}
```

### Example `stdio` server config

```json
{
  "name": "Local Ops MCP",
  "transport": "stdio",
  "command": "node",
  "args": ["dist/server.js"],
  "env": {
    "API_TOKEN": "replace-me"
  },
  "enabled": true
}
```

### After sync

Synced MCP tools are imported into Tool Catalog and can then be governed like local tools.

You should still review:

- enabled state
- required approval
- channels
- sensitivity
- risk level

before exposing them to agents.

## Direct Integration Examples

### ServiceNow integration

```json
{
  "instanceUrl": "https://your-instance.service-now.com",
  "username": "entclaw-api-user",
  "password": "replace-me"
}
```

### Entra Graph integration

```json
{
  "tenantId": "your-tenant-id",
  "clientId": "your-client-id",
  "clientSecret": "replace-me"
}
```

### Infra status integration

```json
{
  "baseUrl": "https://status.company.internal",
  "authHeader": "Bearer replace-me",
  "statusPathTemplate": "/status/{system}",
  "timeoutMs": 5000
}
```

### CMDB integration

```json
{
  "baseUrl": "https://cmdb.company.internal",
  "authHeader": "Bearer replace-me",
  "lookupPathTemplate": "/cmdb/{lookup}",
  "timeoutMs": 5000
}
```

## Verification Checklist

After configuring any tool:

1. Confirm the integration or MCP server is enabled.
2. Confirm the tool binding points to the right backend.
3. Confirm the tool is enabled in Tool Catalog.
4. Confirm the agent allowlist includes the tool.
5. Send a narrow test prompt in chat.
6. Watch the runtime log for the tool name.
7. Check whether the tool returns:
   - real data
   - `unconfigured`
   - `unknown`
   - approval required

## Practical Recommendations

If your goal is “make tools real as fast as possible,” do this in order:

1. `infra_status`
2. `cmdb_lookup`
3. `ticket_search`
4. `ticket_create`
5. `user_lookup`
6. `group_membership`
7. MCP-bind `notify_channel`, `pagerduty_create_incident`, and `password_reset`

That sequence gives you the fastest path from demo behavior to real production value with the current codebase.

## Current Gaps That Still Need Code

These are not configurable to “fully real” on the direct path yet:

- `password_reset`
- `escalate_human`
- `notify_channel`
- `pagerduty_create_incident`

For those tools, the current production-ready path is:

- bind them to a real MCP server, or
- implement the direct adapter code in `agent-runtime`.
