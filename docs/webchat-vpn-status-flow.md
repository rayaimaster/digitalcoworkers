# Web Chat VPN Status Request Flow

## Scope

This document explains, with current code logic, what happens when a user sends a web chat message such as:

`What is the VPN status?`

It covers:

1. The portal request path.
2. Gateway authentication, sessioning, and dispatch.
3. Runtime orchestration across triage, resolver, and escalation.
4. LLM/provider behavior.
5. How tools are exposed, governed, and executed.
6. How skills can influence the flow.
7. The exact current behavior for a VPN status request.

## Short Answer

Today, a web chat VPN-status request usually flows like this:

1. The portal sends the message to the gateway.
2. The gateway authenticates the user, creates or resumes a Redis session, stores the user message, and publishes `agent.message` to NATS.
3. The agent runtime receives that event, loads tenant tool policy and agent configs, then runs the declarative `triage` agent first.
4. Triage classifies the message as a `password/access` or network-style issue and routes it to `resolver`.
5. The resolver enters the ReAct loop and gets a tool list that can include `kb_search` and `infra_status`.
6. With the current stubbed Azure provider logic, the resolver typically chooses `kb_search` first for VPN/network/access text.
7. The KB result is injected back into the conversation history.
8. The resolver LLM/provider then produces the final answer.
9. The gateway relays realtime events like `agent.thinking`, `agent.tool_call`, `agent.tool_result`, and `agent.done` back to the portal over WebSocket.

Important current nuance:

- `infra_status` is available and governed as a real runtime tool.
- But the current stub resolver logic does not automatically prefer it for VPN questions.
- So a VPN question usually becomes a KB-assisted answer first, unless the model/provider behavior is changed or a bound skill strongly nudges the agent toward `infra_status`.

## Flowchart

```mermaid
flowchart TD
  A["User types 'What is the VPN status?' in the web portal"] --> B["ChatPage sends request<br/>POST /api/v1/chat/message or WS message.send"]
  B --> C["Gateway resolves identity and builds InboundEnvelope"]
  C --> D["MessageRouter checks RBAC, creates or resumes Redis session, stores user message"]
  D --> E["Gateway publishes NATS event: agent.message"]
  E --> F["Agent Runtime receives agent.message"]
  F --> G["Orchestrator hydrates tenant Tool Catalog and loads agent configs"]
  G --> H["Bound skills are merged into systemPrompt and allowedTools"]
  H --> I["Triage agent runs in structured_json mode"]
  I --> J["Triage decision: priority 2, password/access or network-style issue, route = resolve"]
  J --> K["Resolver agent starts ReAct loop"]
  K --> L["ModelRouter selects provider and sends messages + enabled allowed tools"]
  L --> M{"Which tool does provider choose?"}
  M --> N["Current stub path usually chooses kb_search"]
  M --> O["Alternative path: provider chooses infra_status"]
  N --> P["ToolRegistry governance checks"]
  O --> P
  P --> Q{"Allowed by policy?"}
  Q -->|No| R["tool.denied or approval flow"]
  Q -->|Yes| S["Execute tool"]
  S --> T["Tool result added to conversation history"]
  T --> U["Resolver runs again with updated history"]
  U --> V["Final answer produced"]
  V --> W["Runtime publishes agent.done"]
  W --> X["Gateway relays realtime events to portal WS"]
  X --> Y["User sees answer in chat UI"]
```

## Detailed End-to-End Walkthrough

## 1. Portal request entry

The web portal chat screen lives in `apps/web-portal/src/pages/ChatPage.tsx`.

When the user submits a message:

- `sendMessage()` appends the user message to local UI state.
- If there is no session yet, it calls `api.sendMessage({ text, tenantId: 'default' })`.
- If there is already a session, it sends a WebSocket message `{ type: 'message.send', text }`.

Relevant code:

- `apps/web-portal/src/pages/ChatPage.tsx:169-185`
- `apps/web-portal/src/services/api.ts:48-52`

