# syntax=docker/dockerfile:1.7
# Production images (F-046). One file, one target per app:
#   docker build --target api     -t trading-sass-api .
#   docker build --target worker  -t trading-sass-worker .
#   docker build --target web     -t trading-sass-web --build-arg NEXT_PUBLIC_API_URL=https://api.example.com/api/v1 .
#   docker build --target migrate -t trading-sass-migrate .   (prisma migrate deploy, one-off)

ARG NODE_VERSION=22

FROM node:${NODE_VERSION}-bookworm-slim AS base
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH CI=true NEXT_TELEMETRY_DISABLED=1 TURBO_TELEMETRY_DISABLED=1
RUN corepack enable
WORKDIR /repo
# Behind a TLS-inspecting proxy, pass its CA: --secret id=ca,src=ca.crt (optional).
ENV NODE_EXTRA_CA_CERTS=/run/secrets/ca

# ---- build: install everything, generate Prisma client, build all apps ----
FROM base AS build
COPY . .
# argon2 ships prebuilt binaries for linux x64/arm64 (glibc), so no compiler is needed.
RUN --mount=type=secret,id=ca,required=false --mount=type=cache,id=pnpm,target=/pnpm/store \
  pnpm install --frozen-lockfile
ARG NEXT_PUBLIC_API_URL=http://localhost:4000/api/v1
ENV NEXT_PUBLIC_API_URL=${NEXT_PUBLIC_API_URL}
RUN --mount=type=secret,id=ca,required=false pnpm turbo run build --filter=@app/api --filter=@app/worker --filter=@app/web
# Self-contained production trees for the Node services.
RUN --mount=type=secret,id=ca,required=false --mount=type=cache,id=pnpm,target=/pnpm/store \
  pnpm --filter @app/api --prod deploy --legacy /out/api \
  && pnpm --filter @app/worker --prod deploy --legacy /out/worker \
  && pnpm --filter @app/database deploy --legacy /out/database \
  && cp -r packages/database/prisma.config.ts packages/database/src /out/database/

# ---- runtime base: non-root user, no build tools. Run with an init process
# (`init: true` in Compose) so signals reach Node and zombies are reaped. ----
FROM node:${NODE_VERSION}-bookworm-slim AS runtime
ENV NODE_ENV=production TZ=UTC
WORKDIR /app
USER node

FROM runtime AS api
COPY --from=build --chown=node:node /out/api /app
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.API_PORT||4000)+'/api/v1/health/live').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/server.js"]

FROM runtime AS worker
COPY --from=build --chown=node:node /out/worker /app
CMD ["node", "dist/main.js"]

FROM runtime AS web
ENV PORT=3000 HOSTNAME=0.0.0.0
COPY --from=build --chown=node:node /repo/apps/web/.next/standalone /app
COPY --from=build --chown=node:node /repo/apps/web/.next/static /app/apps/web/.next/static
COPY --from=build --chown=node:node /repo/apps/web/public /app/apps/web/public
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/login').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "apps/web/server.js"]

# One-off: apply pending migrations (never `migrate reset`). First install
# only, seed with: docker compose run --rm migrate prisma db seed
FROM runtime AS migrate
ENV PATH=/app/node_modules/.bin:$PATH
COPY --from=build --chown=node:node /out/database /app
CMD ["prisma", "migrate", "deploy"]
