# EntClaw Remaining Gaps Implementation Plan

## Summary

Implement the remaining platform work in four dependent phases:

1. **Security and tenant foundation**
   Ship Azure AD-first SSO, centralized RBAC, tenant-aware identity resolution, and a real DB service surface so all later work rests on persistent auth/config/data primitives.

2. **Declarative runtime and governed tools**
   Replace the remaining bespoke runtime paths with a declarative agent platform: config-driven triage/resolver/escalation, MCP tool registry metadata, permission guards, approval gates, and auditable execution.

3. **Admin and knowledge platform completion**
   Add the missing admin APIs and portal surfaces for skills, tenant config, and model routing; implement chunk-based ingestion and hybrid retrieval backed by PostgreSQL/pgvector.

4. **Platform delivery and hardening**
   Add CI/CD, Terraform, Helm, Dockerfiles, OpenTelemetry, and a test pyramid that covers gateway, runtime, portal, and data flows end to end.

Defaults chosen:
- **Identity:** Azure AD first, with provider abstraction preserved so Okta can be added later.
- **Platform stack:** GitHub Actions + Terraform + Helm + OpenTelemetry, matching the design.
- **Runtime rollout:** feature-flagged cutover from current mixed runtime to the fully declarative path.
- **Session storage:** keep Redis for hot session state initially, add PostgreSQL as the source of record for durable entities.

## Key Implementation Changes

### Phase 1: Security, tenant, and persistence foundation

- Implement a real `@entclaw/db` package surface backed by Prisma client exports plus repository/service helpers for tenants, users, roles, configs, sessions, audit logs, KB sources, KB articles, and KB chunks.
- Extend the schema to align with the design’s persistent control-plane model:
  - `tenants`, `users`, `roles`, `tenant_configs`, `agent_configs`, `model_routing_rules`, `skills`, `approval_requests`, `kb_chunks`
  - add foreign keys and indexes needed for tenant-scoped reads and hybrid retrieval
- Introduce a centralized auth module with:
  - Azure AD OIDC/OAuth flow for the web portal
  - JWT validation middleware for gateway admin/chat routes
  - identity resolution contract shared by web, Slack, Teams, and Email adapters
  - role mapping from Azure AD groups into the existing 5-role hierarchy
- Replace ad hoc gateway permission checks with a reusable RBAC engine:
  - action-to-permission matrix defined once
  - enforcement at gateway route layer, runtime tool layer, and admin API layer
  - strict tenant scoping on every request and persisted entity
- Add tenant resolution rules:
  - web: derive tenant from JWT claims
  - Teams/Slack/Email: derive tenant from channel binding/config, then map sender identity into a tenant user
  - reject unresolved or cross-tenant identities by default
- Keep `VITE_DISABLE_AUTH` dev bypass, but isolate it behind `development`-only checks and block it in production builds.

### Phase 2: Declarative runtime and governed MCP tool platform

- Introduce a single declarative runtime contract for all agents:
  - `AgentDefinition` / `ManagedAgentConfig` becomes the active runtime source for triage, resolver, and escalation
  - each agent declares prompts, model routing, allowed tools, escalation policy, confidence thresholds, and loop limits
- Replace remaining bespoke triage/escalation execution with the same orchestrated runtime used by resolver:
  - triage emits structured classification output
  - escalation uses declarative rules plus governed tool calls
  - orchestrator becomes a thin planner/router, not a business-logic container
- Expand tool registry metadata so each tool declares:
  - category, permissions, destructive flag, approval requirement, tenant scope, timeout, audit policy
- Implement runtime guard chain for every tool call:
  - schema validation
  - RBAC permission check
  - tenant/context validation
  - approval gate for destructive or high-risk actions
  - audit log emission for requested, approved, denied, executed, failed
- Add approval workflow interfaces:
  - `approval_requests` persistent store
  - runtime event `approval.required`
  - admin/agent UI action to approve or deny
  - timeout path defaults to deny and escalate
- Implement model routing rules as a first-class admin-managed config:
  - per-agent default provider/model
  - ordered fallback chain
  - tenant-specific overrides
  - environment-safe defaults when a provider is unavailable
- Preserve current NATS event shapes where possible, but add explicit event types for approval and governed tool lifecycle.

### Phase 3: Missing admin surface and knowledge/retrieval platform

- Add gateway-backed admin APIs for the remaining design modules:
  - `CRUD /api/v1/admin/skills`
  - `CRUD /api/v1/admin/config`
  - `PUT/GET /api/v1/admin/models`
  - expand existing agent APIs to reference model routing and skill binding instead of freeform strings only
- Add matching portal pages and navigation for:
  - Skills
  - Tenant Configuration
  - Model Routing
  - Approval Queue
- Define public API contracts now so implementation is unambiguous:
  - `Skill`: id, tenantId, name, description, systemPrompt/additionalInstructions, allowedTools, enabled, updatedAt
  - `TenantConfig`: tenantId, channelBindings, featureFlags, SLA defaults, security policies
  - `ModelRoutingRule`: scope (`global|tenant|agent`), provider, model, fallbackChain, conditions, enabled
  - `ApprovalRequest`: id, sessionId, toolName, requestedByAgent, riskLevel, status, requestedAt, resolvedAt, resolvedBy
