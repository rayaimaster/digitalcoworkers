# EntClaw User Manual

## Purpose

This manual explains how to use the current EntClaw web application as it exists in this repository today.

It is written for:

- support agents using chat and sessions
- tenant and platform admins using the control-plane pages
- developers running the app locally with the development auth bypass

This manual focuses on the supported React portal in `apps/web-portal`.

## What EntClaw Is

EntClaw is an IT helpdesk AI platform with:

- a web chat experience for support requests
- a gateway that handles auth, sessions, and realtime events
- an agent runtime that runs triage, resolver, and escalation agents
- admin surfaces for tools, skills, connectors, users, model routing, approvals, and tenant configuration

## Main Pages

The portal currently includes these pages:

| Page | Purpose |
|------|---------|
| `Dashboard` | Operations overview and summary charts |
| `Chat` | Start a new AI helpdesk conversation |
| `Sessions` | Browse active conversations and open a session transcript |
| `Knowledge` | Add and manage knowledge sources |
| `Audit Logs` | Review audit events |
| `AI Agents` | Configure agent prompts, tools, models, and loop settings |
| `Tool Catalog` | Manage tool policy, approvals, risk, and channel access |
| `Skills` | Create reusable instruction bundles and tool bundles |
| `Users` | Create and edit user identities and roles |
| `Connectors` | Configure connector governance per channel |
| `Tenants` | Create and edit tenants |
| `Model Routing` | Set provider/model rules by scope |
| `Approvals` | Review and approve or deny risky tool requests |
| `Tenant Config` | Edit feature flags and security policy JSON |

## Roles

Current application roles are:

- `platform_admin`
- `tenant_admin`
- `it_admin`
- `it_agent`
- `end_user`

Current permission behavior is driven by the shared RBAC matrix in `packages/types/src/index.ts`.

### Role Summary

| Role | Main Meaning |
|------|--------------|
| `platform_admin` | Full control-plane admin across tenants |
| `tenant_admin` | Full tenant-level admin, but not tenant creation/management |
| `it_admin` | Operational admin with partial backend permissions |
| `it_agent` | Support operator for dashboard and escalation workflows |
| `end_user` | Basic signed-in user with chat access |

### Important UI Note

The current sidebar only exposes the full control-plane navigation to:

- `platform_admin`
- `tenant_admin`

That means:

- `it_admin` has some backend permissions, but the portal does not currently expose the full admin menu for that role
- lower roles may still see some base navigation, but backend APIs can reject actions they are not allowed to perform

## Signing In

## Production-style sign-in

If development auth bypass is disabled, the login page redirects you to Azure AD.

Typical flow:

1. Open the portal.
2. Click `Sign in with Azure AD`.
3. Complete enterprise sign-in.
4. The portal returns to the dashboard after the callback finishes.

## Local development sign-in

For local development, the portal can bypass Azure AD.

In `apps/web-portal/.env`:

```bash
VITE_DISABLE_AUTH=true
VITE_DEV_BYPASS_ROLE=platform_admin
```

In `services/gateway/.env`:

```bash
DEV_BYPASS_ROLE=platform_admin
```

Supported bypass roles are:

- `platform_admin`
- `tenant_admin`
- `it_admin`
- `it_agent`
- `end_user`

If you change either role value, restart the portal and gateway. Keep both files aligned so the UI role and backend role match.

## Local Startup

For a full local app experience, the following must be running:

- PostgreSQL
- Redis
- NATS with JetStream
- gateway
- agent runtime
- web portal

Recommended sequence:

1. Start NATS with JetStream:

```bash
nats-server -js
```

2. Start PostgreSQL and Redis:

```bash
brew services start postgresql@16
brew services start redis
```

3. Make sure your service env files exist:

```bash
cp services/gateway/.env.example services/gateway/.env
cp services/agent-runtime/.env.example services/agent-runtime/.env
cp apps/web-portal/.env.example apps/web-portal/.env
```

4. Apply the schema:

```bash
pnpm db:push
```

5. Build once:

```bash
pnpm build
```

6. Start the services:

```bash
pnpm --filter @entclaw/gateway dev
pnpm --filter @entclaw/agent-runtime dev
pnpm --filter @entclaw/web-portal dev
```

7. Open the portal:

```text
http://localhost:5173
```

For detailed machine setup, see the main `README.md`.

## Dashboard

The `Dashboard` page gives a quick operational summary.

It currently shows:

- AI deflection rate
- average response time
- resolved-today count
- SLA compliance
- sessions this week chart
- top categories chart
- active sessions by priority
- active AI agent cards

Use this page to:

- check general system posture
- verify whether agent configs are enabled
- refresh summary data quickly with the `Refresh` button

Notes:

- If the analytics API is unavailable, demo-style fallback values may still appear
- This page is most useful for admins and support operators

## Chat

The `Chat` page is the main end-user workflow.

### Starting a conversation

1. Open `Chat`.
2. Type your issue into the text box.
3. Press `Enter` to send.
4. Use `Shift+Enter` for a newline.

There are also quick actions for common issues:

- `Password reset`
- `VPN not working`
- `Software install request`
- `Account access issue`

### What happens after sending

For a new chat:

- the portal sends the first message through the gateway
- a session is created
- the app redirects to `/sessions/:id`

For an existing chat:

- messages continue over the WebSocket channel
- you see realtime updates such as:
  - `Thinking…`
  - tool-call messages
  - streamed response text
  - final answer

### Escalating a session

When viewing a session-backed chat, the header includes an `Escalate` button.

Use this when:

- the answer is unsafe or insufficient
- the issue is urgent
- human follow-up is required

After escalation, the chat will show a system notice telling you the case has been escalated to a human IT agent.

### Feedback

The current session feedback API exists, but the visible chat UI is primarily focused on sending messages and escalation.

## Sessions

The `Sessions` page lists current conversation sessions from the Redis session store.

Each session card shows:

- session ID
- priority badge
- state
- channel
- tenant
- created timestamp
- updated timestamp

Use this page to:

1. review active conversations
2. identify priority sessions quickly
3. open a session transcript using `Open Session`

This page is especially useful for support staff and admins monitoring ongoing requests.

## Knowledge

The `Knowledge` page manages AI grounding sources.

### Supported source types in the current UI

- `Confluence Cloud`
- `SharePoint`
- `Manual Upload`

### Adding a source

1. Click `Add Source`.
2. Choose a source type.
3. Fill in the source-specific fields.
4. Click `Add & Trigger Ingestion`.

For `Confluence`, the current form asks for:

- Atlassian domain
- space key
- email / username
- API token

For `SharePoint`, the current form asks for:

- site ID / site path

### Managing sources

For each source, you can:

- review its type and status
- trigger sync manually with `Sync`
- remove it with the delete icon

### Notes

- The page is designed around KB source management, not full document browsing
- Successful ingestion depends on the ingestion backend and the connector credentials being valid

## Audit Logs

The `Audit Logs` page is for reviewing recorded events.

It supports:

- search by event, actor, or session
- event-type filtering
- refresh
- basic pagination

Typical event types include:

- `session.created`
- `session.resolved`
- `tool.called`
- `tool.denied`
- `auth.denied`
- `sla.breached`

Use this page when you need:

- operational traceability
- security review
- approval auditing
- tool-use investigation

## AI Agents

The `AI Agents` page is the main runtime tuning console.

It lets you configure the three main agents:

- `triage`
- `resolver`
- `escalation`

### What you can change

Per agent, the current UI supports:

- enabled / paused state
- model provider
- model name
- max iterations
- confidence threshold
- system prompt
- allowed tools
- fallback chain
- bound skills
- loop tuning settings:
  - repeat threshold
  - ping-pong cycles
  - no-progress threshold
  - circuit breaker

### When to use this page

Use `AI Agents` when you want to:

- change the main model used by an agent
- tighten or expand the tools an agent may use
- tune prompt behavior
- pause an agent temporarily
- test a skill binding

