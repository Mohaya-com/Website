-- CreateEnum
CREATE TYPE "app"."AiGrounding" AS ENUM ('knowledge_base', 'general', 'none');

-- CreateEnum
CREATE TYPE "app"."AiOutcome" AS ENUM ('ok', 'refused', 'invalid_output', 'error');

-- CreateEnum
CREATE TYPE "app"."AdvisorRole" AS ENUM ('user', 'assistant');

-- CreateEnum
CREATE TYPE "app"."LicenceStatus" AS ENUM ('public', 'licensed', 'summary_only', 'internal');

-- CreateEnum
CREATE TYPE "app"."IngestionStatus" AS ENUM ('pending', 'processing', 'ready', 'failed');

-- CreateEnum
CREATE TYPE "app"."ChunkKind" AS ENUM ('verbatim', 'summary');

-- CreateEnum
CREATE TYPE "app"."TagStatus" AS ENUM ('suggested', 'confirmed');

-- CreateEnum
CREATE TYPE "app"."AssessmentStatus" AS ENUM ('draft', 'in_progress', 'in_review', 'completed');

-- CreateEnum
CREATE TYPE "app"."ControlAssessmentStatus" AS ENUM ('open', 'suggested', 'confirmed');

-- CreateEnum
CREATE TYPE "app"."CriterionOutcome" AS ENUM ('met', 'partial', 'not_met');

-- CreateEnum
CREATE TYPE "app"."SnapshotScope" AS ENUM ('control', 'domain', 'framework', 'department', 'person');

-- CreateEnum
CREATE TYPE "app"."SnapshotSource" AS ENUM ('assessment', 'evidence', 'nightly', 'simulation');

-- CreateEnum
CREATE TYPE "app"."RoadmapStatus" AS ENUM ('draft', 'proposed', 'approved', 'active', 'superseded');

-- CreateEnum
CREATE TYPE "app"."ApprovalStatus" AS ENUM ('pending', 'approved', 'rejected', 'cancelled');

-- CreateEnum
CREATE TYPE "app"."ApprovalVerdict" AS ENUM ('approve', 'reject');

