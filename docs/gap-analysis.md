# EntClaw Gap Analysis

Last updated: 2026-04-02

## Scope

This document compares the current repository state against the target architecture in [entclaw-detailed-design.md](/Users/ruiliu/Documents/Codex/entclaw-2/entclaw-detailed-design.md). It is also being used as a live implementation tracker while the highest-priority gaps are closed.

## Current Assessment

The codebase is now a buildable platform scaffold with working real-time web chat relay, a Redis-backed and runtime-effective agent configuration surface, authenticated web session APIs, gateway-backed knowledge-source management, mounted Slack/Teams/Email entrypoints, a first-wave Azure AD web-login path, DB-backed admin CRUD for skills/config/models/approvals, chunk-persisted ingestion, and initial CI/IaC/container/test scaffolding. The largest remaining gaps are now the deeper enterprise/runtime architecture details, fully enforced tenant-grade identity boundaries, production-grade hybrid retrieval, and turning the new platform scaffolding into fully provisioned and instrumented deployments.

## Historical Baseline

The items below capture the originally identified gaps before implementation work in this pass. Their current status is tracked in the implementation table and verification log.

### Critical

1. Real-time web chat is not fully wired end to end.
   The runtime publishes `agent.thinking`, `agent.stream`, `agent.tool_call`, `agent.tool_result`, `agent.done`, and `session.updated`, but the gateway does not relay those NATS events back to connected WebSocket clients.

2. Session continuity is inconsistent for the web channel.
   The initial web message path and the follow-up WebSocket path do not share a stable web session/thread identifier, which can split a conversation into multiple sessions.

3. The analytics/admin API contract used by the portal is not fully deployed.
   The portal calls `/api/v1/admin/analytics/summary`, but the analytics route module is not mounted in the active gateway startup path.

### High

1. The active runtime path is simpler than the design's config-driven ReAct platform.
2. Enterprise auth, SSO, RBAC, and tenant isolation are mostly scaffolded.
3. The portal lacks the design's agent-control admin console and broader admin CRUD surface.
4. The data and knowledge layers are only partially active; much of the DB and ingestion design remains schema/prototype level.

### Medium

1. Channel coverage is partial; only Slack is bootstrapped from the gateway.
2. Cross-channel continuity is not implemented.
3. CI/CD, infra-as-code, observability, and tests described in the design are largely absent from the repo snapshot.

## Current Findings

This section is the refreshed gap analysis against the current repository state after the implementation work recorded below.

### Highest-Priority Remaining Gaps

1. The runtime is now substantially aligned with the design's declarative agent platform, but still has a smaller follow-up gap.
   Triage, resolver, and escalation now all execute through the same declarative ReAct runtime path, with agent definitions built from managed config plus model-routing overrides. Tool execution now flows through a richer governance chain including allowlists, RBAC, channel rules, input-sensitivity guards, rate limits, approval gates, durable tool bindings, direct integration targets, and live MCP server delegation. The remaining gap is no longer “can it execute through MCP,” but production follow-through: broader protocol interoperability validation, stronger remote health management, and deeper external dependency testing are still needed.

2. Auth, RBAC, and tenant isolation remain only partially implemented.
   The web chat path, session APIs, and KB admin routes now require authenticated identities, session detail/escalation/feedback routes enforce owner-or-admin access checks, and the web portal now has an Azure AD-style login/callback flow with the dev bypass limited to development builds. However, channel-originated identities still fall back through `resolveUser`, there is no full enterprise SSO path for Teams/Slack/Email adapters, and tenant isolation still depends on application-level logic and Redis key scoping rather than stronger data-boundary controls.

3. The data and knowledge layer is still behind the design.
   The portal now uses gateway-backed KB admin routes rather than calling ingestion endpoints directly, `packages/db/src/index.ts` now exposes a real first-wave repository surface, and the ingestion worker now persists article plus chunk rows with embedding/freshness metadata that the runtime KB search can consume. The remaining gap is deeper: the design's full pgvector/hybrid retrieval architecture, stronger migration-backed persistence rollout, and richer durable repository coverage are still incomplete.

