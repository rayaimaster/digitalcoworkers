# EntClaw — Enterprise AI Assistant Platform

An enterprise-oriented, multi-channel AI assistant for IT helpdesk operations. This monorepo contains the active gateway and agent-runtime services, a supported React web portal, shared packages, and a second UI prototype app.

## Features

- **Multi-channel surface area**: Slack, Teams, Email, Gmail, and Web Portal adapters exist in source
- **AI agents**: triage, resolver, and escalation agents in the runtime
- **Knowledge tools**: shared types, KB search tool, runbook executor, and ITSM tool registry
- **Enterprise controls**: RBAC, audit logging, SLA engine, PII scanning, SIEM export services in source
- **Model flexibility**: Azure OpenAI, Bedrock, Ollama, vLLM, and LM Studio providers

## Architecture

```text
Channel Adapters  ->  Gateway Service  ->  Agent Runtime
(Slack/Web active)   (Router, Session,    (Triage/Resolver/
                      Auth, NATS)          Escalation runtime)
                           |
                           v
               Azure OpenAI / Bedrock / Ollama / vLLM / LM Studio
               PostgreSQL (admin + KB backing)
               Redis (sessions)
```

## Workspace Layout

| Path | Description |
|------|-------------|
| `packages/types` | Shared TypeScript contracts |
| `packages/channel-sdk` | Channel adapter SDK and normalizers |
| `packages/db` | Prisma DB client, repositories, and shared env loading |
| `services/gateway` | Active HTTP/WebSocket gateway |
| `services/agent-runtime` | Active agent runtime |
| `apps/web-portal` | Main supported React/Vite portal |
| `apps/entclaw-web-portal` | Separate UI prototype app included in the workspace build |

## Prerequisites

- Node.js `>=22`
- `pnpm` `9.1.0`
- PostgreSQL running locally and reachable via `DATABASE_URL`
- Redis running at `redis://localhost:6379`
- NATS running at `nats://localhost:4222` with JetStream enabled

These instructions assume macOS with Homebrew because that is the environment verified in this repo. On Linux or Windows, install equivalent PostgreSQL, Redis, and NATS services and keep the same ports and connection strings.

## What Must Be Running

| Component | Default | Required For |
|------|------|------|
| PostgreSQL | `localhost:5432` | Admin routes, approvals, skills, connectors, model routing, KB metadata |
| Redis | `localhost:6379` | Active session storage |
| NATS with JetStream | `localhost:4222` | Gateway/runtime messaging |
| Gateway | `localhost:3000` | Portal API and WebSocket traffic |
| Agent Runtime | NATS subscriber | Chat responses, tool execution, approvals |
| Web Portal | `localhost:5173` | UI |

Dependency notes:

- The dashboard and most admin pages need `gateway + postgres + redis + nats`.
- Chat needs `gateway + agent-runtime + postgres + redis + nats`.
- The ingestion worker is optional for basic local UI use.
- The workspace packages are imported from built output, so on a fresh clone you should run `pnpm build` once before relying on `pnpm --filter ... dev`.

## Local Infra Setup

Install PostgreSQL, Redis, and NATS on macOS with Homebrew:

```bash
brew install postgresql@16 redis nats-server
```

Start PostgreSQL and Redis as background services:

```bash
brew services start postgresql@16
brew services start redis
```

If Homebrew says `Formula 'postgresql@16' is not installed`, run the install command first, then retry `brew services start postgresql@16`.
On Homebrew local installs, the default database role is usually your macOS username, not `postgres`, so set `DATABASE_URL` with your local username, for example `postgresql://your-local-user@localhost:5432/entclaw?schema=public`.

Create the local database once:

```bash
createdb entclaw
```

Enable the required PostgreSQL extension once:

```bash
psql -h localhost -d entclaw -c 'CREATE EXTENSION IF NOT EXISTS pgcrypto;'
```

`pgcrypto` is required because several raw SQL paths use `gen_random_uuid()`.

Start NATS with JetStream enabled:

```bash
nats-server -js
```