### Resetting agents

Each agent card has `Reset Defaults`.

Use this if:

- experimentation produced a bad configuration
- you want to return to the default baseline stored in the gateway config store

### Important note on skills

Bound skills currently affect agents by:

- extending the live system prompt
- extending the live allowed-tool set

The current runtime does not yet expose a fully automatic skill-trigger engine from chat input alone. Binding is the active path.

## Tool Catalog

The `Tool Catalog` page manages governance for runtime-visible tools.

This is where you manage:

- tool description
- enabled / disabled state
- category
- risk level
- input sensitivity
- timeout
- required permissions
- audit events
- rate limit
- approval requirement
- destructive flag
- tenant-scoped flag
- allowed channels
- MCP namespace

### What this page is for

Use `Tool Catalog` to control:

- whether an agent can see a tool at runtime
- whether a tool requires approval
- channel and risk governance
- tenant-level overrides of built-in tool policy

### What this page is not for

Tool Catalog does not create runtime code.

That means:

- a tool can exist as a `catalog-only` entry
- such an entry can be governed in the UI
- but it will not execute until there is a matching runtime implementation

### Common workflow

1. Open `Tool Catalog`.
2. Select an existing tool or click `New Tool`.
3. Edit policy and metadata.
4. Click `Save Tool`.

Use `Reset to Default` on built-in tools if you want to discard your override.

## Skills

The `Skills` page manages reusable instruction bundles.

Each skill currently includes:

- name
- description
- system prompt
- additional instructions
- allowed tools
- trigger type
- enabled flag

### What skills do

In the current app, skills are mainly used as reusable prompt overlays that can be bound to agents.

They are helpful when you want to create a reusable behavior pack such as:

- `VPN Support`
- `Password Reset Assistant`
- `Knowledge-First Triage`

### Common workflow

1. Open `Skills`.
2. Fill in the skill fields.
3. Set `Allowed tools`.
4. Click `Save Skill`.
5. Go to `AI Agents`.
6. Bind the saved skill to the target agent.

## Users

The `Users` page is for managing user identities and role assignments.

### What you can do

- create a user
- update a user
- assign a role
- set display name and department

### Tenant behavior

- `platform_admin` can choose a tenant first
- other roles use the active tenant context only

### Common workflow

1. Open `Users`.
2. Choose a tenant if shown.
3. Enter email, display name, department, and role.
4. Click `Save User`.
5. Select an existing user card to load it back into the editor.

## Connectors

The `Connectors` page is the governance console for channel adapters.

It manages channel-level settings for:

- `web`
- `slack`
- `teams`
- `email`

### What you can configure

- enabled / disabled
- mode:
  - `disabled`
  - `inbound`
  - `outbound`
  - `bidirectional`
- auth mode
- status
- client ID
- webhook URL
- from address
- external tenant ID
- scopes
- allowed domains

### When to use this page

Use it when:

- preparing a connector rollout
- restricting or enabling specific channels
- recording connector auth and tenant mapping metadata

## Tenants

The `Tenants` page is for `platform_admin` users.

Use it to:

- create a tenant
- update tenant name
- update tenant slug
- review approximate user counts

This is the organization-level control plane.

## Model Routing

The `Model Routing` page controls provider/model selection rules.

### What you can configure

Each rule can set:

- `scope`
  - `global`
  - `tenant`
  - `agent`
- target `agentType`
- `provider`
- `model`
- `fallbackChain`

Supported provider values currently shown in the UI:

- `azure-openai`
- `openai`
- `ollama`
- `vllm`
- `lmstudio`
- `bedrock`

### When to use this page

Use `Model Routing` if you want to:

- route different agents to different providers
- set tenant-specific model behavior
- define fallback order when a provider is unavailable

### Important limitation

This page chooses providers and models, but it does not configure provider credentials or endpoints.

Those are still set in environment variables for the runtime service.

## Approvals

The `Approvals` page is the queue for approval-gated tool actions.

It shows:

- tool name
- status
- session ID
- risk level
- requesting agent
- justification

