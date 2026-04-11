# EntClaw Productionization Plan

## Summary

Productionize EntClaw as a **multi-tenant GA** platform on the current **Azure + Entra + ServiceNow** direction, with the first delivery wave focused on making core tools do real work and adding real **MCP server support**.

Implementation strategy:
- Ship **direct production adapters first** for the core helpdesk loop: infrastructure status, KB retrieval, ServiceNow ticketing, and Entra directory lookups.
- Add an **MCP bridge inside the agent runtime** so future tools can execute through external MCP servers with the same RBAC, approval, tenant, audit, and rate-limit controls.
- Finish the security, tenancy, persistence, and ops work needed so those tools can run safely in production, not just correctly in development.

Release milestones:
1. Secure multi-tenant production foundation
2. Core real tools live
3. MCP hybrid execution live
4. Production hardening and GA gates

## Key Implementation Changes

### 1. Production foundation: multi-tenant, secure, durable

- Make PostgreSQL the durable source of record for tenants, users, configs, approvals, audit, tool bindings, MCP servers, and integration configs; keep Redis for hot session/cache use only.
- Finish tenant-bound identity enforcement for web, Slack, Teams, and Email so every tool call and session is backed by a resolved tenant/user identity with no anonymous fallback path in production.
- Standardize secrets on Azure Key Vault + workload identity; remove production reliance on raw env secrets except for local/dev fallback.
- Promote current Terraform/Helm scaffolding into a real Azure deployment target: AKS, Postgres, Redis, NATS, Key Vault, storage, and Entra app configuration.
- Add explicit readiness dependencies so gateway/runtime do not start “healthy” unless NATS, Redis, Postgres, and required integration configs are available.

### 2. Core tools: make the helpdesk loop real

- Replace stubbed implementations with real adapters for:
  - `infra_status` and `cmdb_lookup`: Azure Monitor / Service Health first, plus a generic HTTP status adapter for non-Azure or VPN-specific systems.
  - `kb_search` and `doc_search`: real hybrid retrieval over chunked KB content with pgvector + keyword ranking.
  - `ticket_search`, `ticket_create`, `ticket_update`, `ticket_close`: ServiceNow APIs.
  - `user_lookup`, `group_membership`: Microsoft Graph / Entra ID.
- Keep `password_reset` out of the first live destructive wave unless implemented as an approval-gated self-service reset initiation; do not ship silent admin reset behavior in the first production release.
- Normalize all tool outputs to stable JSON contracts so the model reasons over consistent fields regardless of backend vendor.
- Add per-tool health, timeout, retry, and circuit-breaker behavior; failed upstream integrations must return `unknown` or a typed failure, never a false healthy/success response.
- Persist tool traces and upstream identifiers in audit records so every answer can be tied back to the real external call that produced it.

### 3. MCP support: hybrid production architecture

- Add an `MCPBridge` subsystem inside `agent-runtime` that supports:
  - `http_sse` transport for production remote MCP servers
  - `stdio` transport for local/dev or explicitly dedicated single-tenant workers
- Introduce tenant-scoped MCP server definitions with:
  - server name
  - transport type
  - endpoint or command
  - auth secret reference
  - allowed namespaces/tools
  - enabled state
  - health state
- Add tool binding resolution so each cataloged tool executes via one of:
  - `direct` adapter
  - `mcp` server binding
- Keep existing Tool Catalog and agent allowlists as the policy plane; imported or delegated MCP tools must still pass current governance checks before execution.
- Add an admin sync flow so MCP tool schemas can be discovered/imported from a server and then curated into the Tool Catalog instead of exposing every remote tool automatically.
- In shared multi-tenant production, disable `stdio` by default; allow it only for non-shared or explicitly approved workloads. Use `http_sse` as the default GA transport.

### 4. Admin plane and runtime interfaces

- Extend the control plane with two new admin domains:
  - `Integrations`: Azure Monitor/status API, ServiceNow, Graph, and other direct tool backends
  - `MCP Servers`: server registration, auth, health, sync, and binding
- Keep channel connectors separate from business tool integrations; do not overload the existing Connectors surface with both concerns.
- Add runtime-effective binding and policy fields so the agent runtime can resolve, at execution time, whether a tool is local/direct or remote/MCP.
- Preserve current approval, audit, and model-routing behavior; MCP-delegated tools must emit the same `tool.called`, `approval.required`, `tool.denied`, `tool.approved`, and `tool_result` lifecycle events as direct tools.
- Add operator-visible health and last-sync status so admins can see whether a tool is truly live, degraded, or catalog-only.

