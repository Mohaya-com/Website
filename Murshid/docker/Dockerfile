# Murshid application image. One image, three commands:
#   pnpm start:web      Next.js UI + API on port 3100
#   pnpm start:worker   BullMQ worker and schedulers
#   pnpm db:migrate     release job (runs as the database owner role)
# Build from the Murshid folder:  docker build -f docker/Dockerfile -t murshid .

FROM node:22-slim AS base
RUN corepack enable && corepack prepare pnpm@10.28.0 --activate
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
RUN pnpm install --frozen-lockfile
COPY . .
RUN pnpm --filter @murshid/db generate && pnpm build

FROM base AS runtime
ENV NODE_ENV=production
COPY --from=build /app /app
RUN chown -R node:node /app
USER node
EXPOSE 3100
CMD ["pnpm", "start:web"]
