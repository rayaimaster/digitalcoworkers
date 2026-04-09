# VPN "Not Working" Chat History Explanation

This document explains the screenshot where the user sends:

> `VPN not working`

and the chat shows:

- a tool call bubble for `infra_status`
- a natural-language response saying the VPN appears operational
- additional tool call bubbles for:
  - `kb_search`
  - `infra_status`
  - `ticket_search`
  - `group_membership`

The goal of this note is to explain:

1. which agent likely handled the request
2. which tools were likely used
3. why the assistant answered the way it did
4. why the UI appears to show tool calls after the answer

## Short Answer

Most likely, the request followed this runtime path:

```text
Web Chat -> Gateway -> Triage Agent -> Resolver Agent -> Multiple Tool Calls -> Final Resolver Answer -> Gateway -> Web Chat
```

The user likely got that answer because:

- the request was classified as a VPN/access issue
- the resolver agent was allowed to use infrastructure, KB, ticket, and directory tools
- the first infrastructure result suggested the VPN service itself was healthy
- the model then shifted from "system outage" reasoning to "user-specific issue" reasoning
- it responded with follow-up diagnostic questions about credentials, failure stage, and recent password changes

The important caveat is that several of these tools are still stubbed in the current codebase, so the answer is operationally plausible but not necessarily based on live enterprise systems.

## What The Screenshot Is Showing

The screenshot contains these visible elements:

1. User message: `VPN not working`
2. Tool bubble: `Calling: infra_status`
3. Assistant message that says:
   - VPN looks operational
   - service is up
   - the problem may be related to the user's connection or credentials
   - the user should provide more details
4. Additional tool bubbles below the assistant response:
   - `Calling: kb_search`
   - `Calling: infra_status`
   - `Calling: ticket_search`
   - `Calling: group_membership`

At first glance, that looks backward, because it seems like the assistant answered first and only then started calling more tools.

That is most likely a UI rendering artifact rather than the real runtime order.

## Actual System Logic

### 1. The message enters the gateway

The web chat sends the user message into the gateway. The gateway is responsible for:

- attaching the message to a session
- publishing the message into the runtime event path
- relaying runtime events back to the web client

Relevant files:

- `services/gateway/src/routes/index.ts`
- `services/gateway/src/services/message-router.ts`

The gateway also relays runtime events like:

- `agent.thinking`
- `agent.stream`
- `agent.tool_call`
- `agent.tool_result`
- `agent.done`

to the browser UI.

### Gateway-side event relay snippet

The gateway forwards runtime events back to the web client, which is why tool bubbles and final assistant text can both appear for the same request:

```ts
await Promise.all([
  nats.subscribe<Record<string, unknown>>('agent.thinking', async (payload) => relayEvent('agent.thinking', payload)),
  nats.subscribe<Record<string, unknown>>('agent.stream', async (payload) => relayEvent('agent.stream', payload)),
  nats.subscribe<Record<string, unknown>>('agent.tool_call', async (payload) => relayEvent('agent.tool_call', payload)),
  nats.subscribe<Record<string, unknown>>('agent.tool_result', async (payload) => relayEvent('agent.tool_result', payload)),
  nats.subscribe<Record<string, unknown>>('agent.done', async (payload) => relayEvent('agent.done', payload)),
]);
```

That relay behavior is what makes the chat UI show both:

- tool activity
- the final assistant response

## 2. The runtime always starts with triage

The orchestrator starts by running the declarative `triage` agent first.

Relevant file:

- `services/agent-runtime/src/agents/orchestrator.ts`

Important behavior:

- `triage` runs first
- if the issue is resolvable, the runtime continues to `resolver`
- if the issue is critical, low-confidence, or matches an escalation rule, the runtime routes to `escalation`

In the declarative agent definition, `triage` is special:

- `triage` runs in `structured_json` mode
- `resolver` runs in `text` mode
- `triage` typically does classification, not the final user-facing answer

Relevant file:

- `services/agent-runtime/src/agents/definitions.ts`

So for a request like `VPN not working`, the user-facing answer most likely came from `resolver`, not `triage`.

