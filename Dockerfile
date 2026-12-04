
# ---- 1. Build the web app (Svelte + PWA), precompressed with brotli/gzip ----
FROM node:24-alpine AS web
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY web ./web
COPY scripts ./scripts
RUN npm run build

# ---- 2. Production dependencies only (pure JS, no native builds) ----
FROM node:24-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund

# ---- 3. Runtime ----
FROM node:24-alpine
LABEL org.opencontainers.image.title="Brain Audio" \
      org.opencontainers.image.description="Self-hosted lossless music player: groups, playlists, ratings, tags, PWA" \
      org.opencontainers.image.licenses="Apache-2.0"

# The runtime only needs `node`: drop the bundled package managers (npm, npx, corepack, yarn) so
# their dependency trees cannot add vulnerabilities to the image.
RUN apk upgrade --no-cache && apk add --no-cache tzdata \
 && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack /opt/yarn-* \
      /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /usr/local/bin/yarn /usr/local/bin/yarnpkg

ENV NODE_ENV=production \
    PORT=3000 \
    MUSIC_DIR=/music \
    CONFIG_DIR=/config \
    CACHE_DIR=/cache \
    WEB_DIR=/app/dist/web

WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY --from=web /app/dist/web ./dist/web
COPY package.json ./
COPY server ./server

RUN mkdir -p /music /config /cache && chown node:node /config /cache

USER node
EXPOSE 3000
VOLUME ["/config", "/cache"]

HEALTHCHECK --interval=30s --timeout=3s --start-period=10s --retries=3 \
  CMD wget -qO- "http://127.0.0.1:${PORT}/api/health" >/dev/null || exit 1

# Node 24 runs the TypeScript server directly (type stripping) — no compile step, fast start.
CMD ["node", "--disable-warning=ExperimentalWarning", "server/index.ts"]