### Medium-Priority Remaining Gaps

1. Multi-channel activation is now present, but still lightweight compared with the design.
   The active gateway bootstrap now mounts Slack, Teams, and Email adapters when enabled, and the gateway exposes inbound Slack and Teams webhook endpoints. The remaining gap is production completeness: channel auth, richer outbound behavior, and broader operational hardening for those adapters are still not at the design level.

2. Cross-channel session continuity is now partially implemented through Redis aliasing, but not through the design's richer identity/topic model.
   Session lookups now support linked-thread aliases plus a user-and-topic continuity key, which lets web/email/adapter traffic reuse an active session across more than one thread. The remaining gap is that this is still a heuristic continuity layer rather than the fuller cross-channel correlation model described in the design.

3. The broader admin/API surface from the design is still incomplete.
   The portal now has analytics, audit, agent-control, tool catalog, tool bindings, integrations, MCP server administration, skills, tenant configuration, model routing, approval queue, gateway-backed KB source management, tenant administration, user administration, and connector governance. Agent configs can now bind skills declaratively and the runtime merges those skill bindings into live prompts and tool allowlists. The remaining gap is the deeper design surface around fuller tenant/user lifecycle workflows, enterprise secrets/connector automation, and broader control-plane lifecycle orchestration.

4. Operations, infrastructure, observability, and automated testing remain largely absent from the repository.
   The repo now includes Dockerfiles, a GitHub Actions CI workflow, Helm chart scaffolding, Terraform module scaffolding, an OpenTelemetry collector config, and first-wave unit tests. The remaining gap is that these assets are still bootstrap-grade rather than a fully provisioned, production-validated delivery system.

## Implementation Tracker

