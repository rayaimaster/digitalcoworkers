FROM node:22-bookworm-slim

WORKDIR /app

RUN corepack enable

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml turbo.json ./
COPY packages ./packages
COPY services ./services
COPY apps ./apps

RUN pnpm install --frozen-lockfile
RUN pnpm --filter @entclaw/db generate
RUN pnpm --filter @entclaw/gateway build

EXPOSE 8080 8081

CMD ["pnpm", "--filter", "@entclaw/gateway", "start"]

