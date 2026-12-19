/**
 * The newest migration this build expects. The readiness probe fails until the database has
 * applied it; `migrations.test.ts` keeps it in step with prisma/migrations.
 */
export const EXPECTED_MIGRATION = "20261219000002_assessment_answer_details";
