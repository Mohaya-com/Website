# Murshid application image: one image, three processes. The Helm chart (deploy/helm/murshid) and
# docker compose choose one with the command and working directory:
#
#   web      /app/apps/web      node node_modules/next/dist/bin/next start --port 3100 --hostname 0.0.0.0
#   worker   /app/apps/worker   node --import tsx src/main.ts
#   migrate  /app/packages/db   node --import tsx src/migrate.ts      (release job, owner role)
#   provision /app/packages/core node --import tsx src/setup/cli.ts …  (first tenant; docs/ops/INSTALL.md)
#
# The default command runs web.
#
# Build from the Murshid folder:
#   docker build -f docker/Dockerfile -t murshid:<version> .
#   --build-arg WITH_PDF=false    leaves out Chromium: no PDF reports or evidence-package PDFs
#
# The image holds no configuration or secrets: everything comes from the environment
# (.env.example lists it). It runs as the unprivileged `node` user (uid 1000) and its code is
# owned by root, so it works with a read-only root filesystem. Mount writable directories at /tmp
# and /app/apps/web/.next/cache, and at /app/.data only for STORAGE_DRIVER=fs.

ARG NODE_IMAGE=node:22-bookworm-slim

FROM ${NODE_IMAGE} AS base
# pnpm and Prisma's CLI would otherwise download or phone home at runtime.
ENV COREPACK_HOME=/opt/corepack \
    CHECKPOINT_DISABLE=1 \
    NEXT_TELEMETRY_DISABLED=1
RUN corepack enable && corepack prepare pnpm@10.28.0 --activate && chmod -R a+rX /opt/corepack
WORKDIR /app

FROM base AS build
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml .npmrc tsconfig.base.json ./
COPY apps/web/package.json apps/web/
COPY apps/worker/package.json apps/worker/
COPY packages/shared/package.json packages/shared/
COPY packages/db/package.json packages/db/prisma.config.ts packages/db/
COPY packages/db/prisma packages/db/prisma
COPY packages/db/src/urls.ts packages/db/src/
COPY packages/core/package.json packages/core/
COPY packages/ui/package.json packages/ui/
COPY packages/ai/package.json packages/ai/
COPY packages/integrations/package.json packages/integrations/
RUN pnpm install --frozen-lockfile
COPY . .
RUN pnpm --filter @murshid/db generate && pnpm build && rm -rf apps/web/.next/cache
# Reinstall production dependencies only, from the local store: no build or test tooling
# (TypeScript, Playwright Test, ESLint, Vitest, type packages) in the image.
RUN rm -rf node_modules apps/*/node_modules packages/*/node_modules \
 && CI=true pnpm install --prod --frozen-lockfile --offline

FROM base AS runtime
ARG WITH_PDF=true
ENV NODE_ENV=production \
    PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers \
    HOME=/tmp
# tini reaps Chromium's child processes and forwards signals to Node.
RUN apt-get update \
 && apt-get install -y --no-install-recommends tini ca-certificates \
 && rm -rf /var/lib/apt/lists/*
COPY --from=build /app /app
# Chromium for PDFs, the version playwright-core expects, with Arabic fonts. Murshid finds it at
# /usr/local/bin/murshid-chromium (PDF_CHROMIUM_PATH).
RUN if [ "$WITH_PDF" = "true" ]; then \
      cd /app/packages/integrations \
      && node node_modules/playwright-core/cli.js install --with-deps chromium-headless-shell \
      && apt-get update \
      && apt-get install -y --no-install-recommends fonts-noto-core \
      && rm -rf /var/lib/apt/lists/* \
      && shell="$(find /opt/pw-browsers -type f \( -name headless_shell -o -name chrome-headless-shell \) | head -n 1)" \
      && test -n "$shell" \
      && ln -s "$shell" /usr/local/bin/murshid-chromium \
      && chmod -R a+rX /opt/pw-browsers; \
    fi \
 && mkdir -p /app/apps/web/.next/cache /app/.data \
 && chown node:node /app/apps/web/.next/cache /app/.data
USER node
WORKDIR /app/apps/web
EXPOSE 3100
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["node", "node_modules/next/dist/bin/next", "start", "--port", "3100", "--hostname", "0.0.0.0"]