- Complete the knowledge pipeline:
  - ingestion stores both article records and `kb_chunks`
  - chunking target: ~500-token chunks with overlap, cleaning, freshness metadata
  - embeddings stored in pgvector-backed chunk rows
  - retrieval service performs vector + keyword search, reciprocal-rank fusion, tenant filter, freshness rerank
- Add a dedicated retrieval service contract used by the runtime instead of the current stub KB search:
  - input: tenantId, query, topK, optional category/session context
  - output: ranked chunk hits plus source article metadata
- Expand ingestion sources to match the design plan:
  - Confluence and SharePoint first
  - leave ServiceNow KB and resolved-ticket ingestion behind the same connector abstraction, but schedule them after the first production retrieval path is stable

### Phase 4: CI/CD, IaC, observability, and quality gates

- Add Dockerfiles for gateway, agent-runtime, ingestion-worker, and portal.
- Add Helm chart(s) for local/dev AKS-style deployment with values for Redis, NATS, Postgres, Azure AD, and model-provider secrets.
- Add Terraform modules for:
  - AKS
  - PostgreSQL
  - Redis
  - NATS
  - storage bucket/object store for original documents
  - Azure AD app registration inputs/outputs as environment variables or secrets wiring
- Add GitHub Actions workflows:
  - install/build/typecheck
  - unit/integration tests
  - portal build
  - Docker image build
  - Helm chart validation
  - Terraform validation/plan
- Instrument gateway, runtime, and ingestion with OpenTelemetry:
  - trace inbound request/channel event -> runtime -> tool calls -> DB queries
  - metrics for latency, tool failures, approval queue length, KB retrieval quality, session volume
  - structured logs with `tenantId`, `sessionId`, `agentType`, `toolName`, `requestId`
- Add the test pyramid:
  - unit tests for RBAC, runtime guards, model routing, chunking, retrieval ranking
  - integration tests for gateway auth/session routes, approval workflow, KB ingestion/retrieval
  - end-to-end tests for portal login/chat/admin flows
  - channel-adapter contract tests for Teams/Slack/Email identity mapping

## Public API and Type Additions

- Add or expand shared types for:
  - `Skill`
  - `TenantConfig`
  - `ModelRoutingRule`
  - `ApprovalRequest`
  - `KBChunk`
  - `ToolExecutionPolicy`
  - `ResolvedIdentity` / channel binding metadata
- Add gateway APIs:
  - `GET/POST/PUT/DELETE /api/v1/admin/skills`
  - `GET/PUT /api/v1/admin/config`
  - `GET/PUT /api/v1/admin/models`
  - `GET/POST /api/v1/admin/approvals`
- Add runtime event contracts:
  - `approval.required`
  - `approval.resolved`
  - `tool.denied`
  - `tool.approved`
- Keep current `agent.*` and `session.updated` events, but document them as the stable realtime contract for the portal.

## Test Plan and Acceptance Criteria

- **Auth and tenant isolation**
  - Azure AD login works for the portal
  - JWT-derived tenant and role are enforced on every admin/chat route
  - cross-tenant requests are denied
  - unresolved channel identity is denied, not silently accepted
- **Declarative runtime**
  - triage, resolver, and escalation all execute from persisted config
  - destructive tools cannot run without approval
  - approval denial or timeout prevents execution and emits audit events
  - model fallback executes in the declared order
- **Knowledge**
  - ingestion creates article + chunk rows
  - hybrid retrieval returns tenant-filtered, ranked results
  - runtime KB search consumes the real retrieval service, not stub data
- **Admin**
  - skills, tenant config, model routing, and approval queue are manageable from portal + API
  - edits persist and affect runtime behavior without code changes
- **Platform**
  - GitHub Actions passes on PR
  - `terraform validate`, Helm lint/template, and Docker builds pass
  - traces and metrics are emitted for chat, runtime, and ingestion paths

Exit criteria for this program:
- A Slack/Teams/Email/web message resolves to an Azure AD-backed identity, enforces RBAC and tenant boundaries, runs through the declarative runtime, uses governed tools and real KB retrieval, and appears in the portal with auditable lifecycle events.
- The repo can be built, tested, containerized, deployed through the defined stack, and observed end to end.

## Assumptions

- Azure AD is the only production SSO target for the first implementation wave; Okta remains a planned follow-on via the same provider abstraction.
- Redis remains the hot session/cache layer in the near term; PostgreSQL becomes the durable system of record for config, approval, audit, and knowledge entities.
- Existing portal routes (`dashboard`, `chat`, `sessions`, `knowledge`, `agents`, `audit`) stay in place; new admin areas are additive.
- Current Slack/Teams/Email adapters are evolved in place rather than replaced.
- The implementation should preserve current dev ergonomics, including the local auth bypass, while moving all production paths to strict authenticated behavior.