The portal also listens for realtime gateway/runtime events:

- `agent.thinking`
- `agent.stream`
- `agent.tool_call`
- `agent.tool_result`
- `agent.done`
- `session.updated`
- `error`

That behavior is in:

- `apps/web-portal/src/pages/ChatPage.tsx:150-165`

So the chat UI is not waiting for a single blocking HTTP response. The first message creates the session through HTTP, and the continuing agent lifecycle is shown through WebSocket events.

## 2. Gateway receives the message

The gateway chat entrypoints are in `services/gateway/src/routes/index.ts`.

There are two main web-chat paths:

1. `POST /api/v1/chat/message`
2. `GET /api/v1/ws` with incoming `message.send` websocket frames

Relevant code:

- `services/gateway/src/routes/index.ts:177-201`
- `services/gateway/src/routes/index.ts:296-335`

For a new web request, the gateway does the following:

1. Resolves the caller identity.
2. Builds an `InboundEnvelope`.
3. Passes that envelope to `MessageRouter.route(envelope)`.

The envelope contains:

- `channelId: 'web'`
- `tenantId`
- `userId`
- `threadId`
- `content.text`
- `timestamp`
- `identity`

For web chat, this envelope is the normalized message contract between channel adapters and the runtime.

## 3. Authentication and identity resolution

Identity handling is in `services/gateway/src/services/auth.ts`.

Relevant code:

- `services/gateway/src/services/auth.ts:44-89`
- `services/gateway/src/services/auth.ts:111-130`

Behavior:

1. The gateway tries to read a Bearer token.
2. If the token is `dev-token`, it resolves to a built-in local admin identity:
   - `userId: dev-user`
   - `tenantId: default`
   - `email: dev@local`
   - `role: platform_admin`
3. Otherwise it verifies the JWT and infers role from claims/groups.

For the current local dev setup, most portal calls use the `dev-token` path.

RBAC then runs through `checkAccess(identity, action)`.

For chat send, `send_message` is currently always allowed:

- `services/gateway/src/services/auth.ts:128`

So for a VPN question, auth mainly determines:

- who the user is
- what tenant the message belongs to
- what tool permissions may apply later

## 4. Session creation and message persistence in the gateway

Once the envelope reaches `MessageRouter.route()`, the gateway performs session work.

Relevant code:

- `services/gateway/src/services/message-router.ts:43-93`
- `services/gateway/src/services/session-manager.ts:41-92`
- `services/gateway/src/services/session-manager.ts:208-214`

The router does this:

1. Ensures identity is present.
2. Checks `send_message`.
3. Calls `session.getOrCreate(envelope)`.
4. Appends the user message to the Redis-backed session.
5. Emits an audit event.
6. Publishes `agent.message` to NATS.

The session manager does this:

1. Checks whether the exact thread already maps to a session.
2. Checks alias mappings.
3. Checks continuity aliases based on a topic fingerprint.
4. Creates a new session if nothing matches.

For web chat specifically:

- the session id becomes the web thread id
- `session.id = envelope.threadId` for `channelId === 'web'`

Relevant code:

- `services/gateway/src/services/session-manager.ts:65`

Priority is inferred from the incoming text. VPN text matches the priority-2 rule:

- `/vpn|password\s*reset|locked\s*out|cannot\s*access|urgent/`

Relevant code:

- `services/gateway/src/services/session-manager.ts:208-214`

So `"What is the VPN status?"` becomes a priority `2` session very early, before the runtime ever sees it.

## 5. Gateway dispatch to runtime via NATS

After session persistence, the gateway publishes:

`agent.message`

Payload:

- `envelope`
- `sessionId`
- `priority`

Relevant code:

- `services/gateway/src/services/message-router.ts:84-89`

This is the boundary where the gateway hands off from channel/session concerns to agent/runtime concerns.

## 6. Runtime bootstrap and subscription