### Orchestrator routing snippet

This is the key routing logic:

```ts
const triageOutcome = definitions.triage.config.enabled
  ? await this.#runAgent(definitions.triage, sessionId, envelope, {
      tenantId,
      userId,
      channelId: envelope.channelId,
      stage: "triage",
      transcript: text,
    })
  : { ... };

const triageDecision = triageOutcome.triageDecision ?? parseTriageDecision(triageOutcome.message, text);

if (initialEscalationRule || !definitions.resolver.config.enabled) {
  await this.#runEscalation(...);
  return;
}

const resolverOutcome = await this.#runAgent(definitions.resolver, sessionId, envelope, {
  tenantId,
  userId,
  channelId: envelope.channelId,
  stage: "resolver",
  triage: triageDecision,
  transcript: text,
});
```

At the code level, this means:

- `triage` always runs first
- the triage result is converted into a routing decision
- normal VPN/access issues go to `resolver`
- only escalated or blocked cases go to `escalation`

### Declarative response-mode snippet

This is why `triage` usually does classification while `resolver` produces the visible answer:

```ts
return {
  agentType,
  task: resolveTask(agentType),
  emitEvents: agentType !== "triage",
  responseMode: agentType === "triage" ? "structured_json" : "text",
  config: {
    ...config,
    responseMode: config.responseMode ?? (agentType === "triage" ? "structured_json" : "text"),
  },
};
```

## 3. Why the request was probably routed to resolver

The current triage logic treats VPN/network/access issues as standard resolution candidates.

Relevant file:

- `services/agent-runtime/src/providers/azure-openai.ts`

The stub triage logic matches terms like:

- `vpn`
- `password`
- `network`
- `access`

and classifies them roughly like this:

- category: `password/access`
- priority: `2`
- routing: `resolve`

That means the system likely decided:

- this is not obviously a major outage
- this can likely be worked by the resolver agent first

### VPN/access triage snippet

The current VPN/access match is explicit:

```ts
if (/vpn|password|reset|locked\s*out|can't\s*access|cannot\s*access|network/i.test(text)) {
  return {
    category: "password/access",
    priority: 2,
    routing: "resolve",
    confidence: 0.88,
    requiredTools: ["kb_search", "infra_status"],
    summary: "Access or network issue suitable for KB-assisted resolution.",
  };
}
```

So a message like `VPN not working` naturally gets routed to the resolver path and suggests `kb_search` plus `infra_status` as likely tools.

## 4. The resolver is allowed to use all the tools shown in the screenshot

The default resolver configuration includes these tools:

- `kb_search`
- `ticket_search`
- `ticket_update`
- `password_reset`
- `infra_status`
- `group_membership`

Relevant file:

- `services/gateway/src/services/agent-config-store.ts`

That means every tool shown in the screenshot is consistent with the resolver agent's allowed tool list.

### Resolver allowlist snippet

The resolver config is what makes all of the screenshot tool calls possible:

```ts
resolver: {
  agentType: 'resolver',
  displayName: 'Resolver Agent',
  systemPrompt: 'Resolve the issue directly when safe, use knowledge and ITSM tooling, and explain the final answer clearly.',
  allowedTools: ['kb_search', 'ticket_search', 'ticket_update', 'password_reset', 'infra_status', 'group_membership'],
}
```

Because of that list, the model is allowed to use:

- infrastructure status checks
- KB retrieval
- ticket lookups
- directory/group lookups

## 5. How the model gets to choose tools

Once the resolver starts, it runs inside the ReAct loop.

Relevant file:

- `services/agent-runtime/src/loop/react-loop.ts`

The loop does this:

1. builds the current tool list
2. sends message history and tool definitions to the model
3. receives either:
   - a plain answer
   - one or more tool calls
4. executes tool calls
5. appends tool results back into the history
6. calls the model again
7. repeats until the agent produces a final answer or escalates

That means a single user request can legitimately trigger several tools before the final answer is complete.

## Exact LLM Provider Call Points In This Transaction