Keep that terminal open while developing. The gateway and agent runtime require JetStream, so starting plain `nats-server` without `-js` will fail during bootstrap.

Optional checks:

```bash
lsof -nP -iTCP:5432 -sTCP:LISTEN
lsof -nP -iTCP:6379 -sTCP:LISTEN
lsof -nP -iTCP:4222 -sTCP:LISTEN
psql -h localhost -d entclaw -c '\dx'
```

To stop the services later:

```bash
brew services stop postgresql@16
brew services stop redis
```

Stop the foreground NATS process with `Ctrl+C`.

## Database Role and Permissions

Recommended local setup:

- Use your local Homebrew PostgreSQL role, which is usually your macOS username.
- Create the database with that same user using `createdb entclaw`.
- Point `DATABASE_URL` at that role, for example `postgresql://your-local-user@localhost:5432/entclaw?schema=public`.

If you prefer a dedicated role instead of your macOS user, create it explicitly:

```sql
CREATE ROLE entclaw LOGIN PASSWORD 'change-me';
CREATE DATABASE entclaw OWNER entclaw;
```

Then connect to the new database and grant the schema-level privileges the app needs:

```sql
GRANT ALL ON SCHEMA public TO entclaw;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO entclaw;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO entclaw;
CREATE EXTENSION IF NOT EXISTS pgcrypto;
```

Use this connection string if you choose the dedicated role path:

```bash
DATABASE_URL=postgresql://entclaw:change-me@localhost:5432/entclaw?schema=public
```

## Quick Start

```bash
# Install all workspace dependencies
pnpm install

# Copy local environment files
cp services/gateway/.env.example services/gateway/.env
cp services/agent-runtime/.env.example services/agent-runtime/.env
cp apps/web-portal/.env.example apps/web-portal/.env

# Update DATABASE_URL in the copied service .env files so `your-local-user` matches your macOS/Homebrew Postgres role
# Example:
# DATABASE_URL=postgresql://your-local-user@localhost:5432/entclaw?schema=public

# Optional but useful for local UI work: bypass SSO in the portal
# Set VITE_DISABLE_AUTH=true in apps/web-portal/.env

# Apply the Prisma schema to your local database on first setup
pnpm db:push

# Build the monorepo
pnpm build
```

## Run Locally

Start each active service in a separate terminal:

```bash
nats-server -js
brew services start postgresql@16
brew services start redis
pnpm --filter @entclaw/gateway dev
pnpm --filter @entclaw/agent-runtime dev
pnpm --filter @entclaw/web-portal dev
```

Recommended startup order:

1. `nats-server -js`
2. `brew services start postgresql@16`
3. `brew services start redis`
4. `pnpm db:push`
5. `pnpm build`
6. `pnpm --filter @entclaw/gateway dev`
7. `pnpm --filter @entclaw/agent-runtime dev`
8. `pnpm --filter @entclaw/web-portal dev`

If you change code in `packages/db`, `packages/types`, or `packages/channel-sdk`, rebuild before restarting services:

```bash
pnpm build
```

Default local ports:

- Gateway API: `http://localhost:3000`
- Gateway health endpoint: `http://localhost:3001/health`
- Web portal: `http://localhost:5173`

Optional prototype app:

```bash
pnpm --filter react_repo dev
```

## Database Commands

Use `pnpm db:push` for first-time local setup. This repo currently ships `schema.prisma` but does not include a committed `prisma/migrations` history yet, so `db:push` is the quickest way to create the required tables locally.

```bash
pnpm db:push
```

Use `pnpm db:migrate` when you are actively changing the Prisma schema and want to create a new migration during development.

```bash
pnpm db:migrate
```

Use `pnpm db:studio` to inspect local data in Prisma Studio.

```bash
pnpm db:studio
```

Local DB notes:

- `pnpm db:push` is the right command for a fresh machine.
- `pnpm db:migrate` is for schema authors, not first-time setup.
- The approval path now auto-bootstraps a minimal `default` tenant, `dev-user`, and matching Postgres session row the first time an approval-gated tool runs in local dev.