The runtime entrypoint is `services/agent-runtime/src/index.ts`.

Relevant code:

- `services/agent-runtime/src/index.ts:21-87`

At startup it builds:

- `DatabaseService`
- `NATSBus`
- `ApprovalService`
- `ToolCatalogStore`
- `ToolRegistry`
- `ModelRouter`
- `AgentConfigStore`
- `ModelRoutingService`
- `AgentOrchestrator`

It then subscribes to:

- `agent.message`
- `tool.approved.runtime`

For a normal VPN request, the relevant path is `agent.message`.

When `agent.message` arrives, the runtime:

1. Rehydrates the raw payload into a typed `InboundEnvelope`.
2. Calls `orchestrator.run({ sessionId, envelope })`.

Relevant code:

- `services/agent-runtime/src/index.ts:43-61`

## 7. Orchestrator loads tenant policy and declarative agent definitions

The main runtime logic is in `services/agent-runtime/src/agents/orchestrator.ts`.

Relevant code:

- `services/agent-runtime/src/agents/orchestrator.ts:50-132`
- `services/agent-runtime/src/agents/orchestrator.ts:160-176`
- `services/agent-runtime/src/agents/orchestrator.ts:178-219`

Before any LLM turn, the orchestrator:

1. Hydrates the tenant tool catalog.
2. Loads agent configs from the config store.
3. Applies bound skills to those configs.
4. Resolves model routing rules.
5. Builds declarative definitions for:
   - `triage`
   - `resolver`
   - `escalation`

This means the runtime behavior is not hard-coded to one giant resolver anymore. It is driven by:

- stored agent config
- skill bindings
- model routing rules
- tool catalog policy

## 8. How skills are applied

Skill data shape is defined in:

- `packages/types/src/index.ts:385-399`

Portal skill management is in:

- `apps/web-portal/src/pages/SkillsPage.tsx:65-127`
- `services/gateway/src/routes/skills.ts:33-84`

Current runtime skill behavior is important:

Skills do not currently auto-trigger from inbound messages based on `triggerType`.

Instead, skills affect execution when they are explicitly bound to an agent config in the portal:

- `apps/web-portal/src/pages/AgentsPage.tsx:321-355`

When a bound skill is present, `#applySkillBindings()` does two things:

1. Appends the skill prompt content into the agent `systemPrompt`.
2. Merges the skill `allowedTools` into the agent `allowedTools`.

Relevant code:

- `services/agent-runtime/src/agents/orchestrator.ts:178-219`

So a VPN-related skill can influence a VPN request only if:

1. it is bound to the `triage` or `resolver` agent
2. it changes the prompt enough to steer the model
3. it contributes tools like `infra_status`

Example:

A bound skill called `VPN Support` could add instructions like:

- always check infra health before answering
- if the issue mentions connectivity, prefer `infra_status` before generic KB lookup

That would not directly execute the tool by itself, but it would reshape the prompt and tool list the model sees.

## 9. Triage agent execution

The triage contract lives in:

- `services/agent-runtime/src/agents/definitions.ts:13-42`
- `services/agent-runtime/src/agents/definitions.ts:97-160`
- `services/agent-runtime/src/agents/definitions.ts:219-240`

The orchestrator runs triage first unless triage is disabled:

- `services/agent-runtime/src/agents/orchestrator.ts:58-71`

Triage runs with:

- task = `triage`
- response mode = `structured_json`
- emitEvents = `false` for triage

The fallback triage heuristics classify VPN text as:

- `category: "password/access"`
- `priority: 2`
- `routing: "resolve"`
- `confidence: 0.85`
- `requiredTools: ["kb_search"]`

Relevant code:

- `services/agent-runtime/src/agents/definitions.ts:109-117`

The current Azure provider stub returns an even richer triage response for VPN/network text:

- `category: "password/access"`
- `priority: 2`
- `routing: "resolve"`
- `confidence: 0.88`
- `requiredTools: ["kb_search", "infra_status"]`

