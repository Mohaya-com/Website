-- AlterTable
ALTER TABLE "app"."assessment_answer" ADD COLUMN     "answer_type" TEXT NOT NULL DEFAULT 'yes_partial_no',
ADD COLUMN     "criterion_code" TEXT,
ADD COLUMN     "evidence_hint" JSONB,
ADD COLUMN     "level" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "note" TEXT,
ADD COLUMN     "sort_order" INTEGER NOT NULL DEFAULT 0,
ALTER COLUMN "answer" SET DEFAULT '';
