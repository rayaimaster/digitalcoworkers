# VPN Status Chat Request: Agent and Tool Path

This note explains the most likely execution path for a web chat request like:

> "Hi, I need you to check VPN status"

and a final response like:

> "The VPN is currently operational. It has been running normally since April 6, 2026, and there are no active incidents reported."

## Short Answer

Most likely:

1. The `triage` agent ran first.
2. The request was routed to the `resolver` agent.
3. The `resolver` agent used the `infra_status` tool.
4. The tool returned a JSON payload with `status: "operational"`, a current timestamp, and an empty incidents list.
5. The model turned that tool result into the final natural-language answer shown in chat.

## Why This Is the Likely Path

The runtime orchestrator always starts with `triage`, then routes normal support requests to `resolver` unless escalation is required.

Relevant code:

- `services/agent-runtime/src/agents/orchestrator.ts`
- `services/agent-runtime/src/agents/definitions.ts`

`triage` is a classification stage, not the stage that usually gives the user the final visible answer. In the declarative runtime definition, `triage` runs in `structured_json` mode, while `resolver` runs in normal text mode.

That means the visible response the user reads is most likely from `resolver`, not from `triage`.

## Step-by-Step Runtime Flow

### 1. Web chat request enters the gateway

The web app sends the user message through the gateway. The gateway manages the session and forwards the request into the runtime event flow.

Relevant code:

- `services/gateway/src/routes/index.ts`
- `services/gateway/src/services/message-router.ts`

### 2. The orchestrator runs `triage` first

The orchestrator starts by loading the tenant tool catalog and the declarative agent definitions, then runs `triage`.

Relevant code:

- `services/agent-runtime/src/agents/orchestrator.ts`

Important logic:

- `triage` runs first
- if the issue is resolvable, the runtime proceeds to `resolver`
- if the issue is high risk or low confidence, the runtime can escalate instead

### 3. A VPN request matches the access/network path

In the current provider stub logic, text containing words like `vpn`, `network`, `password`, or `access` is classified as a password/access issue and routed to resolution.

Relevant code:

- `services/agent-runtime/src/providers/azure-openai.ts`

That triage logic sets:

- category: `password/access`
- priority: `2`
- routing: `resolve`

So the issue continues into the `resolver` agent rather than the `escalation` agent.

### 4. The `resolver` agent is allowed to use `infra_status`

The default resolver configuration includes `infra_status` in its allowed tool list.

Relevant code:

- `services/gateway/src/services/agent-config-store.ts`

Default resolver tools include items such as:

- `kb_search`
- `ticket_search`
- `ticket_update`
- `password_reset`
- `infra_status`
- `group_membership`

That means `infra_status` is eligible for use during the resolver loop.

### 5. The ReAct loop exposes available tools to the model

When the resolver runs, the ReAct loop calls the model router and sends the current tool list to the model.

Relevant code:

- `services/agent-runtime/src/loop/react-loop.ts`
- `services/agent-runtime/src/tools/registry.ts`

The model receives only tools that:

- are registered in the runtime
- are not disabled by tenant catalog policy
- are included in the agent allowlist

So if `infra_status` is enabled and allowed, the model can choose it.

### 6. The tool call is executed

If the model decides to call `infra_status`, the ReAct loop:

1. publishes `agent.tool_call`
2. executes the tool through the tool registry
3. appends the tool result back into the conversation history
4. asks the model for the final response

Relevant code:

- `services/agent-runtime/src/loop/react-loop.ts`

## What `infra_status` Actually Returns

The current `infra_status` implementation is a stub.

Relevant code:

- `services/agent-runtime/src/tools/registry.ts`

Current behavior:

```ts
return JSON.stringify({
  system,
  status: "operational",
  since: new Date().toISOString(),
  incidents: []
});
```

This explains the response almost exactly:

- "The VPN is currently operational"
  because `status` is `"operational"`
- "since April 6, 2026"
  because `since` is generated from the current timestamp
- "there are no active incidents reported"
  because `incidents` is an empty array

## How the Final Chat Message Is Produced

The tool itself does not directly send the final user-facing sentence.

Instead:

1. `infra_status` returns structured JSON
2. the tool result is added into the resolver conversation history
3. the model sees that result
4. the model writes the final plain-English answer

Relevant code:

- `services/agent-runtime/src/loop/react-loop.ts`

So the final sentence is best understood as:

- tool output from `infra_status`
- plus model paraphrasing by the `resolver` agent

## Important Caveat

This does **not** currently mean the app performed a real VPN health check.

As implemented today, `infra_status` is still mocked and always reports:

- `status: "operational"`
- `since: <current time>`
- `incidents: []`

So the result is runtime-generated from stub code, not from a live VPN monitoring system.

## What Was Probably Triggered

### Agent

Most likely:

- `triage` triggered first
- `resolver` produced the actual answer

### Tool

Most likely:

- `infra_status`

## Why This Is "Most Likely" Instead of Guaranteed

This explanation is based on the code path and the wording of the answer.

The exact response strongly matches the hard-coded `infra_status` payload, but unless a specific session trace or runtime log is inspected for that exact chat message, this remains a high-confidence inference rather than a guaranteed replay.

## How To Verify Next Time

### In the chat UI

The web chat page shows tool call events. If `infra_status` was used, the UI should briefly show:

```text
Calling: infra_status
```

Relevant code:

- `apps/web-portal/src/pages/ChatPage.tsx`

### In runtime logs

The tool logs this marker when it runs:

```text
[infra_status]
```

Relevant code:

- `services/agent-runtime/src/tools/registry.ts`

## Summary

For the VPN-status example, the most likely flow was:

```text
Web Chat -> Gateway -> Triage Agent -> Resolver Agent -> infra_status tool -> Resolver final answer -> Gateway -> Web Chat
```

And the reason the answer sounded so specific is that the `infra_status` tool currently returns a canned operational status with the current timestamp, which the resolver then rewrites into a friendly sentence.
