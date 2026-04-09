FROM node:22-bookworm-slim AS builder

WORKDIR /app

RUN corepack enable

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml turbo.json ./
COPY packages ./packages
COPY services ./services
COPY apps ./apps

RUN pnpm install --frozen-lockfile
RUN pnpm --filter @entclaw/web-portal build

FROM nginx:1.27-alpine

COPY apps/web-portal/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=builder /app/apps/web-portal/dist /usr/share/nginx/html

EXPOSE 80

CMD ["nginx", "-g", "daemon off;"]