## Environment Variables

### Gateway

| Variable | Description |
|----------|-------------|
| `PORT` | Gateway HTTP port |
| `HEALTH_PORT` | Health server port |
| `REDIS_URL` | Redis connection string |
| `DATABASE_URL` | PostgreSQL connection string for admin, approvals, and KB data. Local Homebrew default: `postgresql://your-local-user@localhost:5432/entclaw?schema=public` |
| `NATS_SERVERS` | NATS server list |
| `AUTH_ISSUER_URL` | OIDC issuer URL |
| `AUTH_AUDIENCE` | OIDC audience |
| `CORS_ORIGINS` | Comma-separated frontend origins |
| `SLACK_ENABLED` | Enable Slack adapter bootstrap |
| `SLACK_BOT_TOKEN` | Slack bot token |
| `SLACK_APP_ID` | Slack app ID |
| `SLACK_SIGNING_SECRET` | Slack signing secret |
| `AUTH_CLIENT_ID` | Optional Azure AD app client ID for real SSO |
| `AUTH_CLIENT_SECRET` | Optional Azure AD app client secret for real SSO |
| `AUTH_SCOPE` | Optional OAuth scope override |
| `AUTH_CALLBACK_URL` | OAuth callback URL for the gateway |
| `PORTAL_AUTH_CALLBACK_URL` | Portal callback URL after auth |
| `DEV_BYPASS_ROLE` | Non-production role used for `dev-token` and local POST login. One of `platform_admin`, `tenant_admin`, `it_admin`, `it_agent`, `end_user`. |

### Agent Runtime

| Variable | Description |
|----------|-------------|
| `NATS_SERVERS` | NATS server list |
| `DATABASE_URL` | PostgreSQL connection string for model routing, approvals, and skills. Local Homebrew default: `postgresql://your-local-user@localhost:5432/entclaw?schema=public` |
| `LLM_PROVIDER` | `azure-openai`, `bedrock`, `ollama`, `vllm`, or `lmstudio` |
| `AZURE_OPENAI_ENDPOINT` | Azure OpenAI endpoint |
| `AZURE_OPENAI_DEPLOYMENT` | Azure OpenAI deployment name |
| `AZURE_OPENAI_KEY` | Azure OpenAI API key |
| `AWS_REGION` | Bedrock region |
| `OLLAMA_BASE_URL` | Ollama base URL |
| `VLLM_BASE_URL` | vLLM OpenAI-compatible base URL |
| `VLLM_MODEL` | vLLM model name |
| `LMSTUDIO_BASE_URL` | LM Studio OpenAI-compatible base URL, usually `http://localhost:1234` |
| `LMSTUDIO_MODEL` | LM Studio model identifier to send in chat-completions requests |
| `REDIS_URL` | Optional Redis URL override for runbook/session-adjacent paths |

### Web Portal

| Variable | Description |
|----------|-------------|
| `VITE_API_URL` | Optional API base URL override |
| `VITE_WS_URL` | Optional WebSocket base URL override |
| `VITE_DISABLE_AUTH` | Set to `true` in local development to bypass the portal login gate |
| `VITE_DEV_BYPASS_ROLE` | Portal-side role for the development auth bypass. Keep this aligned with gateway `DEV_BYPASS_ROLE`. |

## Minimal Local Env

For the smallest working local setup, these are the only values you normally need to change:

`services/gateway/.env`

```bash
NODE_ENV=development
PORT=3000
HEALTH_PORT=3001
REDIS_URL=redis://localhost:6379
DATABASE_URL=postgresql://your-local-user@localhost:5432/entclaw?schema=public
NATS_SERVERS=nats://localhost:4222
AUTH_ISSUER_URL=https://login.microsoftonline.com/your-tenant-id/v2.0
AUTH_AUDIENCE=api://entclaw
DEV_BYPASS_ROLE=platform_admin
LOG_LEVEL=info
```

`services/agent-runtime/.env`