| Item | Priority | Status | Notes |
| --- | --- | --- | --- |
| Save gap analysis to repo | High | Complete | This file was created on 2026-04-02. |
| Relay runtime `agent.*` events from NATS to portal WebSocket clients | Critical | Complete | Gateway now subscribes to runtime NATS events and forwards `agent.thinking`, `agent.stream`, `agent.tool_call`, `agent.tool_result`, `agent.done`, `agent.error`, and `session.updated` to WebSocket clients. |
| Stabilize web session continuity across initial send and follow-up messages | Critical | Complete | Web sessions now use a stable web session ID, and the initial user message is persisted into Redis-backed session history. |
| Mount analytics/admin summary routes in gateway startup | Critical | Complete | Gateway startup now mounts the analytics/admin route module used by the portal dashboard. |
| Reconcile portal auth token usage with gateway admin routes in dev | High | Complete | Portal API calls now read the persisted auth token correctly, and the gateway analytics routes accept the development `dev-token` path for local admin access. |
| Implement first agent-control admin API and UI | High | Complete | Added Redis-backed agent config storage, gateway admin routes, and a portal `/agents` console for editing models, prompts, loops, and tool access. |
| Make managed agent configs runtime-effective in the active runtime path | High | Complete | The runtime now loads tenant-scoped agent configs from Redis and applies them to the resolver ReAct loop plus escalation tool policy. |
| Enforce authenticated web chat/session access instead of anonymous fallbacks | High | Complete | Web chat send, session list/detail, session escalation, session feedback, and KB admin routes now require bearer identity and apply owner/admin access checks. |
| Move portal knowledge-source management behind gateway admin APIs | High | Complete | Added gateway KB source proxy routes and switched the portal knowledge page to create, list, delete, and trigger ingestion through the gateway. |
| Replace static dashboard agent cards with live config-backed status | Medium | Complete | Dashboard now reads current agent configuration instead of showing hard-coded agent status cards. |
| Tighten bearer-token identity resolution for portal admin/chat flows | High | Partial | Web entrypoints now enforce bearer identity correctly, but full SSO and strict tenant isolation are still not complete. |
| Activate Teams and Email gateway adapters alongside Slack | Medium | Complete | Gateway bootstrap now mounts Slack, Teams, and Email adapters, wires inbound handlers to the message router, and exposes Slack/Teams webhook endpoints. |
| Add cross-channel session linking beyond raw thread IDs | Medium | Partial | Session resolution now reuses active sessions via linked-thread and user/topic Redis aliases, but it is still a heuristic continuity model rather than the full design-specified correlation approach. |
| Implement first-wave DB package surface and schema extensions | High | Complete | `@entclaw/db` now exports a real Prisma-backed client singleton plus repositories for skills, approvals, tenant config, model routing, and KB search, and the Prisma schema now includes chunk, approval, routing, and config-snapshot entities. |
| Add Azure AD web login/callback flow and central RBAC permission matrix | High | Partial | The gateway now exposes login/callback routes and the portal can complete a web SSO redirect flow, but non-web channel SSO and persistent tenant/user enforcement are still incomplete. |
| Add admin CRUD for skills, tenant config, model routing, and approval queue | High | Complete | Gateway-backed admin APIs and matching portal pages now exist for skills, tenant config, model routing rules, and approval review. |
| Add governed tool execution with approval requests and model-routing overrides | High | Complete | Tool metadata now includes approval/tenant/risk policy, runtime tool execution can create approval requests, model-routing rules can override agent model selection, and approved tool calls now resume the original interrupted loop automatically. |
| Add tenant administration and user administration control-plane surfaces | High | Complete | The DB package, gateway, and portal now expose first-wave tenant CRUD plus tenant-scoped user management with role assignment. |
| Add connector governance admin APIs and portal surface | Medium | Complete | Connector governance is now managed through dedicated gateway routes and a portal control page instead of being hidden inside raw tenant config blobs. |
| Bind skills declaratively into live agent runtime definitions | High | Complete | Agent configs can now reference skill IDs, and the runtime merges the selected skills into the active system prompt and allowed tool set for each agent execution. |
| Persist KB chunks and embeddings during ingestion | High | Complete | The ingestion worker now stores chunked KB content with overlap, freshness, and embeddings, and runtime KB search can consume chunk-backed results from the DB service. |
| Add CI/CD, container, Helm, Terraform, and OpenTelemetry bootstrap assets | Medium | Partial | The repo now includes Dockerfiles, CI workflow, Helm chart, Terraform module skeletons, and an OTEL collector config, but these assets have not yet been exercised in a live deployment pipeline. |
| Add first-wave automated tests for auth, routing, and governed tools | Medium | Complete | Gateway and runtime now have unit tests covering dev-token auth, permission checks, model-routing precedence, approval gating, and DB-backed KB search behavior. |
| Replace bespoke triage/escalation runtime branches with a unified declarative agent platform | High | Complete | The runtime now builds declarative agent definitions for triage, resolver, and escalation, and all three agent types execute through the same ReAct loop with internal triage and declarative routing logic. |
| Expand runtime governance to richer MCP-style tool policy guards | High | Complete | Tool policy now includes channel, sensitivity, and rate-limit governance in addition to RBAC and approval gates, and the runtime registry now exposes a broader design-aligned workflow/infra tool surface. |
| Resume pending governed tool execution automatically after approval | Critical | Complete | Gateway approval resolution now emits a runtime-only continuation event, and the runtime consumes that event to replay the approved tool call and continue the interrupted ReAct loop without restarting the whole turn. |
| Refresh design gap analysis after implementation passes | High | Complete | Current findings were re-audited against `entclaw-detailed-design.md` and updated in this document. |
| Move integration targets, MCP servers, and tool bindings into the durable tenant control plane | High | Complete | `@entclaw/db` now persists tenant-scoped integration targets, MCP server definitions, and tool bindings through Postgres-backed config repositories, giving the runtime and gateway a durable source of record for execution backends. |
| Replace stubbed infrastructure, ServiceNow, and Entra tools with runtime-effective direct adapters | Critical | Complete | The runtime tool registry now resolves direct bindings into real infra HTTP adapters, ServiceNow ticket operations, and Entra Graph directory calls, with unconfigured integrations returning typed unknown/unconfigured results instead of false-positive success payloads. |
| Add live MCP server registration, discovery sync, and governed remote tool execution | Critical | Complete | Gateway admin APIs can now register MCP servers, sync discovered tools into the tool catalog plus tool bindings, and the runtime can execute bound tools through either remote HTTP/SSE-style MCP transport or stdio MCP transport with the existing governance pipeline still applied. |
| Add portal admin surfaces for integrations, MCP servers, and tool bindings | High | Complete | The portal now includes dedicated `/integrations`, `/mcp-servers`, and `/tool-bindings` control pages so operators can manage direct backends, MCP servers, and execution routing without code changes. |

