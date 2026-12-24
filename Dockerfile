# ── Stage 1: Build Svelte frontend ──────────────────────────────────────────
FROM --platform=$BUILDPLATFORM node:24-alpine AS build
WORKDIR /app
COPY package*.json ./
# scripts/postinstall.cjs is referenced by the "postinstall" npm hook, so it
# must exist before npm install runs. Copy it explicitly here so we don't
# bust the rest of the source-code Docker layer cache on every change.
COPY scripts/ ./scripts/
RUN npm install
COPY . .
RUN npm run build

# ── Stage 2: Server dependencies ────────────────────────────────────────────
# better-sqlite3 and the other native modules build from source when no
# prebuilt binary fits the platform, which needs python3 and a compiler. The
# recipe-scrapers Python lib (the "Enhanced" URL import tier, 300+
# site-specific extractors) installs here too, under /pyroot with the same
# /usr/local paths it has in the server image. Only the results move on:
# the server image gets no compiler (about 250 MB), no pip and no download
# caches. Same base as the server image, so the native modules and the Python
# version match. --break-system-packages: Debian marks the system Python as
# externally managed.
FROM node:24-slim AS deps
RUN apt-get update \
 && apt-get install -y --no-install-recommends python3 python3-pip build-essential \
 && pip3 install --no-cache-dir --break-system-packages --root /pyroot 'recipe-scrapers>=14.0.0' \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY server/package*.json ./
RUN npm install --omit=dev \
 && npm cache clean --force

# ── Stage 3: Express server + static frontend ────────────────────────────────
# node:24 follows the newest Node 24 LTS release, so every image build picks up
# its security fixes without a Dockerfile change (24.22.1 or later carries the
# CVE-2026-111497 fix, nutritrace#302).
# Debian-slim, not Alpine: the local Open Food Facts mirror (OFF_LOCAL_DB)
# runs on DuckDB, whose @duckdb/node-bindings-linux-* libraries are linked
# against glibc and don't load on musl ("Error loading shared library
# ld-linux-*.so.2"). DuckDB ships no musl build, so the image needs glibc,
# as NutriTrace's does. npm picks the right binding for amd64 and arm64.
FROM node:24-slim
# python3 runs the recipe-scrapers bridge (server/lib/recipe-scrapers-bridge.js);
# the lib itself comes from the deps stage.
RUN apt-get update \
 && apt-get install -y --no-install-recommends python3 \
 && rm -rf /var/lib/apt/lists/*
COPY --from=deps /pyroot/ /
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY server/docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
RUN chmod +x /usr/local/bin/docker-entrypoint.sh
COPY server/ .
COPY --from=build /app/dist ./dist
# The local Open Food Facts mirror ranks a country's own barcodes with the
# app's own table; its import climbs out of /app/lib to /src/lib.
COPY src/lib/gs1-country.js /src/lib/gs1-country.js
# Brands in Open Food Facts searches, shared with the app.
COPY src/lib/off-brands.js /src/lib/off-brands.js
# Also ship the root package.json so the server can read APP_VERSION
# from it at runtime. The `COPY server/package*.json ./` step above
# put the SERVER package.json at /app/package.json; overwriting it
# with the ROOT one here makes version-source.js report the correct
# client-facing version instead of the stale server-side one.
COPY --from=build /app/package.json ./package.json
# Bake the app version into the image so the in-app updates checker
# can report the running server version. CI can pass
# `--build-arg APP_VERSION=$(node -p 'require("./package.json").version')`.
# Falls back to reading /app/package.json at runtime.
ARG APP_VERSION=""
ENV TRACEAPPS_APP_VERSION=${APP_VERSION}
EXPOSE 3003
ENTRYPOINT ["/usr/local/bin/docker-entrypoint.sh"]
CMD ["node", "index.js"]
