FROM node:22-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --legacy-peer-deps

# Production-only dependency install, kept as a separate stage from `deps` (which
# includes devDependencies needed to run `next build` below) so the runner image
# never ships vitest/eslint/typescript/drizzle-kit/jsdom etc. (spec §7: build
# tooling and source don't ship in the runtime image).
FROM node:22-slim AS deps-prod
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --legacy-peer-deps

FROM node:22-slim AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# Next.js's build-time page-data collection imports every route module, which
# transitively imports src/db/client.ts — it throws if DATABASE_URL is unset,
# even though no query actually runs at build time (the postgres client
# connects lazily on first query). This placeholder only needs to be a
# syntactically valid connection string; it is never connected to during the
# build and is not present in the final runner image.
ENV DATABASE_URL=postgres://build:build@127.0.0.1:5432/build_placeholder
RUN npm run build

FROM node:22-slim AS runner
WORKDIR /app
ENV NODE_ENV=production
RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl \
  && rm -rf /var/lib/apt/lists/* \
  && addgroup --system --gid 1001 appgroup \
  && adduser --system --uid 1001 --ingroup appgroup appuser

COPY --chown=appuser:appgroup --from=builder /app/public ./public
COPY --chown=appuser:appgroup --from=builder /app/.next ./.next
COPY --chown=appuser:appgroup --from=deps-prod /app/node_modules ./node_modules
COPY --chown=appuser:appgroup --from=builder /app/package.json ./package.json
COPY --chown=appuser:appgroup --from=builder /app/server.ts ./server.ts
COPY --chown=appuser:appgroup --from=builder /app/drizzle ./drizzle
COPY --chown=appuser:appgroup --from=builder /app/src/db ./src/db
COPY --chown=appuser:appgroup --from=builder /app/src/lib ./src/lib
COPY --chown=appuser:appgroup --chmod=755 docker/entrypoint.sh ./entrypoint.sh

RUN mkdir -p ./certs ./attachments && chown -R appuser:appgroup ./certs ./attachments

USER appuser
EXPOSE 3443
ENTRYPOINT ["./entrypoint.sh"]