This section explains every place where the runtime can call an LLM provider during this single chat transaction.

### Important rule

At the code level, LLM calls happen only when the runtime executes:

```ts
const response = await this.modelRouter.complete({
  task: opts.agentTask,
  messages: opts.history,
  sessionId: opts.sessionId,
  modelProvider: opts.agentConfig?.modelProvider,
  modelName: opts.agentConfig?.modelName,
  fallbackChain: opts.agentConfig?.fallbackChain,
  responseMode: opts.responseMode,
  tools: this.tools.listTools(opts.agentConfig?.allowedTools, opts.envelope.tenantId),
});
```

That means every actual model/provider invocation corresponds to one `modelRouter.complete(...)` call.

### There is no separate provider streaming call

The UI looks like the assistant is streaming tokens live, but in the current loop that token stream is synthesized after a full completion is already returned:

```ts
const message = response.message ?? "";
opts.history.push({ role: "assistant", content: message });

if (opts.emitEvents) {
  for (const token of message.split(" ")) {
    await this.nats.publish("agent.stream", { sessionId: opts.sessionId, token: token + " " });
  }
}
```

So:

- one provider completion happens
- then the runtime splits the returned text into words
- then those words are emitted as `agent.stream`

The apparent streaming in the UI does **not** mean extra LLM requests are occurring.

### Call 1: Triage model call

The first LLM call in the transaction is the `triage` agent:

```ts
const triageOutcome = definitions.triage.config.enabled
  ? await this.#runAgent(definitions.triage, sessionId, envelope, {
      tenantId,
      userId,
      channelId: envelope.channelId,
      stage: "triage",
      transcript: text,
    })
  : { ... };
```

And inside the declarative definition:

```ts
responseMode: agentType === "triage" ? "structured_json" : "text",
```

So the first provider call is:

- task: `triage`
- response mode: `structured_json`
- purpose: classify the request and decide whether to resolve or escalate

For `VPN not working`, this is the call that likely produced:

- category: `password/access`
- routing: `resolve`
- required tools: `kb_search`, `infra_status`

### Call 2: Resolver initial model call

After triage routes to `resolver`, the runtime makes the first resolver LLM call:

```ts
const resolverOutcome = await this.#runAgent(definitions.resolver, sessionId, envelope, {
  tenantId,
  userId,
  channelId: envelope.channelId,
  stage: "resolver",
  triage: triageDecision,
  transcript: text,
});
```

This second provider call is where the model first sees:

- the user message
- the triage context
- the resolver prompt
- the resolver tool list

This is the first point where the model can choose tools such as:

- `infra_status`
- `kb_search`
- `ticket_search`
- `group_membership`

### Call 3 and later: Resolver follow-up model calls after tool results

Every time tools are executed, their results are appended into the conversation history:

```ts
const resultStr = JSON.stringify(result);
opts.history.push({ role: "tool", content: `${opts.toolCall.name}: ${resultStr}` });
```

Then the loop runs again and makes another provider call:

```ts
while (opts.loopState.iterations < loopConfig.maxIterations) {
  opts.loopState.iterations++;
  const response = await this.modelRouter.complete({ ... });
  ...
}
```

That means each additional reasoning pass after tools is another LLM/provider request.

So at runtime the sequence is:

1. LLM call for triage
2. LLM call for initial resolver reasoning
3. execute tool(s)
4. LLM call again with tool results in history
5. execute more tool(s)
6. LLM call again
7. repeat until the model returns no more tool calls

### Exact transaction call count: what can and cannot be known from the screenshot

From the screenshot alone, we can infer the transaction included:

- exactly `1` triage LLM call
- at least `2` resolver LLM calls

Why at least 2 resolver calls?

- one resolver call is needed to decide on tool usage
- one later resolver call is needed to turn tool results into a final answer

Because the screenshot shows `5` tool call bubbles:

- `infra_status`
- `kb_search`
- `infra_status`
- `ticket_search`
- `group_membership`

the total number of resolver LLM calls depends on whether the active provider returned:

- multiple tool calls in a single completion
- or only one tool call per completion

