FROM node:24-alpine@sha256:e67514e5d0f6c46656005e1b693b2ec9d52e80b641307de684d4a015ba7a4eaf AS node-runtime

FROM node-runtime AS build

WORKDIR /app

RUN corepack enable && corepack prepare pnpm@11.25.0 --activate

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile

COPY tsconfig.json ./
COPY src ./src
RUN pnpm build && pnpm prune --prod

FROM alpine:3.24@sha256:28bd5fe8b56d1bd048e5babf5b10710ebe0bae67db86916198a6eec434943f8b

RUN apk add --no-cache \
      ca-certificates=20261020-r0 \
      libcrypto3=3.5.9-r1 \
      libgcc=15.2.0-r5 \
      libssl3=3.5.9-r1 \
      libstdc++=15.2.0-r5 \
    && addgroup -g 1000 -S node \
    && adduser -u 1000 -S -G node -h /home/node -s /sbin/nologin node

ENV NODE_ENV=production
WORKDIR /app

LABEL org.opencontainers.image.source="https://github.com/andr-canandr/renpho-mcp-server" \
      org.opencontainers.image.description="Hardened MCP server for Renpho smart scale data" \
      org.opencontainers.image.licenses="MIT"

COPY --from=node-runtime /usr/local/bin/node /usr/local/bin/node
COPY --from=build --chown=node:node /app/dist ./dist
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --chown=node:node package.json LICENSE ./

USER node

ENTRYPOINT ["node", "/app/dist/index.js"]