### 5. Delivery, observability, and GA hardening

- Complete CI/CD to build, test, lint, validate Terraform/Helm, build images, and promote through dev -> staging -> prod.
- Instrument gateway, runtime, and ingestion with OpenTelemetry and send traces/metrics/logs to Azure Monitor / Application Insights / Log Analytics.
- Add SLO-oriented dashboards and alerts for:
  - chat latency
  - tool success/error rates
  - approval queue depth
  - MCP server health
  - ServiceNow and Graph dependency failures
  - tenant-level traffic and error isolation
- Add staged rollout gates:
  - canary tenant
  - read-only tool mode for early validation where applicable
  - feature flags for each real integration family and MCP transport mode
- Gate GA on live staging verification, failover drills, tenant-boundary tests, and production runbooks.

## Public APIs, Interfaces, and Type Additions

- Add shared types for:
  - `IntegrationTarget`
  - `MCPServerConfig`
  - `MCPTransport` (`http_sse` | `stdio`)
  - `ToolBinding`
  - `ToolBackendKind` (`direct` | `mcp`)
  - `ToolHealthStatus`
  - `NormalizedInfraStatus`
  - `NormalizedTicketResult`
  - `NormalizedDirectoryResult`
- Add admin APIs:
  - `GET/POST/PUT/DELETE /api/v1/admin/integrations`
  - `GET/POST/PUT/DELETE /api/v1/admin/mcp/servers`
  - `POST /api/v1/admin/mcp/servers/:id/sync-tools`
  - `GET/PUT /api/v1/admin/tools/bindings`
- Add persistent entities for:
  - integration configs
  - MCP servers
  - MCP-discovered tools
  - tool bindings
  - integration health snapshots
- Keep the runtime execution contract stable: the model still sees tools through the same governed registry, but execution can resolve to either a direct adapter or MCP delegation.

## Test Plan and Acceptance Criteria

### Core production scenarios

- A web/Slack/Teams/Email request resolves to a tenant-bound identity and can safely call a real tool.
- `infra_status` returns real health from the configured status source, including `degraded` and `major_outage` states.
- ServiceNow ticket create/search/update works end to end with persisted audit and trace context.
- Entra user lookup and group membership work end to end with tenant-safe scoping.
- KB retrieval returns chunk-backed, ranked results from real tenant content.

### MCP scenarios

- Runtime can connect to a registered `http_sse` MCP server, discover tools, import them into catalog, and execute an allowed tool end to end.
- `stdio` MCP works in dev/non-shared mode and is rejected or disabled in shared production mode by default.
- Approval-gated MCP tools pause, emit approval events, resume after approval, and continue the original loop automatically.
- MCP server outage or schema drift does not crash the runtime; the tool is marked unhealthy and returns a governed failure.

### Security and tenancy

- Cross-tenant requests are rejected at auth, admin API, data access, and tool execution layers.
- No production path allows anonymous or dev-bypass identity fallback.
- Secret material is never returned in tool results, logs, or prompts.
- High-risk tools still require approval whether direct or MCP-backed.

### Ops and rollout

- CI passes for build, tests, images, Helm, and Terraform.
- Staging environment proves live integrations with Azure, ServiceNow, and MCP.
- Dashboards and alerts fire on simulated dependency failure.
- Canary rollout can disable any integration family or MCP transport independently.

## Assumptions and Defaults

- Initial production target is **multi-tenant GA**, not a single-tenant pilot.
- Cloud target is **Azure-first** using AKS, Entra ID, Azure Key Vault, Azure Monitor, and the existing Terraform/Helm direction in the repo.
- Core first-wave real integrations are **Infra + ITSM + Directory**, with ServiceNow as ITSM and Entra/Graph as directory.
- `kb_search` is included in the first real wave because core helpdesk usefulness depends on production retrieval, even though the main business focus is tools.
- MCP support is **hybrid**:
  - `http_sse` is the default production transport
  - `stdio` exists for dev and explicitly isolated workloads only
- Core business tools ship as **direct adapters first** for speed and reliability; MCP is added as the extensibility plane, not as a prerequisite for shipping the first real tools.
- `password_reset`, `runbook_execute`, PagerDuty creation, and similar destructive flows are not part of the first unrestricted production wave; they stay approval-gated and can trail the initial GA if needed.