-- CreateTable
CREATE TABLE "app"."ai_interaction" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "membership_id" UUID,
    "feature" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "prompt_id" TEXT NOT NULL,
    "prompt_version" INTEGER NOT NULL,
    "input_hash" TEXT NOT NULL,
    "retrieved_chunk_ids" UUID[],
    "output" JSONB,
    "citations" JSONB,
    "grounding" "app"."AiGrounding" NOT NULL DEFAULT 'none',
    "redactions" INTEGER NOT NULL DEFAULT 0,
    "input_tokens" INTEGER,
    "output_tokens" INTEGER,
    "latency_ms" INTEGER NOT NULL,
    "outcome" "app"."AiOutcome" NOT NULL,
    "error" TEXT,
    "human_decision" TEXT,
    "decided_by_id" UUID,
    "decided_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_interaction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."advisor_conversation" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "membership_id" UUID NOT NULL,
    "framework_id" UUID,
    "control_id" UUID,
    "title" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "advisor_conversation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."advisor_message" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "conversation_id" UUID NOT NULL,
    "role" "app"."AdvisorRole" NOT NULL,
    "content" TEXT NOT NULL,
    "citations" JSONB,
    "grounding" "app"."AiGrounding",
    "ai_interaction_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "advisor_message_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."reference_source" (
    "id" UUID NOT NULL,
    "tenant_id" UUID,
    "code" TEXT NOT NULL,
    "title" JSONB NOT NULL,
    "publisher" JSONB,
    "licence" "app"."LicenceStatus" NOT NULL,
    "framework_codes" TEXT[],
    "url" TEXT,
    "note" TEXT,
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "reference_source_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."source_document" (
    "id" UUID NOT NULL,
    "tenant_id" UUID,
    "source_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "file_name" TEXT NOT NULL,
    "mime_type" TEXT NOT NULL,
    "language" TEXT NOT NULL,
    "sha256" TEXT NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "status" "app"."IngestionStatus" NOT NULL DEFAULT 'pending',
    "page_count" INTEGER,
    "chunk_count" INTEGER NOT NULL DEFAULT 0,
    "error" TEXT,
    "uploaded_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "source_document_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."knowledge_chunk" (
    "id" UUID NOT NULL,
    "tenant_id" UUID,
    "document_id" UUID NOT NULL,
    "source_id" UUID NOT NULL,
    "ordinal" INTEGER NOT NULL,
    "section_path" TEXT NOT NULL,
    "heading" TEXT,
    "content" TEXT NOT NULL,
    "kind" "app"."ChunkKind" NOT NULL,
    "language" TEXT NOT NULL,
    "page_start" INTEGER,
    "page_end" INTEGER,
    "framework_codes" TEXT[],
    "control_keys" TEXT[],
    "tag_status" "app"."TagStatus" NOT NULL DEFAULT 'suggested',
    "token_count" INTEGER NOT NULL,
    "search_text" TEXT NOT NULL,
    "tsv" tsvector,
    "embedding" vector(1024),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "knowledge_chunk_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."assessment" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "framework_id" UUID NOT NULL,
    "title" JSONB NOT NULL,
    "domain_codes" TEXT[],
    "period_start" DATE,
    "period_end" DATE,
    "lead_assessor_id" UUID,
    "status" "app"."AssessmentStatus" NOT NULL DEFAULT 'draft',
    "created_by_id" UUID,
    "completed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "assessment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."assessment_answer" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "assessment_id" UUID NOT NULL,
    "control_id" UUID NOT NULL,
    "question_key" TEXT NOT NULL,
    "question" JSONB NOT NULL,
    "answer" TEXT NOT NULL,
    "answered_by_id" UUID,
    "ai_interaction_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "assessment_answer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."control_assessment" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "assessment_id" UUID NOT NULL,
    "control_id" UUID NOT NULL,
    "status" "app"."ControlAssessmentStatus" NOT NULL DEFAULT 'open',
    "ai_suggested_level" INTEGER,
    "ai_rationale" JSONB,
    "ai_gaps" JSONB,
    "ai_source_chunk_ids" UUID[],
    "ai_interaction_id" UUID,
    "current_level" INTEGER,
    "target_level" INTEGER,
    "rationale" TEXT,
    "gaps" TEXT[],
    "assessor_id" UUID,
    "confirmed_by_id" UUID,
    "confirmed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "control_assessment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."criterion_result" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "control_assessment_id" UUID NOT NULL,
    "criterion_id" UUID NOT NULL,
    "result" "app"."CriterionOutcome" NOT NULL,
    "note" TEXT,
    "evidence_ids" UUID[],
    "recorded_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "criterion_result_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."control_status" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "control_id" UUID NOT NULL,
    "framework_id" UUID NOT NULL,
    "assessed_level" INTEGER,
    "evidence_backed_level" INTEGER,
    "target_level" INTEGER,
    "owner_id" UUID,
    "department_id" UUID,
    "last_assessment_id" UUID,
    "changed_at" TIMESTAMPTZ(6),
    "changed_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "control_status_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."maturity_snapshot" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "framework_id" UUID NOT NULL,
    "scope" "app"."SnapshotScope" NOT NULL,
    "scope_id" UUID NOT NULL,
    "level" DOUBLE PRECISION,
    "target" DOUBLE PRECISION,
    "at_target" DOUBLE PRECISION,
    "source" "app"."SnapshotSource" NOT NULL,
    "taken_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "maturity_snapshot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."goal" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "framework_ids" UUID[],
    "statement" JSONB NOT NULL,
    "target_level" INTEGER NOT NULL,
    "deadline" DATE NOT NULL,
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "goal_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."roadmap" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "goal_id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "status" "app"."RoadmapStatus" NOT NULL DEFAULT 'draft',
    "summary" JSONB,
    "ai_interaction_id" UUID,
    "approval_request_id" UUID,
    "approved_at" TIMESTAMPTZ(6),
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "roadmap_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."roadmap_phase" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "roadmap_id" UUID NOT NULL,
    "sort_order" INTEGER NOT NULL,
    "name" JSONB NOT NULL,
    "start_date" DATE NOT NULL,
    "end_date" DATE NOT NULL,
    "gate_criteria" JSONB NOT NULL,

    CONSTRAINT "roadmap_phase_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."roadmap_milestone" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "phase_id" UUID NOT NULL,
    "sort_order" INTEGER NOT NULL,
    "title" JSONB NOT NULL,
    "due_date" DATE NOT NULL,
    "target_levels" JSONB NOT NULL,

    CONSTRAINT "roadmap_milestone_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."roadmap_item" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "milestone_id" UUID NOT NULL,
    "sort_order" INTEGER NOT NULL,
    "title" JSONB NOT NULL,
    "description" JSONB,
    "control_ids" UUID[],
    "target_level" INTEGER NOT NULL,
    "effort_days" INTEGER NOT NULL,
    "depends_on_ids" UUID[],
    "required_evidence" JSONB NOT NULL,
    "framework_codes" TEXT[],
    "source_chunk_ids" UUID[],

    CONSTRAINT "roadmap_item_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."quick_win" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "roadmap_id" UUID NOT NULL,
    "title" JSONB NOT NULL,
    "description" JSONB,
    "control_ids" UUID[],
    "impact" DOUBLE PRECISION NOT NULL,
    "effort" DOUBLE PRECISION NOT NULL,
    "score" DOUBLE PRECISION NOT NULL,
    "framework_codes" TEXT[],

    CONSTRAINT "quick_win_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."approval_flow" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "subject_type" TEXT NOT NULL,
    "name" JSONB NOT NULL,
    "steps" JSONB NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "approval_flow_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."approval_request" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "flow_id" UUID NOT NULL,
    "subject_type" TEXT NOT NULL,
    "subject_id" UUID NOT NULL,
    "title" JSONB NOT NULL,
    "steps" JSONB NOT NULL,
    "current_step" INTEGER NOT NULL DEFAULT 0,
    "status" "app"."ApprovalStatus" NOT NULL DEFAULT 'pending',
    "requested_by_id" UUID NOT NULL,
    "decided_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "approval_request_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."approval_decision" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "request_id" UUID NOT NULL,
    "step_index" INTEGER NOT NULL,
    "approver_id" UUID NOT NULL,
    "verdict" "app"."ApprovalVerdict" NOT NULL,
    "reason" TEXT,
    "sod_override_reason" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "approval_decision_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ai_interaction_tenant_id_feature_created_at_idx" ON "app"."ai_interaction"("tenant_id", "feature", "created_at" DESC);

-- CreateIndex
CREATE INDEX "advisor_conversation_tenant_id_membership_id_updated_at_idx" ON "app"."advisor_conversation"("tenant_id", "membership_id", "updated_at" DESC);

-- CreateIndex
CREATE INDEX "advisor_message_conversation_id_created_at_idx" ON "app"."advisor_message"("conversation_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "reference_source_tenant_id_code_key" ON "app"."reference_source"("tenant_id", "code") NULLS NOT DISTINCT;

-- CreateIndex
CREATE INDEX "source_document_tenant_id_idx" ON "app"."source_document"("tenant_id");

-- CreateIndex
CREATE UNIQUE INDEX "source_document_source_id_sha256_key" ON "app"."source_document"("source_id", "sha256");

-- CreateIndex
CREATE INDEX "knowledge_chunk_tenant_id_source_id_idx" ON "app"."knowledge_chunk"("tenant_id", "source_id");

-- CreateIndex
CREATE INDEX "knowledge_chunk_control_keys_idx" ON "app"."knowledge_chunk" USING GIN ("control_keys");

-- CreateIndex
CREATE UNIQUE INDEX "knowledge_chunk_document_id_ordinal_key" ON "app"."knowledge_chunk"("document_id", "ordinal");

-- CreateIndex
CREATE INDEX "assessment_tenant_id_framework_id_idx" ON "app"."assessment"("tenant_id", "framework_id");

-- CreateIndex
CREATE UNIQUE INDEX "assessment_answer_assessment_id_control_id_question_key_key" ON "app"."assessment_answer"("assessment_id", "control_id", "question_key");

-- CreateIndex
CREATE UNIQUE INDEX "control_assessment_assessment_id_control_id_key" ON "app"."control_assessment"("assessment_id", "control_id");

-- CreateIndex
CREATE UNIQUE INDEX "criterion_result_control_assessment_id_criterion_id_key" ON "app"."criterion_result"("control_assessment_id", "criterion_id");

-- CreateIndex
CREATE INDEX "control_status_tenant_id_framework_id_idx" ON "app"."control_status"("tenant_id", "framework_id");

-- CreateIndex
CREATE UNIQUE INDEX "control_status_tenant_id_control_id_key" ON "app"."control_status"("tenant_id", "control_id");

-- CreateIndex
CREATE INDEX "maturity_snapshot_tenant_id_scope_scope_id_taken_at_idx" ON "app"."maturity_snapshot"("tenant_id", "scope", "scope_id", "taken_at");

-- CreateIndex
CREATE INDEX "goal_tenant_id_idx" ON "app"."goal"("tenant_id");

-- CreateIndex
CREATE UNIQUE INDEX "roadmap_goal_id_version_key" ON "app"."roadmap"("goal_id", "version");

-- CreateIndex
CREATE UNIQUE INDEX "roadmap_phase_roadmap_id_sort_order_key" ON "app"."roadmap_phase"("roadmap_id", "sort_order");

-- CreateIndex
CREATE INDEX "quick_win_roadmap_id_score_idx" ON "app"."quick_win"("roadmap_id", "score" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "approval_flow_tenant_id_subject_type_key" ON "app"."approval_flow"("tenant_id", "subject_type");

-- CreateIndex
CREATE INDEX "approval_request_tenant_id_status_idx" ON "app"."approval_request"("tenant_id", "status");

-- CreateIndex
CREATE INDEX "approval_request_tenant_id_subject_type_subject_id_idx" ON "app"."approval_request"("tenant_id", "subject_type", "subject_id");

-- CreateIndex
CREATE UNIQUE INDEX "approval_decision_request_id_step_index_approver_id_key" ON "app"."approval_decision"("request_id", "step_index", "approver_id");

-- AddForeignKey
ALTER TABLE "app"."advisor_message" ADD CONSTRAINT "advisor_message_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "app"."advisor_conversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."source_document" ADD CONSTRAINT "source_document_source_id_fkey" FOREIGN KEY ("source_id") REFERENCES "app"."reference_source"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."knowledge_chunk" ADD CONSTRAINT "knowledge_chunk_document_id_fkey" FOREIGN KEY ("document_id") REFERENCES "app"."source_document"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."knowledge_chunk" ADD CONSTRAINT "knowledge_chunk_source_id_fkey" FOREIGN KEY ("source_id") REFERENCES "app"."reference_source"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."assessment" ADD CONSTRAINT "assessment_framework_id_fkey" FOREIGN KEY ("framework_id") REFERENCES "app"."framework"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."assessment_answer" ADD CONSTRAINT "assessment_answer_assessment_id_fkey" FOREIGN KEY ("assessment_id") REFERENCES "app"."assessment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."assessment_answer" ADD CONSTRAINT "assessment_answer_control_id_fkey" FOREIGN KEY ("control_id") REFERENCES "app"."control"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."control_assessment" ADD CONSTRAINT "control_assessment_assessment_id_fkey" FOREIGN KEY ("assessment_id") REFERENCES "app"."assessment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."control_assessment" ADD CONSTRAINT "control_assessment_control_id_fkey" FOREIGN KEY ("control_id") REFERENCES "app"."control"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."criterion_result" ADD CONSTRAINT "criterion_result_control_assessment_id_fkey" FOREIGN KEY ("control_assessment_id") REFERENCES "app"."control_assessment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."criterion_result" ADD CONSTRAINT "criterion_result_criterion_id_fkey" FOREIGN KEY ("criterion_id") REFERENCES "app"."maturity_criterion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."control_status" ADD CONSTRAINT "control_status_control_id_fkey" FOREIGN KEY ("control_id") REFERENCES "app"."control"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."roadmap" ADD CONSTRAINT "roadmap_goal_id_fkey" FOREIGN KEY ("goal_id") REFERENCES "app"."goal"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."roadmap_phase" ADD CONSTRAINT "roadmap_phase_roadmap_id_fkey" FOREIGN KEY ("roadmap_id") REFERENCES "app"."roadmap"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."roadmap_milestone" ADD CONSTRAINT "roadmap_milestone_phase_id_fkey" FOREIGN KEY ("phase_id") REFERENCES "app"."roadmap_phase"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."roadmap_item" ADD CONSTRAINT "roadmap_item_milestone_id_fkey" FOREIGN KEY ("milestone_id") REFERENCES "app"."roadmap_milestone"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."quick_win" ADD CONSTRAINT "quick_win_roadmap_id_fkey" FOREIGN KEY ("roadmap_id") REFERENCES "app"."roadmap"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."approval_request" ADD CONSTRAINT "approval_request_flow_id_fkey" FOREIGN KEY ("flow_id") REFERENCES "app"."approval_flow"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."approval_decision" ADD CONSTRAINT "approval_decision_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "app"."approval_request"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ═════════════════════════════════════════════════════════════════════════════
-- Hand-written below this line: search columns, guards, row-level security, grants and audit
-- triggers (docs/ARCHITECTURE.md §5 and §10). Prisma does not model these.
-- ═════════════════════════════════════════════════════════════════════════════

-- ─── Knowledge search and the licence guard ──────────────────────────────────

-- Keeps tsv in step with search_text (already normalized by the knowledge module) using both
-- the Arabic and English configurations, and refuses verbatim text for summary_only sources.
CREATE FUNCTION app.knowledge_chunk_prepare() RETURNS trigger
  LANGUAGE plpgsql SET search_path = app, pg_catalog
  AS $$
  DECLARE v_licence app."LicenceStatus";
  BEGIN
    SELECT s.licence INTO v_licence FROM app.reference_source s WHERE s.id = NEW.source_id;
    IF v_licence = 'summary_only' AND NEW.kind = 'verbatim' THEN
      RAISE EXCEPTION 'source % is summary_only: verbatim chunks are not allowed', NEW.source_id
        USING ERRCODE = 'check_violation';
    END IF;
    NEW.tsv := to_tsvector('pg_catalog.arabic', NEW.search_text)
            || to_tsvector('pg_catalog.english', NEW.search_text);
    RETURN NEW;
  END $$;

CREATE TRIGGER knowledge_chunk_prepare BEFORE INSERT OR UPDATE OF search_text, kind, source_id
  ON app.knowledge_chunk FOR EACH ROW EXECUTE FUNCTION app.knowledge_chunk_prepare();

-- A source cannot become summary_only while it still holds verbatim chunks.
CREATE FUNCTION app.reference_source_licence_guard() RETURNS trigger
  LANGUAGE plpgsql SET search_path = app, pg_catalog
  AS $$
  BEGIN
    IF NEW.licence = 'summary_only' AND OLD.licence IS DISTINCT FROM 'summary_only'
       AND EXISTS (SELECT 1 FROM app.knowledge_chunk c WHERE c.source_id = NEW.id AND c.kind = 'verbatim') THEN
      RAISE EXCEPTION 'source % still has verbatim chunks; remove them before marking it summary_only', NEW.id
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END $$;

CREATE TRIGGER reference_source_licence_guard BEFORE UPDATE OF licence ON app.reference_source
  FOR EACH ROW EXECUTE FUNCTION app.reference_source_licence_guard();

CREATE INDEX knowledge_chunk_tsv_idx ON app.knowledge_chunk USING gin (tsv);
CREATE INDEX knowledge_chunk_trgm_idx ON app.knowledge_chunk USING gin (search_text public.gin_trgm_ops);
CREATE INDEX knowledge_chunk_embedding_idx ON app.knowledge_chunk
  USING hnsw (embedding public.vector_cosine_ops);

-- ─── Row-level security ──────────────────────────────────────────────────────

-- Knowledge holds global reference content (tenant_id IS NULL) and each tenant's own.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['reference_source', 'source_document', 'knowledge_chunk'] LOOP
    EXECUTE format('ALTER TABLE app.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY global_read ON app.%I FOR SELECT TO murshid_app
         USING (tenant_id IS NULL OR tenant_id = app.current_tenant_id())', t);
    EXECUTE format(
      'CREATE POLICY tenant_write ON app.%I FOR ALL TO murshid_app
         USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id())', t);
    EXECUTE format(
      'CREATE POLICY platform_global ON app.%I FOR ALL TO murshid_platform
         USING (tenant_id IS NULL) WITH CHECK (tenant_id IS NULL)', t);
  END LOOP;
END $$;

GRANT SELECT, INSERT, UPDATE, DELETE ON app.reference_source, app.source_document, app.knowledge_chunk
  TO murshid_platform;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'ai_interaction', 'advisor_conversation', 'advisor_message', 'assessment', 'assessment_answer',
    'control_assessment', 'criterion_result', 'control_status', 'maturity_snapshot', 'goal', 'roadmap',
    'roadmap_phase', 'roadmap_milestone', 'roadmap_item', 'quick_win', 'approval_flow', 'approval_request',
    'approval_decision'
  ] LOOP
    EXECUTE format('ALTER TABLE app.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON app.%I FOR ALL TO murshid_app
         USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id())', t);
  END LOOP;
END $$;

-- Advisor conversations are private to the person who holds them, also from Tenant Admins.
-- System jobs (no user in the context) still see them, for retention.
CREATE POLICY own_conversations ON app.advisor_conversation AS RESTRICTIVE FOR ALL TO murshid_app
  USING (app.current_user_id() IS NULL OR membership_id IN (
    SELECT m.id FROM app.tenant_membership m WHERE m.user_id = app.current_user_id()))
  WITH CHECK (app.current_user_id() IS NULL OR membership_id IN (
    SELECT m.id FROM app.tenant_membership m WHERE m.user_id = app.current_user_id()));
-- The subquery is itself filtered by own_conversations.
CREATE POLICY own_messages ON app.advisor_message AS RESTRICTIVE FOR ALL TO murshid_app
  USING (conversation_id IN (SELECT c.id FROM app.advisor_conversation c))
  WITH CHECK (conversation_id IN (SELECT c.id FROM app.advisor_conversation c));

-- ─── Append-only records ─────────────────────────────────────────────────────

-- AI records: only the human decision on a suggestion can be recorded afterwards.
REVOKE UPDATE, DELETE, TRUNCATE ON app.ai_interaction FROM murshid_app;
GRANT UPDATE (human_decision, decided_by_id, decided_at) ON app.ai_interaction TO murshid_app;
REVOKE UPDATE, DELETE, TRUNCATE ON app.approval_decision FROM murshid_app;
REVOKE UPDATE, DELETE, TRUNCATE ON app.maturity_snapshot FROM murshid_app;

-- ─── Audit triggers ──────────────────────────────────────────────────────────
-- Not row-audited: knowledge_chunk (volume; documents are audited), ai_interaction and
-- maturity_snapshot (records in their own right), advisor_conversation and advisor_message
-- (private; each AI call is in ai_interaction).
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'reference_source', 'source_document', 'assessment', 'assessment_answer', 'control_assessment',
    'criterion_result', 'control_status', 'goal', 'roadmap', 'roadmap_phase', 'roadmap_milestone',
    'roadmap_item', 'quick_win', 'approval_flow', 'approval_request', 'approval_decision'
  ] LOOP
    EXECUTE format(
      'CREATE TRIGGER audit_row AFTER INSERT OR UPDATE OR DELETE ON app.%I
         FOR EACH ROW EXECUTE FUNCTION app.audit_row()', t);
  END LOOP;
END $$;