For pending requests, you can:

- `Approve`
- `Deny`

Use this page when tools such as destructive or high-risk actions are paused for human review.

## Tenant Configuration

The `Tenant Config` page lets you edit tenant-level JSON blobs.

The current UI focuses on:

- `securityPolicies`
- `features`

Use this page when you need to:

- turn feature flags on or off
- adjust tenant policy data
- test tenant-specific behavior

Important caution:

- the page expects valid JSON
- invalid JSON will fail on save

## Common Tasks

## Start a new support conversation

1. Open `Chat`.
2. Enter the issue.
3. Press `Enter`.
4. Wait for the agent response.
5. Escalate if needed.

## Review current workload

1. Open `Dashboard` for summary metrics.
2. Open `Sessions` for active conversation details.
3. Open `Audit Logs` if you need event-level investigation.

## Add Confluence knowledge

1. Open `Knowledge`.
2. Click `Add Source`.
3. Choose `Confluence Cloud`.
4. Enter domain, space key, email, and API token.
5. Save the source.
6. Trigger sync.

## Make the resolver use LM Studio

There are two pieces:

1. Configure the runtime connection in `services/agent-runtime/.env`
2. Choose the provider in the portal

Example runtime env:

```bash
LMSTUDIO_BASE_URL=http://localhost:1234
LMSTUDIO_MODEL=your-loaded-model
```

Then:

1. Open `AI Agents` to set the resolver `Model Provider` to `lmstudio`
2. Or open `Model Routing` and create a rule for `resolver`

## Test a lower-privilege role in local development

In `apps/web-portal/.env`:

```bash
VITE_DISABLE_AUTH=true
VITE_DEV_BYPASS_ROLE=it_agent
```

In `services/gateway/.env`:

```bash
DEV_BYPASS_ROLE=it_agent
```

Restart both portal and gateway afterward.

## Current Limitations and Practical Notes

These are important for real usage:

- The portal shows the current dev user name as `Dev User`; changing role does not change that display name.
- Provider credentials and base URLs are still environment-driven; there is no full provider-settings console yet.
- Tool Catalog can create `catalog-only` tools that do not execute until implemented in runtime code.
- Skills are primarily applied through agent binding today, not fully automatic message-time triggering.
- The current base navigation can expose pages that lower-privilege users may not be allowed to use fully.
- Some dashboards and pages may show fallback/demo-like values if backend services are unavailable.
- The knowledge UI focuses on source management, not full content browsing.

## Troubleshooting

## The portal loads but admin pages fail

Check that all required services are running:

- PostgreSQL
- Redis
- NATS with JetStream
- gateway
- agent runtime

## The portal says auth bypass is enabled but permissions look wrong

Make sure these two env values match:

- `apps/web-portal/.env` -> `VITE_DEV_BYPASS_ROLE`
- `services/gateway/.env` -> `DEV_BYPASS_ROLE`

Then restart both the portal and the gateway.

## Provider selection is visible, but requests still fail

Remember:

- the portal chooses provider/model
- the runtime `.env` provides the actual endpoint and credentials

If you choose `lmstudio`, `ollama`, or `vllm`, make sure the corresponding local inference server is actually running.

## Chat page shows connection errors

Confirm:

- gateway is up on `localhost:3000`
- the portal `VITE_API_URL` is correct
- NATS and Redis are running
- agent runtime is subscribed and healthy

## Suggested First Walkthrough

If you are new to the app, use this sequence:

1. Sign in.
2. Open `Dashboard`.
3. Send a test issue through `Chat`.
4. Open the created record in `Sessions`.
5. Visit `Knowledge` and review existing sources.
6. If you are an admin, open `AI Agents`, `Tool Catalog`, and `Model Routing`.
7. If approvals are part of your workflow, review `Approvals`.

## Related Docs

Additional repo documentation you may find useful:

- `README.md`
- `docs/tools-implementation-guidance.md`
- `docs/webchat-vpn-status-flow.md`
- `docs/gap-analysis.md`
