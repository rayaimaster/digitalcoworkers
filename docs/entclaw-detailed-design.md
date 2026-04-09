# EntClaw — Detailed Design & Implementation Plan

## Enterprise AI Assistant Platform for IT Helpdesk

**Version:** 1.0
**Date:** April 1, 2026
**Status:** Draft
**Based on:** enterprise-ai-assistant-architecture.md

---

## Table of Contents

1. [System Overview](#1-system-overview)
2. [System Context Diagram](#2-system-context-diagram)
3. [Core Platform Design](#3-core-platform-design)
4. [Agent Runtime Design](#4-agent-runtime-design)
5. [Channel Adapter Design](#5-channel-adapter-design)
6. [Data & Knowledge Layer Design](#6-data--knowledge-layer-design)
7. [Security & Compliance Design](#7-security--compliance-design)
8. [Observability & Operations](#8-observability--operations)
9. [Deployment Architecture](#9-deployment-architecture)
10. [Database Design](#10-database-design)
11. [API Design](#11-api-design)
12. [Implementation Plan](#12-implementation-plan)
13. [Testing Strategy](#13-testing-strategy)
14. [Appendix: Key ADRs](#14-appendix-key-adrs)

---

## 1. System Overview

EntClaw is an enterprise-grade, multi-channel AI assistant platform purpose-built for IT helpdesk operations. It adapts the architectural patterns of the open-source OpenClaw project — gateway-centric control plane, extension-based modularity, MCP tool integration, multi-model failover, and ReAct agent loops — for a hybrid cloud enterprise environment.

### 1.1 Design Principles

- **Channel-agnostic core.** Business logic never depends on whether the user is on Teams, Slack, or Email.
- **Fail-open to humans.** Every AI interaction has a clear escalation path. The system never blocks a user.
- **Audit everything.** Every model call, tool invocation, and routing decision is logged immutably.
- **Extension-first.** New channels, model providers, tools, and skills are added without touching core code.
- **Tenant-isolated.** Data, configuration, and AI context never leak between organizational tenants.

### 1.2 Key Capabilities

```mermaid
mindmap
  root((EntClaw))
    Channels
      Microsoft Teams
      Slack
      Email (Outlook/Gmail)
      Web Portal
    AI Agents
      Triage Agent
      Resolver Agent
      Escalation Agent
      Proactive Monitor Agent
    Knowledge
      Vector Search (KB)
      Ticket History
      Runbook Library
      Document Ingestion
    Integrations
      ServiceNow / Jira SM
      Active Directory / Entra ID
      PagerDuty / OpsGenie
      Confluence / SharePoint
    Enterprise
      SSO (Azure AD / Okta)
      RBAC & Tenant Isolation
      Audit Trail & SIEM
      SLA Tracking
    Models
      Azure OpenAI
      AWS Bedrock
      On-prem (Ollama/vLLM/LMStudio)
      Fallback Chain
```

---

## 2. System Context Diagram

```mermaid
C4Context
    title EntClaw — System Context

    Person(endUser, "End User", "Employee seeking IT support")
    Person(itAgent, "IT Support Agent", "Human agent for escalations")
    Person(itAdmin, "IT Admin", "Configures platform, manages KB")

    System(entclaw, "EntClaw Platform", "Multi-channel AI assistant for IT helpdesk")

    System_Ext(teams, "Microsoft Teams", "Enterprise chat")
    System_Ext(slack, "Slack", "Team messaging")
    System_Ext(email, "Email (Outlook/Gmail)", "Email gateway")
    System_Ext(idp, "Identity Provider", "Azure AD / Okta SSO")
    System_Ext(itsm, "ITSM System", "ServiceNow / Jira SM")
    System_Ext(kb, "Knowledge Sources", "Confluence, SharePoint, wikis")
    System_Ext(llm, "LLM Providers", "Azure OpenAI, Bedrock, Ollama")
    System_Ext(pager, "PagerDuty / OpsGenie", "On-call alerting")
    System_Ext(ad, "Active Directory", "User & group management")
    System_Ext(siem, "SIEM / Log Platform", "Splunk, Sentinel, ELK")

    Rel(endUser, teams, "Asks for IT help")
    Rel(endUser, slack, "Asks for IT help")
    Rel(endUser, email, "Sends IT request")
    Rel(endUser, entclaw, "Uses web portal")

    Rel(entclaw, teams, "Sends responses, adaptive cards")
    Rel(entclaw, slack, "Sends responses, Block Kit")
    Rel(entclaw, email, "Sends reply emails")
    Rel(entclaw, idp, "Authenticates users")
    Rel(entclaw, itsm, "Creates/updates tickets")
    Rel(entclaw, kb, "Ingests knowledge articles")
    Rel(entclaw, llm, "Sends inference requests")
    Rel(entclaw, pager, "Triggers on-call alerts")
    Rel(entclaw, ad, "Queries/modifies users & groups")
    Rel(entclaw, siem, "Ships audit logs")

    Rel(itAgent, entclaw, "Takes over escalated sessions")
    Rel(itAdmin, entclaw, "Manages config, KB, skills")
```

---

## 3. Core Platform Design

### 3.1 Gateway Service

The Gateway is the central nervous system of EntClaw, inspired by OpenClaw's WebSocket control plane. It handles message routing, session lifecycle, and event distribution.

```mermaid
flowchart TB
    subgraph ChannelLayer["Channel Layer"]
        TA[Teams Adapter]
        SA[Slack Adapter]
        EA[Email Adapter]
        WA[Web Portal]
    end

    subgraph Gateway["Gateway Service"]
        MR[Message Router]
        SM[Session Manager]
        AI[Auth & Identity]
        EB[Event Bus<br/>NATS JetStream]
        CS[Config Service]
        RL[Rate Limiter]
        HB[Health & Heartbeat]
    end

    subgraph AgentLayer["Agent Runtime"]
        AO[Agent Orchestrator]
    end

    TA -->|InboundEnvelope| MR
    SA -->|InboundEnvelope| MR
    EA -->|InboundEnvelope| MR
    WA -->|InboundEnvelope| MR

    MR --> AI
    AI -->|"Enriched with identity"| SM
    SM -->|"Session context attached"| RL
    RL -->|"Rate-checked"| EB
    EB -->|"message.received"| AO
    CS -.->|"Config lookup"| MR
    CS -.->|"Tenant rules"| SM
    HB -.->|"Liveness"| MR
```

### 3.2 Message Router — Detailed Design

The Message Router normalizes inbound messages from all channels into a common envelope format, applies routing rules, and dispatches to the agent runtime via the event bus.

```mermaid
flowchart LR
    subgraph Ingress
        RAW[Raw Channel Message]
    end

    subgraph Normalization
        NE[Normalize Envelope]
        EA[Extract Attachments]
        TH[Resolve Thread]
    end

    subgraph Routing
        PR[Priority Assignment]
        TN[Tenant Resolution]
        LB[Load Balancer]
        DQ[Dead Letter Queue]
    end

    subgraph Dispatch
        EB[Event Bus Publish]
    end

    RAW --> NE --> EA --> TH
    TH --> PR --> TN --> LB
    LB -->|Success| EB
    LB -->|Failure| DQ
```

**Priority assignment rules:**

| Signal | Priority Boost | Example |
|---|---|---|
| P1 keyword detected | +3 | "production down", "security breach" |
| VIP sender (exec, on-call) | +2 | CEO, CTO, on-call SRE |
| Channel = email (slower medium) | -1 | Lower urgency expectation |
| Repeated message (re-ask) | +1 | User asking again = frustration |
| Business hours | +0 | Baseline |
| After hours | -1 | Unless P1 keyword present |

### 3.3 Session Manager — Detailed Design

The Session Manager maintains conversation state per thread, persists to Redis, and supports session transfer for human escalation.

```mermaid
stateDiagram-v2
    [*] --> Created: New conversation thread

    Created --> Active: First message processed
    Active --> Active: Follow-up messages
    Active --> AwaitingTool: Agent invoked tool
    AwaitingTool --> Active: Tool result received
    Active --> AwaitingHuman: Escalated to human
    AwaitingHuman --> HumanActive: Human agent takes over
    HumanActive --> HumanActive: Human responds
    HumanActive --> Resolved: Human marks resolved
    Active --> Resolved: AI resolves issue
    Resolved --> Feedback: Satisfaction survey sent
    Feedback --> Closed: Feedback received or timeout
    Resolved --> Closed: No feedback after 24h
    Closed --> [*]

    Active --> Expired: Inactivity timeout (30 min)
    AwaitingHuman --> Expired: No human pickup (SLA breach)
    Expired --> Closed: Cleanup
```

**Session data model (Redis):**

```
session:{tenantId}:{threadId}
├── state: "active" | "awaiting_tool" | "awaiting_human" | ...
├── userId: string
├── channel: "teams" | "slack" | "email" | "web"
├── priority: 1-4
├── agentType: "triage" | "resolver" | "escalation"
├── messages: Message[]           # Conversation history
├── toolCalls: ToolCall[]         # Tool invocation log
├── context: AgentContext         # Current agent working memory
├── sla: { responseBy, resolveBy }
├── createdAt: timestamp
├── updatedAt: timestamp
└── ttl: 1800                     # 30-minute inactivity expiry
```

### 3.4 Auth & Identity — Detailed Design

```mermaid
sequenceDiagram
    participant User
    participant Channel as Channel Adapter
    participant GW as Gateway
    participant IDP as Identity Provider<br/>(Azure AD / Okta)
    participant RBAC as RBAC Engine

    User->>Channel: Sends message
    Channel->>GW: InboundEnvelope (with channel-native user ID)

    GW->>IDP: Resolve identity<br/>(Teams: AAD OID, Slack: email, Email: from address)
    IDP-->>GW: User profile<br/>(name, department, groups, manager)

    GW->>RBAC: Check permissions<br/>(user, requested_action, tenant)
    RBAC-->>GW: Allow / Deny + role set

    alt Authorized
        GW->>GW: Enrich envelope with identity + roles
        GW->>GW: Continue to Session Manager
    else Denied
        GW->>Channel: "You don't have access. Contact your IT admin."
    end
```

**RBAC Role Hierarchy:**

```mermaid
graph TD
    PA[Platform Admin] --> TA[Tenant Admin]
    TA --> IA[IT Admin]
    IA --> AG[IT Agent]
    AG --> EU[End User]

    PA -.->|"Manages tenants,<br/>model routing,<br/>security policies"| PA
    TA -.->|"Manages tenant config,<br/>channel bindings"| TA
    IA -.->|"Manages KB, skills,<br/>escalation rules"| IA
    AG -.->|"Takes over sessions,<br/>views dashboards"| AG
    EU -.->|"Asks questions,<br/>views own tickets"| EU
```

---

## 4. Agent Runtime Design

### 4.1 ReAct Execution Loop

This is the core intelligence of EntClaw. Inspired by OpenClaw's Pi agent runtime, the agent operates a ReAct (Reason + Act) loop where the LLM alternates between reasoning about the problem and invoking tools to gather information or take actions.

```mermaid
flowchart TB
    START([User Message Received]) --> PREP[Prepare Context<br/>System prompt + history + tools]
    PREP --> LLM[Send to LLM Provider]
    LLM --> DECISION{Response Type?}

    DECISION -->|Text only<br/>no tool calls| RESPOND[Send Response to User]
    DECISION -->|Tool call(s)| GUARD[Permission & Safety Guard]

    GUARD -->|Denied| REFUSE[Refuse & Explain<br/>or Escalate]
    GUARD -->|Approved| EXEC[Execute Tool(s)]

    EXEC --> RESULT[Collect Tool Results]
    RESULT --> LOOP{Loop Detector}

    LOOP -->|"Loop detected<br/>(repeat, ping-pong,<br/>circuit breaker)"| ESCAPE[Escalate to Human<br/>"I'm stuck"]
    LOOP -->|No loop| APPEND[Append tool results<br/>to message history]

    APPEND --> ITER{Max iterations<br/>reached?}
    ITER -->|No| LLM
    ITER -->|Yes| ESCAPE

    RESPOND --> AUDIT[Write Audit Log]
    REFUSE --> AUDIT
    ESCAPE --> AUDIT
    AUDIT --> FIN([End])

    style LLM fill:#4a90d9,color:white
    style GUARD fill:#e6a23c,color:white
    style LOOP fill:#e6a23c,color:white
    style ESCAPE fill:#f56c6c,color:white
    style RESPOND fill:#67c23a,color:white
```

### 4.2 Loop Detection Strategy

Adapted from OpenClaw's `tool-loop-detection.ts`:

```mermaid
flowchart LR
    subgraph Detectors["Loop Detectors (checked after each tool execution)"]
        D1["Generic Repeat<br/>─────────────────<br/>Same tool + same args<br/>called N times in a row<br/>Threshold: 3"]
        D2["Ping-Pong<br/>─────────────────<br/>Alternating between<br/>two tools: A→B→A→B<br/>Threshold: 2 cycles"]
        D3["No-Progress Poll<br/>─────────────────<br/>Tool returns identical<br/>result N times<br/>Threshold: 3"]
        D4["Global Circuit Breaker<br/>─────────────────<br/>Total tool calls in<br/>single session turn<br/>Threshold: 15"]
    end

    TC[Tool Call Completed] --> D1
    TC --> D2
    TC --> D3
    TC --> D4

    D1 -->|Triggered| ACTION[Halt Loop → Escalate]
    D2 -->|Triggered| ACTION
    D3 -->|Triggered| ACTION
    D4 -->|Triggered| ACTION
```

### 4.3 Multi-Agent Orchestration

```mermaid
sequenceDiagram
    participant User
    participant GW as Gateway
    participant Triage as Triage Agent
    participant Resolver as Resolver Agent
    participant Escalation as Escalation Agent
    participant Tools as MCP Tools
    participant Human as Human Agent

    User->>GW: "My VPN won't connect"
    GW->>Triage: Route new message

    Note over Triage: ReAct Loop - Classify
    Triage->>Triage: Reason: VPN issue, P3 priority
    Triage->>Triage: Act: Classify as "network/vpn"
    Triage->>GW: Route to Resolver (category=network/vpn)

    GW->>Resolver: Handoff with context

    Note over Resolver: ReAct Loop - Resolve
    Resolver->>Tools: kb_search("VPN connection troubleshooting")
    Tools-->>Resolver: 3 relevant KB articles

    Resolver->>User: "Let's troubleshoot. First, are you on corporate WiFi or home?"
    User->>Resolver: "Home network"

    Resolver->>Tools: kb_search("VPN home network")
    Tools-->>Resolver: Runbook: Home VPN Setup

    Resolver->>User: "Try these steps: 1) Disconnect... 2) Clear cache... 3) Reconnect..."
    User->>Resolver: "Still not working"

    Resolver->>Tools: infra_status("vpn-gateway-us-east")
    Tools-->>Resolver: Status: DEGRADED since 14:30 UTC

    Resolver->>Resolver: Reason: Infra issue, not user error. Escalate.
    Resolver->>GW: Escalate (confidence=low, infra_issue=true)

    GW->>Escalation: Handoff with full context

    Note over Escalation: Package & Route
    Escalation->>Tools: ticket_create({summary, context, priority: P2})
    Tools-->>Escalation: Ticket INC-4821 created

    Escalation->>Tools: pagerduty_alert({team: "network-ops"})
    Tools-->>Escalation: On-call notified

    Escalation->>User: "I've escalated this to our network team (INC-4821).<br/>The VPN gateway appears degraded. You'll hear back within 1 hour."

    Escalation->>Human: Session transfer with full transcript + AI analysis
```

### 4.4 Agent Configuration Schema

Each agent type is configured declaratively:

```mermaid
classDiagram
    class AgentConfig {
        +string agentId
        +string agentType
        +string systemPrompt
        +ModelRoutingRule modelConfig
        +string[] allowedTools
        +LoopDetectionConfig loopConfig
        +number maxIterations
        +number confidenceThreshold
        +EscalationRule[] escalationRules
    }

    class ModelRoutingRule {
        +string preferredProvider
        +string[] fallbackChain
        +number maxLatencyMs
        +number maxCostPerRequest
        +string dataSensitivity
    }

    class LoopDetectionConfig {
        +number genericRepeatThreshold
        +number pingPongCycles
        +number noProgressThreshold
        +number globalCircuitBreaker
    }

    class EscalationRule {
        +string condition
        +string targetTeam
        +string priority
        +string notificationChannel
    }

    class MCPTool {
        +string name
        +string description
        +JSONSchema inputSchema
        +string[] requiredPermissions
        +boolean requiresApproval
        +number timeoutMs
    }

    AgentConfig --> ModelRoutingRule
    AgentConfig --> LoopDetectionConfig
    AgentConfig --> EscalationRule
    AgentConfig --> MCPTool
```

### 4.5 MCP Tool Registry

```mermaid
flowchart TB
    subgraph ToolRegistry["MCP Tool Registry"]
        direction TB
        subgraph KnowledgeTools["Knowledge & Search"]
            T1[kb_search]
            T2[ticket_search]
            T3[doc_search]
        end
        subgraph ITSMTools["ITSM Operations"]
            T4[ticket_create]
            T5[ticket_update]
            T6[ticket_close]
        end
        subgraph DirectoryTools["Directory & Identity"]
            T7[user_lookup]
            T8[group_membership]
            T9[password_reset]
        end
        subgraph InfraTools["Infrastructure"]
            T10[infra_status]
            T11[cmdb_lookup]
            T12[runbook_execute]
        end
        subgraph WorkflowTools["Workflow"]
            T13[approval_request]
            T14[escalate_human]
            T15[notify_channel]
        end
    end

    subgraph Guards["Tool Execution Guards"]
        PG[Permission Guard<br/>Check RBAC for tool]
        AG[Approval Guard<br/>Require human approval<br/>for destructive actions]
        RL2[Rate Limit Guard<br/>Per-tool rate limits]
        SG[Sensitivity Guard<br/>PII scan on inputs]
    end

    ToolRegistry --> Guards
    Guards -->|All pass| EXEC[Execute Tool via MCP]
    Guards -->|Any fail| DENY[Deny + Log]
```

### 4.6 Model Provider Layer

```mermaid
flowchart TB
    subgraph ModelRouter["Model Router"]
        RR[Routing Rules Engine]
        CB[Circuit Breaker]
        MT[Metrics Tracker]
    end

    subgraph Providers["Model Providers"]
        subgraph Primary["Primary: Azure OpenAI"]
            GPT4O[GPT-4o<br/>Resolution, complex reasoning]
            GPT4OM[GPT-4o-mini<br/>Triage, classification]
        end
        subgraph Secondary["Secondary: AWS Bedrock"]
            CLAUDE[Claude Sonnet<br/>Failover, document analysis]
        end
        subgraph OnPrem["On-Prem"]
            OLLAMA[Ollama / vLLM / LMStudio<br/>Sensitive workloads,<br/>classification tasks]
        end
    end

    REQ[Agent Request] --> RR
    RR -->|"task=triage,<br/>sensitivity=internal"| GPT4OM
    RR -->|"task=resolve,<br/>sensitivity=internal"| GPT4O
    RR -->|"task=resolve,<br/>Azure unhealthy"| CLAUDE
    RR -->|"task=classify,<br/>sensitivity=restricted"| OLLAMA

    GPT4O -->|Timeout/Error| CB
    CB -->|"Trip → next in chain"| CLAUDE
    CLAUDE -->|Timeout/Error| CB
    CB -->|"Trip → next in chain"| OLLAMA

    GPT4O --> MT
    GPT4OM --> MT
    CLAUDE --> MT
    OLLAMA --> MT
    MT -->|"Latency, cost,<br/>error rate"| RR
```

---

## 5. Channel Adapter Design

### 5.1 Adapter Interface

```mermaid
classDiagram
    class ChannelAdapter {
        <<interface>>
        +name: string
        +connect(): Promise~void~
        +disconnect(): Promise~void~
        +sendMessage(envelope: OutboundEnvelope): Promise~void~
        +sendRichMessage(envelope: RichEnvelope): Promise~void~
        +onMessage(handler: MessageHandler): void
        +healthCheck(): Promise~HealthStatus~
    }

    class TeamsAdapter {
        -botFrameworkAdapter: BotFrameworkAdapter
        -appId: string
        +connect()
        +sendMessage()
        +sendAdaptiveCard()
        +handleTeamsActivity()
    }

    class SlackAdapter {
        -boltApp: App
        -socketMode: boolean
        +connect()
        +sendMessage()
        +sendBlockKit()
        +handleSlackEvent()
    }

    class EmailAdapter {
        -graphClient: Client
        -pollingInterval: number
        +connect()
        +sendMessage()
        +sendHTMLEmail()
        +pollMailbox()
    }

    class WebChatAdapter {
        -wsServer: WebSocketServer
        +connect()
        +sendMessage()
        +sendReactComponent()
        +handleWSConnection()
    }

    class InboundEnvelope {
        +channelId: string
        +tenantId: string
        +userId: string
        +threadId: string
        +content: MessageContent
        +attachments: Attachment[]
        +metadata: ChannelMeta
        +timestamp: Date
    }

    class OutboundEnvelope {
        +channelId: string
        +threadId: string
        +content: MessageContent
        +richContent?: RichContent
        +suggestedActions?: Action[]
    }

    ChannelAdapter <|.. TeamsAdapter
    ChannelAdapter <|.. SlackAdapter
    ChannelAdapter <|.. EmailAdapter
    ChannelAdapter <|.. WebChatAdapter
    ChannelAdapter --> InboundEnvelope
    ChannelAdapter --> OutboundEnvelope
```

### 5.2 Channel Message Flow

```mermaid
sequenceDiagram
    participant Teams as MS Teams
    participant TA as Teams Adapter
    participant NE as Normalizer
    participant GW as Gateway
    participant AR as Agent Runtime
    participant RF as Response Formatter
    participant TA2 as Teams Adapter

    Teams->>TA: Bot Framework Activity<br/>(Teams-specific format)
    TA->>NE: Raw message + Teams metadata

    Note over NE: Normalize to InboundEnvelope
    NE->>NE: Extract text, mentions, attachments
    NE->>NE: Map Teams user OID → enterprise identity
    NE->>NE: Resolve thread (conversation reference)

    NE->>GW: InboundEnvelope
    GW->>AR: Dispatch to agent

    AR-->>GW: AgentResponse (markdown + structured data)
    GW->>RF: Format for Teams

    Note over RF: Channel-Specific Formatting
    RF->>RF: Convert markdown → Adaptive Card
    RF->>RF: Add action buttons (escalate, rate, new ticket)
    RF->>RF: Attach ticket card if created

    RF->>TA2: OutboundEnvelope (with Adaptive Card)
    TA2->>Teams: Send Adaptive Card activity
```

### 5.3 Cross-Channel Continuity

A user may start a conversation on Slack and follow up via Email. EntClaw maintains session continuity:

```mermaid
flowchart LR
    subgraph Session["Session: sess_abc123"]
        M1["[Slack] User: My laptop is slow"]
        M2["[Slack] AI: Let's troubleshoot..."]
        M3["[Email] User: Following up on laptop issue"]
        M4["[Email] AI: I see you reported this on Slack...<br/>Here's what we tried so far..."]
    end

    SLACK[Slack Adapter] -->|"threadId=slack_T123"| SM[Session Manager]
    EMAIL[Email Adapter] -->|"threadId=email_RE:laptop"| SM

    SM -->|"Match by userId +<br/>active session +<br/>topic similarity"| Session
```

---

## 6. Data & Knowledge Layer Design

### 6.1 Entity-Relationship Diagram

```mermaid
erDiagram
    TENANT ||--o{ USER : belongs_to
    TENANT ||--o{ CONFIG : has
    TENANT ||--o{ KB_SOURCE : owns

    USER ||--o{ SESSION : initiates
    USER }o--|| ROLE : has

    SESSION ||--o{ MESSAGE : contains
    SESSION ||--o{ TOOL_CALL : records
    SESSION ||--o| TICKET : creates
    SESSION }o--|| AGENT_TYPE : handled_by

    MESSAGE {
        uuid id PK
        uuid session_id FK
        string role "user | assistant | tool | system"
        text content
        jsonb attachments
        string channel
        timestamp created_at
    }

    SESSION {
        uuid id PK
        uuid tenant_id FK
        uuid user_id FK
        string state "active | awaiting_tool | awaiting_human | resolved | closed"
        string channel
        int priority
        string agent_type
        jsonb context
        timestamp sla_response_by
        timestamp sla_resolve_by
        timestamp created_at
        timestamp updated_at
    }

    TICKET {
        uuid id PK
        uuid session_id FK
        uuid tenant_id FK
        string external_id "ServiceNow/Jira ID"
        string summary
        text description
        string status "open | in_progress | resolved | closed"
        int priority
        string assigned_team
        string assigned_agent
        float satisfaction_score
        timestamp created_at
        timestamp resolved_at
    }

    TOOL_CALL {
        uuid id PK
        uuid session_id FK
        string tool_name
        jsonb input_params
        jsonb output_result
        string status "success | failure | timeout | denied"
        int latency_ms
        timestamp called_at
    }

    AUDIT_LOG {
        bigint id PK
        uuid tenant_id FK
        uuid session_id FK
        uuid user_id FK
        string event_type
        string actor "user | agent | system | admin"
        jsonb event_data
        string ip_address
        timestamp created_at
    }

    KB_ARTICLE {
        uuid id PK
        uuid tenant_id FK
        string source "confluence | sharepoint | manual | resolved_ticket"
        string source_url
        string title
        text content
        vector embedding "pgvector 1536-dim"
        float freshness_score
        timestamp ingested_at
        timestamp source_updated_at
    }

    KB_SOURCE {
        uuid id PK
        uuid tenant_id FK
        string source_type
        jsonb connection_config
        string sync_schedule "cron expression"
        timestamp last_sync_at
        string status "active | paused | error"
    }

    TENANT {
        uuid id PK
        string name
        string slug
        jsonb config
        timestamp created_at
    }

    USER {
        uuid id PK
        uuid tenant_id FK
        string external_id "Azure AD OID / Okta ID"
        string email
        string display_name
        string department
        uuid role_id FK
        timestamp created_at
    }

    ROLE {
        uuid id PK
        string name "platform_admin | tenant_admin | it_admin | it_agent | end_user"
        jsonb permissions
    }

    CONFIG {
        uuid id PK
        uuid tenant_id FK
        string key
        jsonb value
        timestamp updated_at
    }

    AGENT_TYPE {
        string id PK "triage | resolver | escalation"
        jsonb config
    }

    TICKET ||--o{ TOOL_CALL : "related_via_session"
    SESSION ||--o{ AUDIT_LOG : generates
    KB_SOURCE ||--o{ KB_ARTICLE : produces
```

### 6.2 Knowledge Ingestion Pipeline

```mermaid
flowchart TB
    subgraph Sources["Knowledge Sources"]
        CF[Confluence API]
        SP[SharePoint Graph API]
        SN[ServiceNow KB API]
        RT[Resolved Tickets<br/>internal]
        UP[Manual Uploads<br/>PDF, Markdown]
    end

    subgraph Ingestion["Ingestion Pipeline"]
        FETCH[Fetcher<br/>Pull content on schedule]
        PARSE[Parser<br/>Extract text, tables, code]
        CHUNK[Chunker<br/>Split into ~500 token chunks<br/>with overlap]
        CLEAN[Cleaner<br/>Remove PII, normalize]
        EMBED[Embedder<br/>Azure OpenAI text-embedding-3-large]
        FRESH[Freshness Scorer<br/>Decay based on source age]
    end

    subgraph Storage["Storage"]
        PGV[(Pgvector<br/>Embeddings + metadata)]
        PG[(PostgreSQL<br/>KB articles, sources)]
        S3[(S3 / MinIO<br/>Original documents)]
    end

    CF --> FETCH
    SP --> FETCH
    SN --> FETCH
    RT --> FETCH
    UP --> FETCH

    FETCH --> PARSE --> CHUNK --> CLEAN --> EMBED --> FRESH
    FRESH --> PGV
    FRESH --> PG
    FETCH --> S3

    subgraph SearchTime["At Search Time"]
        Q[User Query]
        QE[Query Embedding]
        VS[Vector Similarity<br/>cosine, top-k=10]
        KW[Keyword Search<br/>BM25 / tsvector]
        RR2[Reciprocal Rank Fusion<br/>Combine vector + keyword]
        FILTER[Tenant & Permission<br/>Filter]
        RANK[Re-rank by freshness<br/>+ relevance]
    end

    Q --> QE --> VS
    Q --> KW
    VS --> RR2
    KW --> RR2
    RR2 --> FILTER --> RANK
```

---

## 7. Security & Compliance Design

### 7.1 Security Architecture

```mermaid
flowchart TB
    subgraph Perimeter["Network Perimeter"]
        WAF[WAF / API Gateway<br/>Azure Front Door]
        TLS[TLS 1.3 Everywhere]
    end

    subgraph AuthN["Authentication"]
        SSO[SSO via Azure AD / Okta<br/>OIDC / SAML 2.0]
        SBOT[Service-to-Service<br/>mTLS + JWT]
        APIKEY[API Keys<br/>Vault-managed, rotated]
    end

    subgraph AuthZ["Authorization"]
        RBAC2[RBAC Engine]
        RLS[Row-Level Security<br/>Tenant isolation at DB]
        TOOL_PERMS[Tool Permission Matrix<br/>Which roles can call which tools]
    end

    subgraph DataProtection["Data Protection"]
        PII[PII Scanner<br/>Microsoft Presidio]
        ENC[Encryption at Rest<br/>AES-256, per-tenant keys]
        MASK[Response Masking<br/>Redact sensitive fields in logs]
    end

    subgraph Audit["Audit & Compliance"]
        AL[Immutable Audit Log<br/>Every action recorded]
        RET[Retention Engine<br/>Auto-purge per policy]
        SIEM2[SIEM Export<br/>Splunk / Sentinel]
    end

    WAF --> TLS --> SSO
    SSO --> RBAC2
    SBOT --> RBAC2
    RBAC2 --> RLS
    RBAC2 --> TOOL_PERMS

    PII --> ENC --> MASK
    MASK --> AL --> RET --> SIEM2
```

### 7.2 PII Detection Flow

```mermaid
sequenceDiagram
    participant User
    participant GW as Gateway
    participant PII as PII Scanner
    participant LLM as LLM Provider
    participant AL as Audit Log

    User->>GW: "Reset my password. SSN is 123-45-6789"
    GW->>PII: Scan inbound message

    PII->>PII: Detect SSN pattern<br/>Entity: US_SSN, score: 0.98
    PII-->>GW: Findings: [SSN detected at position 35-46]

    alt PII Found
        GW->>GW: Redact: "Reset my password. SSN is [REDACTED_SSN]"
        GW->>AL: Log: PII detected and redacted<br/>(entity type only, not value)
        GW->>LLM: Send REDACTED message
        GW->>User: "I noticed you shared sensitive info.<br/>I've redacted it for safety.<br/>Let me help with your password reset."
    else No PII
        GW->>LLM: Send original message
    end
```

---

## 8. Observability & Operations

### 8.1 Observability Stack

```mermaid
flowchart TB
    subgraph Services["EntClaw Services"]
        GW2[Gateway]
        AR2[Agent Runtime]
        IP[Ingestion Pipeline]
        WP[Web Portal]
    end

    subgraph Collection["Collection Layer"]
        OTEL[OpenTelemetry<br/>Collector]
        PROM[Prometheus<br/>Scraper]
    end

    subgraph Storage2["Storage"]
        TEMPO[Tempo<br/>Traces]
        MIMIR[Mimir<br/>Metrics]
        LOKI[Loki<br/>Logs]
    end

    subgraph Visualization["Visualization & Alerting"]
        GRAF[Grafana<br/>Dashboards]
        ALERT[Alertmanager<br/>PagerDuty integration]
    end

    GW2 -->|OTLP| OTEL
    AR2 -->|OTLP| OTEL
    IP -->|OTLP| OTEL
    WP -->|OTLP| OTEL

    GW2 -->|/metrics| PROM
    AR2 -->|/metrics| PROM

    OTEL --> TEMPO
    OTEL --> LOKI
    PROM --> MIMIR

    TEMPO --> GRAF
    MIMIR --> GRAF
    LOKI --> GRAF
    MIMIR --> ALERT
```

### 8.2 Key Metrics & SLIs

```mermaid
flowchart LR
    subgraph SLIs["Service Level Indicators"]
        S1["Availability<br/>─────────────<br/>Gateway uptime<br/>Target: 99.9%"]
        S2["Latency<br/>─────────────<br/>Time to first AI response<br/>Target: p95 < 5s"]
        S3["Deflection Rate<br/>─────────────<br/>% resolved by AI<br/>without human<br/>Target: > 40%"]
        S4["Accuracy<br/>─────────────<br/>User satisfaction rating<br/>Target: > 4.0/5.0"]
        S5["Escalation Time<br/>─────────────<br/>Time from AI giving up<br/>to human pickup<br/>Target: p95 < 15 min"]
    end
```

---

## 9. Deployment Architecture

### 9.1 Hybrid Cloud Topology

```mermaid
flowchart TB
    subgraph AzureCloud["Azure Cloud (Primary)"]
        subgraph AKS["AKS Cluster"]
            GW3[Gateway<br/>3 replicas]
            AR3[Agent Runtime<br/>3 replicas]
            WEB[Web Portal<br/>2 replicas]
            ING[Ingestion Worker<br/>1 replica]
        end

        subgraph ManagedServices["Managed Services"]
            APGDB[(Azure PostgreSQL<br/>Flexible Server<br/>+ pgvector)]
            REDIS2[(Azure Cache<br/>for Redis)]
            BLOB[(Azure Blob<br/>Storage)]
            AOAI[(Azure OpenAI<br/>Service)]
            FRONTDOOR[Azure Front Door<br/>WAF + CDN]
        end

        subgraph Identity["Identity"]
            AAD[Azure AD<br/>Entra ID]
            VAULT[(Azure Key Vault)]
        end

        NATS2[NATS JetStream<br/>on AKS]
    end

    subgraph AWS["AWS (Failover)"]
        BEDROCK[(AWS Bedrock<br/>Claude models)]
    end

    subgraph OnPremDC["On-Premises Data Center"]
        subgraph K8sOnPrem["K8s Cluster (Optional)"]
            OLLAMADC[Ollama / vLLM / LMStudio<br/>GPU node]
        end

        subgraph OnPremSystems["Enterprise Systems"]
            ADDC[Active Directory<br/>Domain Controller]
            SNOW[ServiceNow<br/>Instance]
            CONFDC[Confluence<br/>Server]
        end
    end

    FRONTDOOR --> GW3
    GW3 <--> NATS2
    NATS2 <--> AR3
    AR3 <--> APGDB
    AR3 <--> REDIS2
    AR3 --> AOAI
    AR3 -.->|Failover| BEDROCK
    AR3 -.->|"Sensitive /\nlow-latency"| OLLAMADC
    ING --> APGDB
    ING --> BLOB
    GW3 --> AAD
    GW3 --> VAULT

    AR3 -->|"VPN / ExpressRoute"| ADDC
    AR3 -->|"VPN / ExpressRoute"| SNOW
    ING -->|"VPN / ExpressRoute"| CONFDC
```

### 9.2 Kubernetes Resource Layout

```mermaid
flowchart TB
    subgraph Namespace_entclaw["Namespace: entclaw"]
        subgraph Deployments
            D1[gateway<br/>replicas: 3<br/>cpu: 500m, mem: 1Gi]
            D2[agent-runtime<br/>replicas: 3<br/>cpu: 1000m, mem: 2Gi]
            D3[web-portal<br/>replicas: 2<br/>cpu: 250m, mem: 512Mi]
            D4[ingestion-worker<br/>replicas: 1<br/>cpu: 500m, mem: 1Gi]
            D5[analytics-api<br/>replicas: 2<br/>cpu: 250m, mem: 512Mi]
        end

        subgraph StatefulSets
            SS1[nats<br/>replicas: 3<br/>PVC: 10Gi each]
        end

        subgraph CronJobs
            CJ1[kb-sync<br/>schedule: 0 * * * *]
            CJ2[sla-checker<br/>schedule: */5 * * * *]
            CJ3[session-cleanup<br/>schedule: 0 2 * * *]
        end

        subgraph ConfigMaps_Secrets
            CM1[entclaw-config]
            SEC1[entclaw-secrets<br/>from: Azure Key Vault<br/>via: External Secrets Operator]
        end
    end
```

---

## 10. Database Design

### 10.1 PostgreSQL Schema Overview

```mermaid
graph LR
    subgraph Core["Core Schema"]
        tenants
        users
        roles
        configs
    end

    subgraph Sessions["Session Schema"]
        sessions
        messages
        tool_calls
    end

    subgraph ITSM["ITSM Schema"]
        tickets
        sla_records
        satisfaction_surveys
    end

    subgraph Knowledge["Knowledge Schema"]
        kb_sources
        kb_articles
        kb_chunks
    end

    subgraph Audit_Schema["Audit Schema"]
        audit_logs
        pii_detections
    end

    tenants --> sessions
    tenants --> kb_sources
    users --> sessions
    sessions --> messages
    sessions --> tool_calls
    sessions --> tickets
    tickets --> sla_records
    tickets --> satisfaction_surveys
    kb_sources --> kb_articles
    kb_articles --> kb_chunks
    sessions --> audit_logs
```

### 10.2 Indexing Strategy

| Table | Index | Type | Purpose |
|---|---|---|---|
| `sessions` | `(tenant_id, state, updated_at)` | B-tree | Active sessions by tenant |
| `sessions` | `(user_id, created_at DESC)` | B-tree | User session history |
| `messages` | `(session_id, created_at)` | B-tree | Message ordering |
| `tickets` | `(tenant_id, status, priority)` | B-tree | Ticket dashboard queries |
| `tickets` | `(external_id)` | Unique | ITSM dedup |
| `kb_chunks` | `(embedding)` | IVFFlat / HNSW | Vector similarity search |
| `kb_articles` | `(tenant_id, source, title)` | GIN (tsvector) | Full-text keyword search |
| `audit_logs` | `(tenant_id, created_at)` | BRIN | Time-range audit queries |
| `audit_logs` | `(event_type, actor)` | B-tree | Filtered audit searches |

---

## 11. API Design

### 11.1 Gateway REST API

```mermaid
flowchart LR
    subgraph PublicAPI["Public API (for Web Portal + Admin)"]
        direction TB
        A1["POST /api/v1/chat/message<br/>Send a message to the AI"]
        A2["GET /api/v1/chat/sessions<br/>List user's sessions"]
        A3["GET /api/v1/chat/sessions/:id<br/>Get session detail + messages"]
        A4["POST /api/v1/chat/sessions/:id/escalate<br/>Request human escalation"]
        A5["POST /api/v1/chat/sessions/:id/feedback<br/>Submit satisfaction rating"]
    end

    subgraph AdminAPI["Admin API"]
        direction TB
        B1["GET /api/v1/admin/dashboard<br/>KPIs, active sessions, SLA status"]
        B2["CRUD /api/v1/admin/kb/sources<br/>Manage knowledge sources"]
        B3["CRUD /api/v1/admin/skills<br/>Manage AI skills"]
        B4["CRUD /api/v1/admin/config<br/>Tenant configuration"]
        B5["GET /api/v1/admin/audit<br/>Audit log search"]
        B6["PUT /api/v1/admin/models<br/>Model routing rules"]
    end

    subgraph WebSocketAPI["WebSocket API"]
        direction TB
        C1["ws:///api/v1/ws<br/>Real-time chat + events"]
    end

    subgraph InternalAPI["Internal API (service-to-service)"]
        direction TB
        D1["NATS: message.received<br/>Inbound from channels"]
        D2["NATS: agent.response<br/>Outbound to channels"]
        D3["NATS: ticket.created<br/>ITSM events"]
        D4["NATS: sla.breached<br/>SLA violation alerts"]
    end
```

### 11.2 WebSocket Protocol

```mermaid
sequenceDiagram
    participant Client as Web Portal
    participant WS as WebSocket Server
    participant GW as Gateway

    Client->>WS: Connect (Bearer token)
    WS->>WS: Validate JWT, resolve tenant + user
    WS-->>Client: connected { sessionId, userId }

    Client->>WS: message.send { text, attachments }
    WS->>GW: InboundEnvelope

    GW-->>WS: agent.thinking { }
    WS-->>Client: agent.thinking { }

    GW-->>WS: agent.tool_call { tool: "kb_search", input: {...} }
    WS-->>Client: agent.tool_call { tool: "kb_search" }

    GW-->>WS: agent.tool_result { tool: "kb_search", found: 3 }
    WS-->>Client: agent.tool_result { ... }

    GW-->>WS: agent.stream { token: "Based" }
    GW-->>WS: agent.stream { token: " on" }
    GW-->>WS: agent.stream { token: " our" }
    GW-->>WS: agent.stream { token: "..." }
    WS-->>Client: agent.stream { tokens... }

    GW-->>WS: agent.done { message, ticketId?, actions? }
    WS-->>Client: agent.done { ... }
```

---

## 12. Implementation Plan

### 12.1 Phase Overview

```mermaid
gantt
    title EntClaw Implementation Roadmap
    dateFormat  YYYY-MM-DD
    axisFormat  %b %d

    section Phase 1: Foundation
    Project setup, CI/CD, IaC         :p1a, 2026-04-15, 10d
    Gateway service skeleton           :p1b, after p1a, 10d
    Session Manager + Redis            :p1c, after p1a, 10d
    PostgreSQL schema + migrations     :p1d, after p1a, 8d
    Azure AD SSO integration           :p1e, after p1b, 8d
    Channel Adapter SDK                :p1f, after p1b, 5d
    Slack adapter (first channel)      :p1g, after p1f, 10d
    Web portal scaffold (React)        :p1h, after p1b, 12d
    NATS event bus setup               :p1i, after p1b, 5d
    OpenTelemetry instrumentation      :p1j, after p1i, 5d
    Phase 1 Integration Testing        :milestone, p1m, after p1j, 0d

    section Phase 2: AI Core
    Azure OpenAI provider integration  :p2a, after p1m, 8d
    Model Router + circuit breaker     :p2b, after p2a, 8d
    ReAct agent loop implementation    :p2c, after p2a, 12d
    Loop detection system              :p2d, after p2c, 5d
    Triage Agent + prompts             :p2e, after p2c, 10d
    MCP tool framework                 :p2f, after p2c, 8d
    First tools: kb_search, user_lookup:p2g, after p2f, 8d
    Vector DB setup + ingestion MVP    :p2h, after p1m, 12d
    Resolver Agent + KB grounding      :p2i, after p2g, 10d
    Escalation Agent + ticket creation :p2j, after p2i, 8d
    Phase 2 Integration Testing        :milestone, p2m, after p2j, 0d

    section Phase 3: Channels & Integration
    Microsoft Teams adapter            :p3a, after p2m, 12d
    Email adapter (Outlook Graph API)  :p3b, after p2m, 10d
    Rich formatting per channel        :p3c, after p3a, 8d
    ServiceNow integration (tools)     :p3d, after p2m, 10d
    Active Directory tools             :p3e, after p2m, 8d
    Cross-channel session continuity   :p3f, after p3a, 8d
    Phase 3 Integration Testing        :milestone, p3m, after p3f, 0d

    section Phase 4: Enterprise Hardening
    Multi-tenancy implementation       :p4a, after p3m, 12d
    RBAC enforcement (all layers)      :p4b, after p4a, 10d
    PII detection (Presidio)           :p4c, after p3m, 8d
    Audit log + SIEM export            :p4d, after p3m, 10d
    SLA tracking + alerting            :p4e, after p4a, 8d
    Analytics dashboard (Grafana)      :p4f, after p4e, 10d
    Load testing (k6)                  :p4g, after p4b, 8d
    HA/DR config + failover testing    :p4h, after p4g, 8d
    Security audit + pen test          :p4i, after p4h, 10d
    Phase 4 Complete                   :milestone, p4m, after p4i, 0d

    section Phase 5: Advanced
    On-prem model support              :p5a, after p4m, 10d
    Automated runbook execution        :p5b, after p4m, 12d
    Proactive monitoring agent         :p5c, after p5a, 12d
    Skills marketplace                 :p5d, after p4m, 10d
    Gmail adapter                      :p5e, after p4m, 8d
    Satisfaction surveys + feedback loop:p5f, after p5b, 8d
    Production launch                  :milestone, launch, after p5f, 0d
```

### 12.2 Phase 1: Foundation (Weeks 1–6)

**Objective:** A working gateway that accepts Slack messages, maintains sessions, and echoes responses — no AI yet.

| Task | Deliverable | Owner Role | Dependencies |
|---|---|---|---|
| Monorepo scaffold (pnpm workspaces, TypeScript, ESLint) | Working `pnpm build` across all packages | Platform Engineer | None |
| CI/CD pipeline (GitHub Actions → ArgoCD) | PR checks, automated deploys to dev | DevOps | Monorepo |
| Terraform modules for AKS, PostgreSQL, Redis, NATS | `terraform apply` creates full dev env | DevOps | None |
| Helm chart for all services | `helm install entclaw` works | DevOps | Dockerfiles |
| Gateway service with Fastify + uWebSockets | HTTP + WS server, health endpoint | Backend | Monorepo |
| Session Manager with Redis backing | Session CRUD, TTL, state machine | Backend | Gateway, Redis |
| PostgreSQL schema v1 (tenants, users, sessions, messages) | Migrations via `pgmigrate` or Prisma | Backend | PostgreSQL |
| Azure AD integration (OIDC) | SSO login for web portal, user resolution for channels | Backend | Azure AD tenant |
| Channel Adapter SDK (`channel-sdk` package) | Interface + test harness | Backend | Gateway |
| Slack adapter (Bolt.js, Socket Mode) | End-to-end: Slack message → Gateway → echo response | Backend | Adapter SDK |
| Web portal scaffold (React + Vite + Tailwind) | Login page, chat UI shell, admin layout | Frontend | Gateway WS API |
| NATS JetStream on K8s | Pub/sub working between gateway + agent stub | DevOps | K8s cluster |
| OpenTelemetry setup (traces + metrics + logs) | Traces visible in Grafana Tempo | Backend/DevOps | All services |

**Exit Criteria:** Send a Slack message → see it appear in the web portal admin view with the user's Azure AD identity resolved.

### 12.3 Phase 2: AI Core (Weeks 7–12)

**Objective:** The AI can classify IT issues, search a knowledge base, and respond with grounded answers.

| Task | Deliverable | Owner Role | Dependencies |
|---|---|---|---|
| Azure OpenAI provider wrapper | Streaming chat completions, retry, timeout | Backend | Azure OpenAI resource |
| Model Router with config-driven rules | Route by task type + sensitivity | Backend | Provider wrapper |
| Circuit breaker (Bedrock failover) | Automatic failover on Azure errors | Backend | Bedrock setup |
| ReAct agent loop (`agent-sdk` package) | Iterative tool-calling loop with streaming | Backend | Model Router |
| Loop detection system | 4 detector types, configurable thresholds | Backend | Agent loop |
| MCP tool framework | Tool registration, schema validation, execution | Backend | Agent loop |
| `kb_search` tool | Vector + keyword hybrid search | Backend | Pgvector, ingestion |
| `user_lookup` tool | Resolve user from AD | Backend | AD integration |
| `ticket_create` + `ticket_search` tools | Create in ServiceNow/Jira, search history | Backend | ITSM API access |
| Triage Agent | Intent classification, priority assignment, routing | AI/ML | Agent loop, prompts |
| Pgvector setup + ingestion pipeline MVP | Confluence connector, chunking, embedding | Backend/Data | PostgreSQL, Azure OpenAI embeddings |
| Resolver Agent | KB-grounded answers with citations | AI/ML | kb_search, agent loop |
| Escalation Agent | Ticket creation, human notification | AI/ML | ticket_create, agent loop |

**Exit Criteria:** User asks "How do I connect to VPN?" on Slack → Triage classifies it → Resolver searches KB → responds with relevant steps and a citation.

### 12.4 Phase 3: Channels & Integration (Weeks 13–16)

**Objective:** Full channel coverage (Teams, Email) and deep ITSM integration.

| Task | Deliverable | Owner Role | Dependencies |
|---|---|---|---|
| Microsoft Teams adapter (Bot Framework) | Adaptive Cards, app manifest, Teams App Store | Backend | Bot Framework registration |
| Email adapter (Microsoft Graph) | Shared mailbox polling, HTML responses, thread tracking | Backend | Graph API permissions |
| Rich message formatting engine | Markdown → Adaptive Card / Block Kit / HTML | Backend | All adapters |
| ServiceNow integration (full CRUD) | ticket_create, ticket_update, ticket_close, ticket_search | Backend | ServiceNow API |
| Active Directory tools | password_reset, group_membership, user_disable | Backend | AD integration |
| PagerDuty/OpsGenie integration | On-call lookup, alert trigger | Backend | PagerDuty API |
| Cross-channel session continuity | Same session across Slack → Teams → Email | Backend | Session Manager |
| Channel-specific testing | E2E tests per channel | QA | All adapters |

**Exit Criteria:** A user reports an issue via Teams, gets an AI response with an Adaptive Card, the issue is escalated, a ServiceNow ticket is created, and the on-call engineer is paged.

### 12.5 Phase 4: Enterprise Hardening (Weeks 17–22)

**Objective:** Production-ready with multi-tenancy, security, compliance, and performance.

| Task | Deliverable | Owner Role | Dependencies |
|---|---|---|---|
| Multi-tenancy (DB row-level security, config isolation) | Tenant CRUD, config per tenant | Backend | Schema migration |
| RBAC engine (5 role hierarchy, permission matrix) | Role assignment, enforcement at gateway + tools | Backend | Auth integration |
| PII scanner (Microsoft Presidio) | Pre-LLM scan, redaction, logging | Security | Gateway pipeline |
| Immutable audit log + SIEM connector | Every event logged, shipped to Splunk/Sentinel | Security/DevOps | Audit schema |
| SLA engine (timers, breach detection, alerting) | Configurable SLAs per priority, alerts on breach | Backend | Tickets, Alertmanager |
| Analytics dashboard | Deflection rate, MTTR, satisfaction, SLA compliance | Frontend/Data | Grafana or custom React |
| Load testing suite (k6) | 500 concurrent users, 100 msg/sec sustained | QA/DevOps | All services |
| HA/DR configuration | Multi-AZ, DB replicas, failover testing | DevOps | Terraform |
| Penetration test | Third-party pen test report, remediation | Security | All layers |

**Exit Criteria:** Pass pen test, sustain 100 msg/sec at p95 < 5s, SLA alerting fires correctly, audit log ships to SIEM.

### 12.6 Phase 5: Advanced Capabilities (Weeks 23+)

**Objective:** Differentiation features, broadened model support, proactive capabilities.

| Task | Deliverable | Owner Role | Dependencies |
|---|---|---|---|
| On-prem model support (Ollama / vLLM / LMStudio) | Provider wrapper, routing rules for restricted data | Backend | GPU node |
| Automated runbook execution | Step-by-step runbook runner with approval gates | Backend/AI | Runbook library |
| Proactive monitoring agent | Subscribes to infra alerts, notifies teams preemptively | AI/ML | Infra integration |
| Skills marketplace | IT teams publish custom skills/tools | Backend/Frontend | Plugin SDK |
| Gmail adapter | Google Workspace email support | Backend | Gmail API |
| Satisfaction surveys | Post-resolution survey in-channel, feedback loop to KB | Backend/AI | All channels |

---

## 13. Testing Strategy

### 13.1 Test Pyramid

```mermaid
flowchart TB
    subgraph Pyramid["Test Pyramid"]
        direction TB
        E2E["E2E Tests<br/>────────────────<br/>10% of test effort<br/>Playwright + real channels<br/>Full user journeys"]
        INT["Integration Tests<br/>────────────────────────<br/>30% of test effort<br/>Testcontainers (Postgres, Redis, NATS)<br/>Service-to-service contracts"]
        UNIT["Unit Tests<br/>──────────────────────────────────<br/>60% of test effort<br/>Vitest, fast, mocked dependencies<br/>Agent logic, routing rules, adapters"]
    end

    E2E ~~~ INT ~~~ UNIT
```

### 13.2 AI-Specific Testing

```mermaid
flowchart LR
    subgraph AITests["AI Test Suite"]
        direction TB
        T1["Intent Classification<br/>Accuracy Test<br/>─────────────<br/>200+ labeled examples<br/>Target: > 92% accuracy"]
        T2["KB Retrieval Quality<br/>─────────────<br/>50 known Q&A pairs<br/>Target: correct doc in top-3<br/>for 90% of queries"]
        T3["Escalation Correctness<br/>─────────────<br/>Test that P1 issues<br/>always escalate within<br/>2 agent turns"]
        T4["Loop Detection<br/>─────────────<br/>Inject scenarios that<br/>should trigger each<br/>detector type"]
        T5["Hallucination Guard<br/>─────────────<br/>Questions with no<br/>KB match should say<br/>'I don't know'<br/>not hallucinate"]
    end
```

---

## 14. Appendix: Key ADRs

### ADR-001: Monorepo with pnpm Workspaces

**Context:** Need to share types, utilities, and build tooling across 5+ services.
**Decision:** Single monorepo, pnpm workspaces, Turborepo for build orchestration.
**Consequences:** Atomic cross-package changes, unified CI. Risk: longer CI times mitigated by Turborepo caching.

### ADR-002: NATS JetStream for Event Bus

**Context:** Need persistent pub/sub for inter-service events.
**Decision:** NATS JetStream over Kafka.
**Consequences:** Lower ops overhead, native K8s support, sufficient throughput. Trade-off: less mature ecosystem than Kafka.

### ADR-003: Pgvector over Dedicated Vector DB

**Context:** Need vector similarity search for KB.
**Decision:** Start with pgvector in PostgreSQL, migrate to Weaviate if needed.
**Consequences:** One fewer system. Risk: may need to migrate if search quality or scale demands a dedicated vector DB.

### ADR-004: MCP for Tool Protocol

**Context:** Agents need to invoke external tools with a standard interface.
**Decision:** Model Context Protocol for all tool integrations.
**Consequences:** Provider-agnostic, growing ecosystem, future-proof. Trade-off: newer protocol, less battle-tested.

### ADR-005: TypeScript for Core, Python for ML

**Context:** Need strong async performance for gateway, ML libraries for embeddings/PII.
**Decision:** TypeScript (Node 22+) for all services except ingestion pipeline (Python).
**Consequences:** Consistent stack, strong typing. Python used only where its ML ecosystem is needed (Presidio, embedding pipelines).

### ADR-006: ReAct Loop with Hard Limits

**Context:** Agent needs to reason and act iteratively, but must not run forever.
**Decision:** ReAct loop with 4-type loop detection + global circuit breaker (max 15 tool calls per turn).
**Consequences:** Agents can solve multi-step problems while guaranteeing termination. Trade-off: hard limit may cut off legitimate long chains (mitigated by escalation).

---

*End of detailed design document.*