## Verification Log

- `corepack pnpm install --force` completed successfully and repaired incomplete local package payloads in `node_modules`.
- `pnpm --filter @entclaw/gateway build` passed.
- `pnpm --filter @entclaw/agent-runtime build` passed.
- `pnpm --filter @entclaw/types build` passed after the second-pass shared type additions.
- `pnpm --filter @entclaw/web-portal build` passed after the new agent-control page and dashboard wiring.
- `pnpm build` passed at the workspace root after the dependency repair, including `@entclaw/web-portal`.
- `pnpm --filter @entclaw/agent-runtime build` passed again after the runtime config/ReAct activation work.
- `pnpm --filter @entclaw/gateway build` passed again after auth, channel, session-linking, and KB admin route implementation.
- `pnpm --filter @entclaw/web-portal build` passed again after moving KB management behind the gateway. The portal still emits a non-blocking Vite chunk-size warning.
- `pnpm build` passed again at the workspace root after the current implementation pass.
- `pnpm --filter @entclaw/db generate` passed after repairing Prisma schema defaults and relation wiring for the new DB surface.
- `pnpm --filter @entclaw/db build` passed after replacing the placeholder DB package with a real repository layer.
- `pnpm --filter @entclaw/gateway build` passed after adding Azure AD auth routes, admin CRUD routes, and approval event publication.
- `pnpm --filter @entclaw/agent-runtime build` passed after adding approval services, model routing, and governed tool execution changes.
- `pnpm --filter @entclaw/gateway test -- --run` passed with new auth/RBAC coverage.
- `pnpm --filter @entclaw/agent-runtime test -- --run` passed with new model-routing and governed-tool coverage.
- `pnpm --filter @entclaw/agent-runtime build` passed after wiring approval-continuation resumption.
- `pnpm --filter @entclaw/db build` passed after adding durable integration-target, MCP-server, and tool-binding repositories.
- `pnpm --filter @entclaw/gateway build` passed after adding integrations, MCP server, and tool-binding admin routes plus MCP tool-sync support.
- `pnpm --filter @entclaw/agent-runtime build` passed after adding direct integration adapters and the MCP bridge.
- `pnpm --filter @entclaw/web-portal build` passed after adding the Integrations, MCP Servers, and Tool Bindings pages. The portal still emits a non-blocking Vite chunk-size warning.
- `pnpm --filter @entclaw/gateway test -- --run src/routes/tools.test.ts src/routes/approvals.test.ts` passed.
- `pnpm --filter @entclaw/agent-runtime test -- --run src/tools/registry.test.ts src/agents/orchestrator.test.ts` passed.
- `pnpm --filter @entclaw/agent-runtime test -- --run` passed after adding approval-resume coverage.
- `pnpm --filter @entclaw/gateway build` passed after adding the runtime-only approval continuation event.
- `pnpm --filter @entclaw/gateway test -- --run` passed after adding approval route continuation-event coverage.
- `pnpm build` passed again at the workspace root after the approval-resume implementation. The portal still emits a non-blocking Vite chunk-size warning.
- `pnpm --filter @entclaw/types build` passed after adding tenant, user, connector, and extended RBAC control-plane types.
- `pnpm --filter @entclaw/db build` passed after adding tenant, user, connector, and skill-binding repository support.
- `pnpm --filter @entclaw/agent-runtime build` passed after wiring declarative skill binding into live agent definitions.
- `pnpm --filter @entclaw/agent-runtime test -- --run` passed with new runtime skill-binding coverage.
- `pnpm --filter @entclaw/gateway build` passed after adding tenant, user, and connector governance routes.
- `pnpm --filter @entclaw/gateway test -- --run` passed after extending centralized RBAC coverage.
- `pnpm --filter @entclaw/web-portal build` passed after adding tenants, users, connectors, and bound-skill management pages. The portal still emits a non-blocking Vite chunk-size warning.
- `pnpm build` passed again at the workspace root after the broader admin/control-plane implementation. The portal still emits a non-blocking Vite chunk-size warning.
- `PYTHONPYCACHEPREFIX=/tmp/entclaw-pycache python3 -m compileall services/ingestion-worker/src` passed after fixing the connector base syntax issue and chunk-persistence changes.
- `pnpm build` passed again at the workspace root after the DB, admin, ingestion, test, and platform-scaffolding work. The portal still emits a non-blocking Vite chunk-size warning.
- Docker image builds, Helm lint, and Terraform validate were scaffolded in CI, but were not executed locally in this pass.

