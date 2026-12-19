/**
 * The newest migration this build expects. The readiness probe fails until the database has
 * applied it; `migrations.test.ts` keeps it in step with prisma/migrations.
 */
export const EXPECTED_MIGRATION = "20261218000005_verification_text_id";