Relevant code:

- `services/agent-runtime/src/providers/azure-openai.ts:189-197`

Important nuance:

The `requiredTools` field is informative routing context. It does not itself execute tools. Tool execution still depends on what the resolver LLM/provider decides to call inside the ReAct loop.

## 10. Resolver handoff

If triage does not force escalation, the orchestrator runs the resolver:

- `services/agent-runtime/src/agents/orchestrator.ts:88-131`

The resolver is a declarative agent definition built from:

- stored agent config
- bound skills
- model routing rules

By default, the resolver agent has these relevant tools in its allowlist:

- `kb_search`
- `ticket_search`
- `ticket_update`
- `password_reset`
- `infra_status`
- `group_membership`

Relevant code:

- `services/gateway/src/services/agent-config-store.ts:274-306`

So for a VPN-status question, `infra_status` is already available to the resolver by default. It does not need a skill to exist in the allowlist. A skill is only needed if you want to strengthen or customize behavior.

## 11. ReAct loop mechanics

The ReAct loop lives in:

- `services/agent-runtime/src/loop/react-loop.ts:83-149`
- `services/agent-runtime/src/loop/react-loop.ts:151-264`
- `services/agent-runtime/src/loop/react-loop.ts:266-360`

The loop builds initial history like this:

1. Optional `system` message from the agent config.
2. A `user` message containing the original request.
3. If context exists, it is appended as structured JSON inside the user content.

Then each iteration does this:

1. Calls `modelRouter.complete(...)`.
2. Passes the current message history.
3. Passes the current tool list from `this.tools.listTools(...)`.
4. Gets back:
   - `message`
   - `toolCalls`

Relevant code:

- `services/agent-runtime/src/loop/react-loop.ts:196-205`

If there are no tool calls:

- the loop completes
- `agent.done` is published

If there are tool calls:

1. `agent.tool_call` is published.
2. The tool registry executes the tool with governance.
3. The tool result is appended into history as a `tool` role message.
4. `agent.tool_result` is published.
5. The loop continues to the next LLM turn.

Relevant code:

- `services/agent-runtime/src/loop/react-loop.ts:239-257`
- `services/agent-runtime/src/loop/react-loop.ts:303-357`

This is the key reason tools matter: they become observations inside the next LLM turn, not just side effects.

## 12. Model router and provider selection

Model selection happens in:

- `services/agent-runtime/src/services/model-routing.ts:4-16`
- `services/agent-runtime/src/providers/model-router.ts:61-91`

The resolver call path is:

1. The orchestrator asks `ModelRoutingService` for the best rule for `(tenantId, agentType)`.
2. That rule is merged into the agent definition.
3. The ReAct loop passes `modelProvider`, `modelName`, and `fallbackChain` into `ModelRouter.complete(...)`.
4. `ModelRouter` selects the provider order and tries them.

Current provider selection logic:

- default provider order is usually `azure -> ollama -> vllm -> bedrock`
- if the circuit breaker trips, it falls back to Bedrock

Relevant code:

- `services/agent-runtime/src/providers/model-router.ts:61-105`

## 13. How tools are exposed to the LLM

The tool list the LLM sees comes from:

- `this.tools.listTools(opts.agentConfig?.allowedTools, opts.envelope.tenantId)`

Relevant code:

- `services/agent-runtime/src/loop/react-loop.ts:204`
- `services/agent-runtime/src/tools/registry.ts:797-806`

That means a tool is only visible to the model if all of the following are true:

1. It exists in the runtime registry.
2. It is in the agent allowlist.
3. It is not disabled by the tenant Tool Catalog.

The Tool Catalog admin API is in:

- `services/gateway/src/routes/tools.ts:39-86`

The Tool Catalog can change:

- enabled/disabled state
- description shown to the model
- policy overrides

But it cannot create executable behavior by itself. Real execution still requires a runtime implementation in `ToolRegistry`.