## Implementation Notes

### Completed in the first implementation pass

1. Real-time gateway relay
   The gateway now subscribes to runtime NATS subjects and broadcasts the resulting events to WebSocket clients bound to the same session.

2. Session continuity and history
   Web-originated sessions now keep a stable identifier across the initial HTTP send and subsequent WebSocket traffic. User messages are persisted into session history, assistant final messages are persisted when the runtime emits `agent.done`, and runtime `session.updated` events now update the Redis session state.

3. Portal contract fixes
   The portal now hydrates chat history from the session API, tolerates late-arriving stream events, and uses the persisted auth token when calling backend APIs. This removes the earlier mismatch between the auth store and the fetch helper.

4. Admin analytics deployment
   The gateway now mounts the analytics/admin route module on startup. The analytics routes support the local development auth-bypass token so the dashboard can call them during development.

5. Build hardening
   TypeScript/build shims and config cleanups were applied so the workspace builds cleanly again after the feature work.

### Completed in the second implementation pass

1. Agent-control admin console
   The gateway now exposes Redis-backed admin routes for listing, updating, and resetting agent configurations, and the portal now has a dedicated `/agents` control surface for model/provider selection, prompt editing, loop tuning, and tool assignment.

2. Live agent status on the dashboard
   The dashboard now loads agent state from the backend agent-config API instead of rendering static hard-coded agent cards.

3. Auth and role improvements around admin/chat surfaces
   Bearer-token identity resolution now lives in the gateway auth service and is used by admin analytics, agent-config routes, HTTP chat sends, and WebSocket chat messages. The local `dev-token` path still works for development, but the implementation remains only a partial step toward full enterprise SSO.

4. Auditable config-change path
   Agent configuration updates and resets now emit audit events, which gives the new admin surface a first real governance trail.

### Completed in the third implementation pass

1. Runtime-effective agent configs
   The runtime now reads tenant-scoped agent configuration from Redis during live execution. Resolver work runs through the active ReAct loop with configured model/provider selection, loop limits, fallback chain metadata, and tool allowlists. Escalation tooling now also respects configured tool policy.

2. Authenticated web chat and session governance
   The web chat send path now requires bearer identity instead of silently accepting anonymous fallbacks. Session list/detail/escalation/feedback routes now require authenticated access and enforce owner-or-admin checks, which closes a major gap between the portal and the gateway security model.

3. Gateway-backed knowledge admin flow
   The gateway now exposes KB source list/create/delete/ingest routes that proxy to the ingestion service with tenant scoping, and the portal knowledge page now uses those routes instead of talking directly to the ingestion worker.

4. Multi-channel activation and continuity
   Slack, Teams, and Email adapters are now mounted in gateway startup when enabled, inbound Slack/Teams webhook endpoints are registered, and session resolution now includes linked-thread plus user/topic aliasing so active sessions can survive more than one channel/thread reference.

### Completed in the fourth implementation pass

1. Real DB package surface and schema expansion
   The placeholder `@entclaw/db` package has been replaced with a usable Prisma-backed repository layer for skills, approvals, tenant config, model routing, and KB retrieval. The Prisma schema now also includes `kb_chunks`, `approval_requests`, `model_routing_rules`, and config snapshot entities needed for the new control-plane features.

