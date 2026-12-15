# syntax=docker/dockerfile:1

FROM oven/bun:1.4.4-alpine AS bun

# Build on the same Node image the app runs on, with Bun only installing
# packages. Nitro traces the server's dependencies into .output using the
# build runtime's module resolution: under Bun, `undici` and `ws` count as
# built-in modules, so a dependency needing either (jsdom needs undici) is
# left out of .output and fails on Node with "Cannot find module". The
# runtime image also keeps native modules built for the runtime's libc
FROM node:22-alpine AS base
COPY --from=bun /usr/local/bin/bun /usr/local/bin/bun
WORKDIR /app

# Build
FROM base AS builder
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile
COPY . .
# The built commit becomes the build id (thornberry appBuildId), so a tab
# left open across a deploy can tell it is behind
ARG GIT_SHA=unknown
# Run Vite with Node, never Bun, for the reason above
RUN node node_modules/vite/bin/vite.js build

# TODO: Switch back to Bun runtime once module resolution is fixed
# Bun doesn't properly resolve externalized Nitro packages (srvx, react-dom/server)
FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production

# Nitro bundles production deps into .output/server/node_modules.
COPY --from=builder /app/.output ./.output

EXPOSE 3000
# Raise the max HTTP header size to tolerate large many-workspace auth cookies (431 guard)
CMD ["node", "--max-http-header-size=65536", ".output/server/index.mjs"]
