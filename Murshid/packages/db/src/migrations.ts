/**
 * The newest migration this build expects. The readiness probe fails while the database is behind
 * it, and accepts a database that is ahead (a rolling upgrade has migrated it for the next
 * version, so migrations must not break the version before them). `migrations.test.ts` keeps it
 * in step with prisma/migrations.
 */
export const EXPECTED_MIGRATION = "20261223000001_setup_wizard";