So the likely bounds are:

- minimum resolver calls: `2`
  - if one completion returned all tool calls, and the next completion returned the final answer
- maximum resolver calls: `6`
  - if each tool call came from a separate completion, followed by a final completion with no tools

That means the total LLM/provider calls for the whole transaction are most likely between:

- minimum total calls: `3`
  - `1 triage + 2 resolver`
- maximum total calls: `7`
  - `1 triage + 6 resolver`

### Why the exact count cannot be proven from the screenshot alone

The screenshot shows tool-call UI events, but it does not show how those tool calls were grouped inside model completions.

A single model completion can return:

- zero tool calls
- one tool call
- or multiple tool calls

So without a runtime trace or model logs, the screenshot cannot prove the exact resolver call count.

## Which Provider Was Probably Called

### Provider selection path

The model router chooses a provider based on the agent config:

```ts
const providers = this.#selectProviders(req.modelProvider);
...
const result = await this.#completeWithProvider(provider, req);
```

And for `openai` or the default case:

```ts
case "azure-openai":
case "openai":
default:
  return ["azure", "ollama", "vllm", "lmstudio", "bedrock"];
```

So if the agent config still says `openai`, the runtime tries providers in this order:

1. Azure provider
2. Ollama
3. vLLM
4. LM Studio
5. Bedrock fallback

### Default agent provider settings

By default, the resolver is configured like this:

```ts
resolver: {
  modelProvider: 'openai',
  modelName: 'gpt-4o',
  fallbackChain: ['gpt-4o-mini'],
  ...
}
```

So unless the agent config or model routing was changed in the portal, the resolver transaction would normally try the Azure provider path first.

### Why this screenshot probably does not match the current Azure stub path

This is a very important code-level detail.

The current Azure stub logic for VPN-like resolver requests is:

```ts
if (text.includes("vpn") || text.includes("password") || text.includes("network") || text.includes("access")) {
  return {
    message: "Let me search our knowledge base for guidance on this.",
    toolCalls: [{
      id: `tc-${Date.now()}`, sessionId: sessionId ?? "", toolName: "kb_search",
      inputParams: { query: String(last) }, status: "success", calledAt: new Date(),
    }],
  };
}
```

That stub path only emits:

- `kb_search`

It does **not** emit:

- `infra_status`
- `ticket_search`
- `group_membership`

So the screenshot almost certainly came from one of these situations:

1. the active provider was not the current Azure stub path
2. the provider was a tool-calling local model such as:
   - LM Studio
   - Ollama
   - vLLM
3. or the environment was using a more real Azure/provider implementation than the stub fallback branch

### What the local providers do

The local providers all make a real chat-completions style request and can return model-generated `tool_calls`.

#### LM Studio

```ts
const res = await fetch(`${this.baseUrl}/v1/chat/completions`, {
  method: "POST",
  headers: { "Content-Type": "application/json", ... },
  body: JSON.stringify(body),
});
...
const toolCalls: ToolCall[] = (assistant?.tool_calls ?? []).map((toolCall, index) => ({
  toolName: toolCall.function.name,
  inputParams: parseToolArguments(toolCall.function.arguments),
}));
```

#### Ollama

```ts
const res = await fetch(`${this.baseUrl}/api/chat`, {
  method:  "POST",
  headers: { "Content-Type": "application/json" },
  body:    JSON.stringify(body),
});
...
const toolCalls: ToolCall[] = (assistantMsg.tool_calls ?? []).map((tc, i) => ({
  toolName: tc.function.name,
  inputParams: tc.function.arguments,
}));
```

#### vLLM

```ts
const res = await fetch(`${this.baseUrl}/v1/chat/completions`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});
...
const toolCalls: ToolCall[] = (assistant?.tool_calls ?? []).map((tc, i) => ({
  toolName: tc.function.name,
  inputParams: JSON.parse(tc.function.arguments),
}));
```

Those providers can naturally produce more complex multi-tool behavior than the current Azure stub branch.

### ReAct loop model-call snippet

This is where the model gets the active tool list:

```ts
const response = await this.modelRouter.complete({
  task: opts.agentTask,
  messages: opts.history,
  sessionId: opts.sessionId,
  modelProvider: opts.agentConfig?.modelProvider,
  modelName: opts.agentConfig?.modelName,
  fallbackChain: opts.agentConfig?.fallbackChain,
  responseMode: opts.responseMode,
  tools: this.tools.listTools(opts.agentConfig?.allowedTools, opts.envelope.tenantId),
});

const message = response.message ?? "";
const toolCalls = response.toolCalls ?? [];
opts.history.push({ role: "assistant", content: message });
```

This is the important detail:

- the LLM sees the conversation history
- it also sees the currently allowed tools
- it can return both a draft answer and a list of tool calls

### Tool execution snippet

This is the part that executes the tool and feeds the result back into the loop:

```ts
for (const toolCall of toolCalls) {
  const toolOutcome = await this.#executeToolCall({
    sessionId: opts.sessionId,
    envelope: opts.envelope,
    agentTask: opts.agentTask,
    agentConfig: opts.agentConfig,
    context: opts.context,
    responseMode: opts.responseMode,
    emitEvents: opts.emitEvents,
    history: opts.history,
    loopState: opts.loopState,
    loopConfig,
    activeAgentType,
    toolCall,
  });
}
```

And inside `#executeToolCall`:

```ts
await this.nats.publish("agent.tool_call", { sessionId: opts.sessionId, tool: opts.toolCall.name, input: opts.toolCall.args });

const result = await this.tools.execute({
  name: opts.toolCall.name,
  args: opts.toolCall.args,
  sessionId: opts.sessionId,
  allowedTools: opts.agentConfig?.allowedTools,
  tenantId: typeof opts.envelope.tenantId === "string" ? opts.envelope.tenantId : undefined,
  channelId: opts.envelope.channelId,
  agentType: opts.activeAgentType,
  identity: opts.envelope.identity,
});

const resultStr = JSON.stringify(result);
opts.history.push({ role: "tool", content: `${opts.toolCall.name}: ${resultStr}` });
await this.nats.publish("agent.tool_result", { sessionId: opts.sessionId, tool: opts.toolCall.name, result });
```

That code explains why a single request can produce:

- one or more `Calling: ...` tool bubbles
- then a final plain-English assistant message

## Why These Specific Tools Were Likely Used

### `infra_status`

Relevant file:

- `services/agent-runtime/src/tools/registry.ts`

Purpose:

- check whether a system like `vpn` is up

Current implementation:

```ts
return JSON.stringify({
  system,
  status: "operational",
  since: new Date().toISOString(),
  incidents: []
});
```

What that means:

- it currently returns a mock "healthy" response
- it is not yet calling a real VPN monitoring API

Why it explains the assistant's wording:

- "everything appears to be operational"
  comes from `status: "operational"`
- "Since the service is up"
  comes from the same health result
- "the issue might be related to your specific connection or credentials"
  is the model's reasonable interpretation of "service healthy, user still failing"

### `infra_status` code snippet

This is the exact behavior behind the "service is operational" part of the reply:

```ts
this.registerTool({
  name: "infra_status",
  description: "Check the health status of an infrastructure component",
  inputSchema: {
    type: "object",
    properties: {
      system: { type: "string" },
    },
    required: ["system"],
  },
  execute: async (args) => {
    const { system } = args as { system: string };
    this.log.info({ system }, "[infra_status]");
    return JSON.stringify({ system, status: "operational", since: new Date().toISOString(), incidents: [] });
  },
});
```

So if the model called `infra_status({ system: "vpn" })`, the runtime would literally hand back:

- `status: "operational"`
- `since: <current timestamp>`
- `incidents: []`

That is why the assistant could confidently say the infrastructure side looked healthy.

### `kb_search`

Relevant file:

- `services/agent-runtime/src/tools/registry.ts`

Purpose:

- find troubleshooting steps in the knowledge base

Current implementation:

- if DB-backed retrieval is available, it searches KB content
- otherwise it falls back to a static VPN guide style result