2. Azure AD-style web auth flow and stricter RBAC plumbing
   The gateway now exposes `/api/v1/auth/login` and `/api/v1/auth/callback`, the portal has an auth callback route, and the dev auth bypass is now explicitly limited to development builds. Shared RBAC permissions are centralized in the types package and are reused by gateway and runtime surfaces.

3. Admin completion pass for skills, config, models, and approvals
   The gateway now serves first-wave CRUD APIs for skills, tenant configuration, model routing, and approval resolution, and the portal now exposes corresponding admin pages and navigation.

4. Governed tools and approval/event path
   Runtime tool execution now understands policy metadata such as tenant scoping, approval requirements, destructive flags, risk levels, and audit-event hints. Approval requests are persisted, `approval.required` and `approval.resolved` events now flow over NATS/WebSocket, and model-routing rules can override provider/model selection for live runs.

5. Chunk-backed knowledge ingestion
   The ingestion worker now normalizes source content, chunks it with overlap, computes chunk embeddings in batches, and persists both article and chunk rows with freshness metadata. This gives the runtime's DB-backed KB search a real chunk dataset to target instead of article-only rows.

6. Platform delivery scaffolding and automated tests
   The repo now includes Dockerfiles for gateway/runtime/portal/ingestion, a GitHub Actions CI workflow, Helm chart scaffolding, Terraform module scaffolding, an OpenTelemetry collector config, and first-wave unit tests covering auth, model routing, and governed tool behavior.

### Completed in the fifth implementation pass

1. Unified declarative agent runtime
   The orchestrator no longer relies on bespoke triage and escalation classes for the active path. Instead, triage, resolver, and escalation are all driven through shared declarative agent definitions and the same ReAct loop, with triage running as an internal structured-output phase and routing declaratively into resolver or escalation.

2. Design-aligned governance chain for tool execution
   The runtime tool registry now enforces a richer policy sequence: tool allowlist, RBAC, channel compatibility, input-sensitivity guard, per-tool rate limit, and approval gating. This moves the runtime much closer to the design's MCP-governed execution model.

3. Broader MCP-style tool surface
   The active registry now includes additional design-aligned tools such as `doc_search`, `ticket_close`, `cmdb_lookup`, `approval_request`, `notify_channel`, and `runbook_execute`, not just the earlier resolver-only subset.

4. Runtime verification coverage for the declarative path
   The runtime test suite now includes explicit coverage for declarative triage-to-resolver and triage-to-escalation routing, in addition to the earlier model-routing and governed-tool tests.

### Completed in the sixth implementation pass

1. Tenant and user administration
   The shared types, DB layer, gateway, and portal now expose first-wave tenant CRUD plus tenant-scoped user administration with role assignment, which closes a large part of the remaining control-plane gap.

2. Connector governance surface
   Connector governance now has a dedicated repository, gateway API, and portal page for channel enablement, auth mode, scopes, and governance metadata rather than relying on opaque config JSON alone.

3. Declarative runtime-skill binding
   Agent configs can now store bound skill IDs, the agent-control portal supports selecting those skills, and the runtime merges the chosen skills into live prompts and tool allowlists before each agent run.

### Still Open After This Pass

1. Enterprise SSO, strict RBAC enforcement across all channels, and stronger tenant isolation remain only partially implemented.
2. The broader admin surface is now much stronger, but fuller tenant/user lifecycle workflows, secrets automation, and richer enterprise control-plane orchestration are still incomplete.
3. The data and knowledge layers are now active enough to persist chunked content, but the full pgvector/hybrid retrieval architecture, migration rollout, and production connector depth are still incomplete.
4. CI/CD, infrastructure-as-code, observability, and automated tests now exist as first-wave scaffolding, but they still need full production validation and deeper coverage.
5. Direct integrations and MCP mediation are now live in code, but they still need staged environment validation, deeper health/alerting, and production runbooks before the platform is truly GA-ready.
