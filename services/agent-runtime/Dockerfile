FROM node:22-bookworm-slim

WORKDIR /app

RUN corepack enable

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml turbo.json ./
COPY packages ./packages
COPY services ./services
COPY apps ./apps

RUN pnpm install --frozen-lockfile
RUN pnpm --filter @entclaw/db generate
RUN pnpm --filter @entclaw/agent-runtime build

EXPOSE 8090

CMD ["pnpm", "--filter", "@entclaw/agent-runtime", "start"]