Why it was likely used:

- after checking whether the VPN service is down, the model likely wanted user-facing troubleshooting guidance
- this helps answer questions like:
  - is there a known VPN connection procedure?
  - are there common fixes for this symptom?

### `kb_search` code snippet

The KB path is implemented like this:

```ts
execute: async (args, context) => {
  const { query, category, topK } = args as { query: string; category?: string; topK?: number };
  this.log.info({ query, category, topK }, "[kb_search]");
  if (this.db && context.tenantId) {
    const results = await this.db.knowledge.search({
      tenantId: context.tenantId,
      query,
      topK,
      categoryFilter: category ? [category] : undefined,
    });
    return JSON.stringify(results.map((result) => ({
      id: result.article.id,
      title: result.article.title,
      url: result.article.sourceUrl,
      score: result.score,
      snippet: result.chunk ?? result.article.content.slice(0, 240),
    })));
  }

  return JSON.stringify([
    { id: "kb-001", title: "VPN Connection Guide", url: "https://kb.entclaw.io/vpn", score: 0.95, snippet: "Step 1: Disconnect existing VPN..." },
  ]);
}
```

This means the resolver may have been trying to enrich the response with a troubleshooting guide after seeing the VPN service itself was healthy.

### `ticket_search`

Relevant file:

- `services/agent-runtime/src/tools/registry.ts`

Purpose:

- check for existing incidents or previous related support activity

Current implementation:

```ts
return JSON.stringify({ tickets: [], total: 0 });
```

Why it was likely used:

- the model may have been checking whether there is already an open issue or known outage affecting VPN users
- because the stub returns no tickets, that would reinforce the "not an active widespread incident" interpretation

### `ticket_search` code snippet

```ts
execute: async (args) => {
  const { query, status, assignee } = args as Record<string, unknown>;
  this.log.info({ query, status, assignee }, "[ticket_search]");
  return JSON.stringify({ tickets: [], total: 0 });
}
```

At the code level, that means the resolver currently gets a "no ticket evidence" signal from this tool unless a real backend is wired in.

### `group_membership`

Relevant file:

- `services/agent-runtime/src/tools/registry.ts`

Purpose:

- check a user's directory group memberships

Current implementation:

```ts
return JSON.stringify({ groups: ["IT-Support", "Engineering"], total: 2 });
```

Why it was likely used:

- the model may have been exploring whether VPN access is tied to group-based entitlements
- if the service is healthy, group or account configuration becomes a reasonable next diagnostic angle

### `group_membership` code snippet

```ts
execute: async (args) => {
  const { userId, email } = args as { userId?: string; email?: string };
  this.log.info({ userId, email }, "[group_membership]");
  return JSON.stringify({ groups: ["IT-Support", "Engineering"], total: 2 });
}
```

So the current runtime can make the model think it has checked directory access context, even though this is still mocked data.

## Why The User Got That Specific Response

The assistant answer shown in the screenshot is not a direct string returned by a tool.

Instead, the most likely sequence is:

1. the model calls `infra_status`
2. `infra_status` returns a healthy VPN result
3. the model interprets that as "backend service appears healthy"
4. the model then reasons that the failure is more likely:
   - credentials
   - client connection state
   - user-side network path
   - account/group issue
5. the model asks clarifying questions to narrow down which of those is true

That is why the assistant says:

- the VPN appears operational
- the issue may be specific to the user's connection or credentials
- please provide:
  - the error message
  - the stage of failure
  - whether the password changed recently

This is actually a sensible troubleshooting pattern for the current tool results.

## Why The UI Looks Out Of Order

This is the most confusing part of the screenshot.

The chat UI keeps a temporary `thinking` bubble, streams content into it, and later replaces that same bubble with the final assistant message.

Relevant file:

- `apps/web-portal/src/pages/ChatPage.tsx`

Important UI behavior:

- `agent.thinking` creates a placeholder assistant bubble
- `agent.stream` appends text to that placeholder
- `agent.tool_call` adds separate tool bubbles
- `agent.done` replaces the placeholder with the final assistant text

