# صورة معيار للنشر (Render أو أي خادم Docker): تبني الواجهة، ثم تشغّل الخادم الذي يقدّمها مع واجهة البرمجة على PORT.
# من مجلد Gold:  docker build -t meyar .  ثم  docker run -p 10000:10000 meyar

FROM node:22-slim AS build
RUN corepack enable && corepack prepare pnpm@10.28.0 --activate
WORKDIR /app
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml .npmrc tsconfig.base.json ./
COPY packages/core/package.json packages/core/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN pnpm install --frozen-lockfile --filter @meyar/web...
COPY packages/core ./packages/core
COPY apps/web ./apps/web
RUN pnpm --filter @meyar/web build

FROM node:22-slim
RUN corepack enable && corepack prepare pnpm@10.28.0 --activate
WORKDIR /app
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml .npmrc tsconfig.base.json ./
COPY packages/core/package.json packages/core/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
# الخادم وحده بتبعيات التشغيل (tsx يشغّل TypeScript مباشرة)
RUN pnpm install --frozen-lockfile --prod --filter @meyar/api... && pnpm store prune
COPY packages/core ./packages/core
COPY apps/api ./apps/api
COPY config ./config
COPY --from=build /app/apps/web/dist ./apps/web/dist
# قاعدة PGlite جاهزة داخل الصورة (تُستخدم حين لا يُضبط DATABASE_URL): إنشاؤها عند التشغيل يتجاوز ذاكرة الخطة المجانية.
RUN cd apps/api && DATABASE_URL= node --import tsx src/db/migrate.ts && chown -R node:node /app

ENV NODE_ENV=production HOST=0.0.0.0 PORT=10000 DATA_MODE=live
USER node
WORKDIR /app/apps/api
EXPOSE 10000
CMD ["node", "--import", "tsx", "src/main.ts"]