## 14. How `infra_status` works

`infra_status` is defined in:

- `services/agent-runtime/src/tools/registry.ts:433-462`

Its current policy is:

- category: `infra`
- requires approval: `false`
- destructive: `false`
- tenant scoped: `true`
- input sensitivity: `internal`
- allowed channels: `web`, `slack`, `teams`, `email`
- risk: `low`

Before execution, every tool call flows through the same governance checks:

1. Agent allowlist check.
2. Tool existence check.
3. Tool Catalog disabled/enabled check.
4. Permission check.
5. Tenant context check.
6. Channel allowlist check.
7. Sensitivity check.
8. Rate limit check.
9. Approval gate if required.

Relevant code:

- `services/agent-runtime/src/tools/registry.ts:704-794`

If execution is allowed, the current `infra_status` implementation is still a stub:

```json
{
  "system": "vpn",
  "status": "operational",
  "since": "<current timestamp>",
  "incidents": []
}
```

That stub is returned here:

- `services/agent-runtime/src/tools/registry.ts:458-462`

So `infra_status` is a real governed tool in the execution graph, but it is not yet wired to a real VPN status source.

## 15. What actually happens today for a VPN status request

This is the most important section.

If the user sends:

`What is the VPN status?`

the code today most likely behaves like this:

1. Portal sends the message to the gateway.
2. Gateway authenticates the user.
3. Gateway creates or resumes a Redis session and marks it priority `2`.
4. Gateway publishes `agent.message`.
5. Runtime loads tool catalog, agent configs, model route, and any bound skills.
6. Triage classifies the request as a resolve-first access/network issue.
7. Resolver starts with tools including `kb_search` and `infra_status`.
8. The current Azure provider stub sees VPN/network/access language and returns a tool call for `kb_search`, not `infra_status`.
9. `kb_search` runs.
10. The KB result is appended into conversation history.
11. The provider sees a `kb_search` tool result and turns that into a natural-language final answer.
12. Runtime publishes `agent.done`.
13. Gateway persists the assistant message and forwards the realtime events to the portal.

The decisive code for that current resolver behavior is:

- `services/agent-runtime/src/providers/azure-openai.ts:104-114`
- `services/agent-runtime/src/providers/azure-openai.ts:127-135`

So even though:

- triage can name `infra_status` as a relevant tool
- resolver allowlists `infra_status`
- Tool Catalog can keep `infra_status` enabled

the current resolver stub still usually picks `kb_search` first for VPN text.

## 16. How `infra_status` could actually get triggered

There are several ways `infra_status` can be triggered in this architecture.

### Path A: The provider chooses it directly

If the LLM/provider returns a tool call:

`infra_status({ system: "vpn" })`

then the ReAct loop will execute it immediately, subject to policy.

That is the cleanest intended path.

### Path B: A bound skill nudges the resolver toward it

If a skill is bound to `resolver` and the skill appends instructions like:

- for VPN/network status questions, call `infra_status` before `kb_search`

then the model may be more likely to choose `infra_status`.

The skill does not directly execute the tool. It changes the prompt and allowed tool set seen by the model.

### Path C: Provider stub logic is changed

The current stub could be changed so that VPN status questions produce:

- `infra_status(system: "vpn")`

instead of:

- `kb_search(query: "...")`

That would make the current local/dev provider path behave more like the intended design.

### Path D: A future automatic skill-trigger engine

The `Skill` type already has:

- `triggerType`
- `triggerConfig`

But the current runtime does not yet have a general engine that auto-selects skills from inbound chat content. If that is implemented later, a VPN keyword or intent could automatically attach a `VPN Support` skill to the turn.

## 17. How approval would affect the flow

`infra_status` itself does not require approval.

But some tools do, such as:

- `password_reset`
- `ticket_close`
- `escalate_human`
- `pagerduty_create_incident`
- `runbook_execute`

If the resolver or escalation agent chooses one of those:

1. The tool registry creates an approval request instead of executing immediately.
2. The ReAct loop marks the session as `awaiting_human`.
3. `approval.required` and related events are published.
4. After approval, the runtime can resume the original loop and continue execution.

Relevant code:

- `services/agent-runtime/src/tools/registry.ts:755-779`
- `services/agent-runtime/src/loop/react-loop.ts:332-350`
- `services/agent-runtime/src/index.ts:63-85`

That approval-resume path is now implemented, but it is not needed for `infra_status`.

## 18. Realtime events the user sees in the portal

During the VPN request flow, the portal may see:

1. `agent.thinking`
2. `agent.tool_call`
3. `agent.tool_result`
4. `agent.stream`
5. `agent.done`

The gateway subscribes to those runtime subjects and broadcasts them to the session’s websocket clients.

Relevant code:

- `services/gateway/src/routes/index.ts:122-170`

The gateway also persists the final assistant message into session history on `agent.done`.

Relevant code:

- `services/gateway/src/routes/index.ts:107-120`
- `services/gateway/src/routes/index.ts:126-132`

## 19. Skills vs tools in this specific VPN scenario

For a VPN-status request, the practical difference is:

### Skill

A skill is a reusable behavior layer.

It can:

- add VPN-specific instructions
- change agent reasoning style
- widen the agent’s tool allowlist by merging extra `allowedTools`

It cannot directly execute anything on its own.

### Tool

A tool is an executable, governed action.

For this case:

- `infra_status` is the tool that can actually check VPN status
- `kb_search` is the tool that can actually retrieve documentation

The model chooses between those tools based on:

- system prompt
- bound skill text
- available tools
- provider behavior
- Tool Catalog policy

## 20. Current gap between desired and current behavior

If the product goal is:

`When a user asks for VPN status, the assistant should check live VPN health`

then the main remaining gap is not in gateway routing or tool governance. Those are already in place.

The main gap is provider/tool-selection behavior:

1. `infra_status` exists and is allowed.
2. But the current resolver stub usually picks `kb_search` first.
3. `infra_status` is still stubbed, not backed by a real monitoring source.

So to make the VPN flow truly status-aware, the next practical steps are:

1. Wire `infra_status` to a real status API or monitoring system.
2. Change resolver behavior so VPN status requests prefer `infra_status`.
3. Optionally bind a `VPN Support` skill to reinforce that preference.

## 21. One concrete example trace

If the user asks:

`What is the VPN status? I cannot connect from home.`

the likely runtime sequence today is:

1. Gateway marks it priority `2`.
2. Triage returns `password/access`, `resolve`, confidence around `0.88`.
3. Resolver receives tools including `kb_search` and `infra_status`.
4. Provider stub chooses:
   - `kb_search(query: "What is the VPN status? I cannot connect from home.\n\nStructured context: ...")`
5. Tool registry validates the call and runs `kb_search`.
6. `kb_search` returns KB guidance or stubbed VPN article content.
7. Resolver/provider sees the KB tool result and writes the final answer.
8. User sees a KB-style answer, not a live VPN health answer.

If the provider were changed to call:

`infra_status(system: "vpn")`

then the rest of the architecture would already support that path.

## 22. Summary

The current code path for a webchat VPN-status request is:

portal -> gateway -> identity -> session -> NATS -> orchestrator -> triage -> resolver ReAct loop -> tool selection -> final answer -> gateway realtime relay

The most important trigger rules are:

- Skills are triggered today by agent binding, not by automatic inbound matching.
- Tools are triggered when the provider returns a tool call from the tool list exposed by the ReAct loop.
- Tool Catalog governs whether the tool is visible and executable, but does not implement the tool logic itself.

For VPN status specifically:

- `infra_status` is available and governed.
- `kb_search` is usually chosen first by the current resolver stub.
- So the architecture supports live VPN checks, but the current default behavior is still KB-first unless you change provider logic, skill guidance, or the `infra_status` implementation.