Because of that rendering strategy, the visual order can look wrong:

- a final-looking assistant answer may already be visible
- later tool-call badges may appear below it
- even though those tool calls may still be part of the same reasoning cycle

So the screenshot likely does **not** mean:

> the system answered first and only then began reasoning

It more likely means:

> the same resolver run was still emitting tool events, but the chat UI presented them in a confusing order

### Chat UI event-handling snippet

This is the code that makes the ordering look odd:

```ts
else if (type === 'agent.thinking') {
  setMessages(m => [...m.filter(x => x.id !== 'thinking'), { id: 'thinking', role: 'assistant', content: 'Thinking…', pending: true }])
}
else if (type === 'agent.stream') {
  setMessages((current) => {
    const token = String(p.token ?? '')
    const hasThinking = current.some((item) => item.id === 'thinking')
    if (!hasThinking) {
      return [...current, { id: 'thinking', role: 'assistant', content: token, pending: true }]
    }
    return current.map((item) => item.id === 'thinking'
      ? { ...item, content: item.content + token }
      : item)
  })
}
else if (type === 'agent.tool_call') {
  setMessages(m => [...m, { id: `tool-${Date.now()}`, role: 'tool', content: `🔧 Calling: ${String(p.tool)}`, toolName: String(p.tool) }])
}
else if (type === 'agent.done') {
  const message = String(p.message ?? '')
  setMessages((current) => {
    const hasThinking = current.some((item) => item.id === 'thinking')
    if (!hasThinking) {
      return [...current, { id: `assistant-${Date.now()}`, role: 'assistant', content: message, createdAt: new Date().toISOString() }]
    }
    return current.map((item) => item.id === 'thinking'
      ? { ...item, content: message, pending: false, createdAt: new Date().toISOString() }
      : item)
  })
}
```

That explains the visual symptom:

- the assistant answer may already occupy the old `thinking` bubble
- new tool bubbles are appended afterward
- so the screen can look like "answer first, tools later" even when the resolver was still working through the same loop

## Most Likely Real Execution Order

The true execution order was probably closer to this:

```text
1. User sends "VPN not working"
2. Gateway publishes the session message
3. Triage classifies the issue as a resolvable VPN/access problem
4. Resolver starts
5. Resolver calls infra_status
6. Resolver may call kb_search
7. Resolver may call ticket_search
8. Resolver may call group_membership
9. Resolver synthesizes the findings
10. Gateway relays final answer to the chat UI
```

The screenshot order is almost certainly not the exact execution order.

## Important Caveat: Several Results Are Still Mocked

This is critical to understand.

In the current codebase:

- `infra_status` is mocked
- `ticket_search` is mocked
- `group_membership` is mocked
- `kb_search` may be DB-backed, but can also fall back to static sample data

So the answer the user got is:

- structurally reasonable
- logically consistent with the current resolver behavior
- but not yet the same thing as a production-grade live VPN diagnosis

In other words, the system is behaving like a designed helpdesk agent, but several tools still simulate enterprise data rather than querying real systems.

## Final Interpretation

The user got that response because the system likely concluded:

1. the VPN platform itself is not down
2. there is no obvious broad outage or existing incident signal
3. therefore the failure is more likely specific to the user
4. the best next step is targeted troubleshooting questions

So the answer is not random. It is the current resolver's best synthesis of:

- mocked infrastructure health
- KB/troubleshooting intent
- no obvious incident signal
- possible account or access angle

## Bottom Line

Most likely:

- `triage` classified the issue
- `resolver` handled the actual conversation
- the key tool behind the "VPN is operational" claim was `infra_status`
- the follow-up clarifying questions came from the model reasoning over that tool result
- the extra tool bubbles below the message are a UI ordering artifact, not proof that the system answered before it investigated

## Suggested Next Step

If this chat behavior should feel more trustworthy in the portal, the next improvements would be:

1. make tool timeline ordering strictly chronological in the UI
2. show which agent is currently active
3. distinguish mocked tool results from live enterprise integrations
4. replace the stub `infra_status` implementation with a real VPN status source
