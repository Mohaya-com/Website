/**
 * Module boundaries (docs/ARCHITECTURE.md §4). Run with `pnpm lint`.
 * @type {import('dependency-cruiser').IConfiguration}
 */
module.exports = {
  forbidden: [
    {
      name: "not-to-unresolvable",
      severity: "error",
      comment: "Every import must resolve; an undeclared workspace dependency is a boundary violation too.",
      from: {},
      to: { couldNotResolve: true, pathNot: ["\\.css$"] },
    },
    {
      name: "no-circular",
      severity: "error",
      comment: "Circular imports hide coupling between modules.",
      from: {},
      to: { circular: true },
    },
    {
      name: "shared-is-a-leaf",
      severity: "error",
      comment: "packages/shared holds types, schemas and pure logic usable on the client and the server.",
      from: { path: "^packages/shared/" },
      to: { path: ["^packages/(db|core|ui|ai|integrations)/", "^apps/"] },
    },
    {
      name: "integrations-are-adapters",
      severity: "error",
      comment:
        "packages/integrations wraps outside systems (SMTP, Teams, object storage, calendars). It holds no business rules and never reads the database; core decides what to send.",
      from: { path: "^packages/integrations/" },
      to: { path: ["^packages/(db|core|ui|ai)/", "^apps/", "node_modules/(next|react|react-dom|bullmq|@prisma)/"] },
    },
    {
      name: "only-core-calls-integrations",
      severity: "error",
      comment: "Apps send email, store files and post to Teams through core services, which check permissions and record deliveries.",
      from: { path: "^apps/" },
      to: { path: ["^packages/integrations/"] },
    },
    {
      name: "ai-is-provider-only",
      severity: "error",
      comment:
        "packages/ai talks to model providers and nothing else: no database, no domain services, no UI. core decides what to send and records it.",
      from: { path: "^packages/ai/" },
      to: { path: ["^packages/(db|core|ui)/", "^apps/", "node_modules/(next|react|react-dom|bullmq|@prisma)/"] },
    },
    {
      name: "only-core-calls-ai",
      severity: "error",
      comment: "Apps reach the model through core services, which log every call (AiInteraction) and apply redaction.",
      from: { path: "^apps/" },
      to: { path: ["^packages/ai/src/(?!prompts/).+"] },
    },
    {
      name: "db-below-core",
      severity: "error",
      from: { path: "^packages/db/" },
      to: { path: ["^packages/(core|ui)/", "^apps/"] },
    },
    {
      name: "ui-is-presentational",
      severity: "error",
      comment: "UI components get data through props; they never reach the database or domain services.",
      from: { path: "^packages/ui/" },
      to: { path: ["^packages/(db|core)/", "^apps/"] },
    },
    {
      name: "core-is-framework-free",
      severity: "error",
      comment: "Domain modules don't import Next.js, React, BullMQ or the UI; apps adapt them.",
      from: { path: "^packages/core/" },
      to: { path: ["^packages/ui/", "^apps/", "node_modules/(next|react|react-dom|bullmq)/"] },
    },
    {
      name: "core-module-internals",
      severity: "error",
      comment: "A domain module is used through its index.ts only.",
      from: { path: "^packages/core/src/([^/]+)/" },
      to: {
        path: "^packages/core/src/[^/]+/",
        pathNot: ["^packages/core/src/$1/", "^packages/core/src/[^/]+/index\\.ts$"],
      },
    },
    {
      name: "generated-client-in-db-only",
      severity: "error",
      comment: "Import Prisma types from @murshid/db, not from the generated client.",
      from: { pathNot: "^packages/db/" },
      to: { path: "^packages/db/src/generated/" },
    },
    {
      name: "apps-are-independent",
      severity: "error",
      from: { path: "^apps/(web|worker)/" },
      to: { path: "^apps/", pathNot: "^apps/$1/" },
    },
    {
      name: "no-test-imports-in-runtime-code",
      severity: "error",
      from: { pathNot: ["\\.test\\.ts$", "^e2e/", "^scripts/", "^packages/core/src/testing/"] },
      to: { path: ["\\.test\\.ts$", "^packages/db/src/testing\\.ts$", "^packages/core/src/testing/"] },
    },
  ],
  options: {
    doNotFollow: { path: "node_modules" },
    exclude: { path: ["node_modules", "\\.next/", "src/generated/", "test-results/", "next-env\\.d\\.ts$"] },
    tsPreCompilationDeps: true,
    tsConfig: { fileName: "tsconfig.depcruise.json" },
    combinedDependencies: true,
    enhancedResolveOptions: {
      exportsFields: ["exports"],
      conditionNames: ["import", "require", "node", "default", "types"],
      extensions: [".ts", ".tsx", ".js", ".mjs", ".json"],
    },
  },
};