```bash
NODE_ENV=development
NATS_SERVERS=nats://localhost:4222
DATABASE_URL=postgresql://your-local-user@localhost:5432/entclaw?schema=public
LLM_PROVIDER=azure-openai
AZURE_OPENAI_ENDPOINT=https://your-resource.openai.azure.com/
AZURE_OPENAI_DEPLOYMENT=gpt-4o
AZURE_OPENAI_KEY=your-key
LOG_LEVEL=info
```

`apps/web-portal/.env`

```bash
VITE_API_URL=
VITE_WS_URL=
VITE_DISABLE_AUTH=true
VITE_DEV_BYPASS_ROLE=platform_admin
```

If you do not want real Azure AD login during local development, keep `VITE_DISABLE_AUTH=true`.
If you want to simulate a lower-privilege role, set both `services/gateway/.env` `DEV_BYPASS_ROLE` and `apps/web-portal/.env` `VITE_DEV_BYPASS_ROLE` to the same value and restart both apps.

## Troubleshooting

Common local failures and fixes:

- `http proxy error ... ECONNREFUSED` in the portal:
  The gateway is not running or `VITE_API_URL` points at the wrong port. Start the gateway and runtime again.
- `NatsError: CONNECTION_REFUSED`:
  Start NATS on `4222`.
- `NatsError: 503`:
  NATS is running without JetStream. Use `nats-server -js`, not plain `nats-server`.
- `DATABASE_URL is not set`:
  Copy the service `.env` files and set `DATABASE_URL` explicitly.
- `User was denied access on the database entclaw.public`:
  `DATABASE_URL` is using the wrong PostgreSQL role. Use your local Homebrew user or a dedicated role that owns the DB.
- `prisma: command not found`:
  Use the repo root commands `pnpm db:push`, `pnpm db:migrate`, and `pnpm db:studio`.
- `type "vector" does not exist`:
  Run the current local schema with `pnpm db:push`. The repo now uses a PostgreSQL-compatible embedding representation for local dev, so pgvector is not required to boot the app.
- `approval_requests ... violates foreign key constraint`:
  Make sure you are on the latest code, run `pnpm db:push`, rebuild with `pnpm build`, and restart gateway/runtime.
- Changes in `packages/db`, `packages/types`, or `packages/channel-sdk` do not show up in services:
  Run `pnpm build` again before restarting the service dev processes.

Quick health checks:

```bash
curl http://localhost:3001/health
psql -h localhost -d entclaw -c '\dt'
brew services list | grep -E 'postgresql|redis'
```

## Phase Status

Review date: April 2, 2026.

Not all phase tasks are currently deployed through the active startup path.

| Phase | Status | What is actually wired today |
|------|--------|-------------------------------|
| Phase 1: Foundation | `Done` | Gateway bootstrap, Redis-backed sessions, NATS bus, Slack bootstrap, and the web portal API surface build and start. |
| Phase 2: AI Core | `Partial` | Triage, resolver, and escalation agents run through `AgentOrchestrator`, but the standalone `ReActLoop` is present in source and not the active runtime entrypoint. |
| Phase 3: Channels | `Partial` | Teams, Email, Gmail, and ITSM code exists in source, but only Slack is bootstrapped by `services/gateway/src/index.ts`. |
| Phase 4: Enterprise | `Partial` | RBAC and audit logging are active on the current message path; PII, SIEM, SLA, survey, and related services exist in source but are not started by the gateway bootstrap. |
| Phase 5: Advanced | `Partial` | Bedrock and Ollama providers exist, and proactive-monitoring code exists in source, but proactive flows are not started from the runtime entrypoint. |

## Current Gaps

- The repository now builds cleanly, but several phase files are still source-only and not counted as deployed.
- `apps/web-portal` builds and runs, but some backend auth/admin flows are still skeletal and need fuller API wiring for a complete production experience.
- PostgreSQL-backed admin and knowledge features are active now, so local development needs a working `DATABASE_URL`.

## Build Verification

The full workspace build was verified successfully with:

```bash
pnpm build
```
