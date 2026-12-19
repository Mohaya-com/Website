-- CreateEnum
CREATE TYPE "app"."TaskStatus" AS ENUM ('backlog', 'todo', 'in_progress', 'blocked', 'in_review', 'done', 'cancelled');

-- CreateEnum
CREATE TYPE "app"."TaskPriority" AS ENUM ('low', 'medium', 'high', 'critical');

-- CreateEnum
CREATE TYPE "app"."RaciRole" AS ENUM ('R', 'A', 'C', 'I');

-- CreateEnum
CREATE TYPE "app"."AssignmentKind" AS ENUM ('executor', 'reviewer');

-- CreateEnum
CREATE TYPE "app"."EvidenceKind" AS ENUM ('file', 'link', 'system_record', 'itsm_package');

-- CreateEnum
CREATE TYPE "app"."EvidenceStatus" AS ENUM ('draft', 'submitted', 'approved', 'rejected', 'expired');

-- CreateEnum
CREATE TYPE "app"."EvidenceVerdict" AS ENUM ('approve', 'reject');

-- CreateEnum
CREATE TYPE "app"."DeliveryChannel" AS ENUM ('email', 'teams');

-- CreateEnum
CREATE TYPE "app"."DeliveryStatus" AS ENUM ('pending', 'sent', 'failed', 'skipped');

-- AlterTable
ALTER TABLE "app"."control_status" ADD COLUMN     "certifications" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "required_skills" JSONB NOT NULL DEFAULT '[]';

-- AlterTable
ALTER TABLE "app"."notification" ADD COLUMN     "dedupe_key" TEXT;

-- CreateTable
CREATE TABLE "app"."tenant_counter" (
    "tenant_id" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "value" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "tenant_counter_pkey" PRIMARY KEY ("tenant_id","key")
);

-- CreateTable
CREATE TABLE "app"."task" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "number" INTEGER NOT NULL,
    "title" JSONB NOT NULL,
    "description" JSONB,
    "framework_id" UUID,
    "control_id" UUID,
    "target_level" INTEGER,
    "roadmap_id" UUID,
    "roadmap_item_id" UUID,
    "milestone_id" UUID,
    "owner_id" UUID,
    "reviewer_id" UUID,
    "group_id" UUID,
    "status" "app"."TaskStatus" NOT NULL DEFAULT 'backlog',
    "priority" "app"."TaskPriority" NOT NULL DEFAULT 'medium',
    "start_date" DATE,
    "due_date" DATE,
    "estimate_hours" INTEGER,
    "required_evidence" JSONB NOT NULL DEFAULT '[]',
    "blocked_reason" TEXT,
    "rank" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "completed_at" TIMESTAMPTZ(6),
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "task_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."task_dependency" (
    "tenant_id" UUID NOT NULL,
    "task_id" UUID NOT NULL,
    "depends_on_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "task_dependency_pkey" PRIMARY KEY ("task_id","depends_on_id")
);

-- CreateTable
CREATE TABLE "app"."task_comment" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "task_id" UUID NOT NULL,
    "author_id" UUID NOT NULL,
    "body" TEXT NOT NULL,
    "mentions" UUID[],
    "edited_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "task_comment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."raci_entry" (
    "tenant_id" UUID NOT NULL,
    "task_id" UUID NOT NULL,
    "membership_id" UUID NOT NULL,
    "role" "app"."RaciRole" NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "raci_entry_pkey" PRIMARY KEY ("task_id","membership_id","role")
);

-- CreateTable
CREATE TABLE "app"."assignment_decision" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "task_id" UUID NOT NULL,
    "kind" "app"."AssignmentKind" NOT NULL,
    "candidates" JSONB NOT NULL,
    "policy" JSONB NOT NULL,
    "recommended_id" UUID,
    "chosen_id" UUID NOT NULL,
    "overridden" BOOLEAN NOT NULL,
    "reason" TEXT,
    "decided_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "assignment_decision_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."reminder_policy" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "priority" "app"."TaskPriority",
    "offset_days" INTEGER[],
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "reminder_policy_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."reminder" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "task_id" UUID NOT NULL,
    "membership_id" UUID NOT NULL,
    "offset_days" INTEGER NOT NULL,
    "due_date" DATE NOT NULL,
    "scheduled_for" TIMESTAMPTZ(6) NOT NULL,
    "sent_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "reminder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."escalation_rule" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "priority" "app"."TaskPriority",
    "steps" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "escalation_rule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."escalation" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "task_id" UUID NOT NULL,
    "step_index" INTEGER NOT NULL,
    "days_overdue" INTEGER NOT NULL,
    "due_date" DATE NOT NULL,
    "recipient_ids" UUID[],
    "recipient_kinds" TEXT[],
    "triggered_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "acknowledged_at" TIMESTAMPTZ(6),
    "acknowledged_by_id" UUID,

    CONSTRAINT "escalation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."workload_snapshot" (
    "tenant_id" UUID NOT NULL,
    "membership_id" UUID NOT NULL,
    "week_start" DATE NOT NULL,
    "load_index" DOUBLE PRECISION NOT NULL,
    "open_hours" DOUBLE PRECISION NOT NULL,
    "overdue_count" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "workload_snapshot_pkey" PRIMARY KEY ("membership_id","week_start")
);

-- CreateTable
CREATE TABLE "app"."evidence" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "number" INTEGER NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "previous_id" UUID,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "kind" "app"."EvidenceKind" NOT NULL,
    "status" "app"."EvidenceStatus" NOT NULL DEFAULT 'draft',
    "storage_key" TEXT,
    "sha256" TEXT,
    "file_name" TEXT,
    "mime_type" TEXT,
    "size_bytes" INTEGER,
    "text_excerpt" TEXT,
    "external_url" TEXT,
    "external_ref" TEXT,
    "period_start" DATE,
    "period_end" DATE,
    "valid_until" DATE,
    "coach_report" JSONB,
    "ai_interaction_id" UUID,
    "created_by_id" UUID NOT NULL,
    "submitted_by_id" UUID,
    "submitted_at" TIMESTAMPTZ(6),
    "decided_at" TIMESTAMPTZ(6),
    "expired_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "evidence_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."evidence_control" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "evidence_id" UUID NOT NULL,
    "control_id" UUID NOT NULL,
    "criterion_id" UUID,

    CONSTRAINT "evidence_control_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."evidence_task" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "evidence_id" UUID NOT NULL,
    "task_id" UUID NOT NULL,
    "required_key" TEXT,

    CONSTRAINT "evidence_task_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."evidence_review" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "evidence_id" UUID NOT NULL,
    "reviewer_id" UUID NOT NULL,
    "verdict" "app"."EvidenceVerdict" NOT NULL,
    "reason" TEXT NOT NULL,
    "sod_override_reason" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "evidence_review_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."notification_setting" (
    "membership_id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "channels" JSONB NOT NULL DEFAULT '{}',
    "quiet_start" INTEGER,
    "quiet_end" INTEGER,
    "weekly_digest" BOOLEAN NOT NULL DEFAULT true,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notification_setting_pkey" PRIMARY KEY ("membership_id")
);

-- CreateTable
CREATE TABLE "app"."notification_delivery" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "notification_id" UUID,
    "membership_id" UUID NOT NULL,
    "channel" "app"."DeliveryChannel" NOT NULL,
    "kind" TEXT NOT NULL,
    "idempotency_key" TEXT NOT NULL,
    "status" "app"."DeliveryStatus" NOT NULL DEFAULT 'pending',
    "subject" TEXT,
    "not_before" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "last_error" TEXT,
    "sent_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notification_delivery_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "task_tenant_id_status_idx" ON "app"."task"("tenant_id", "status");

-- CreateIndex
CREATE INDEX "task_tenant_id_owner_id_status_idx" ON "app"."task"("tenant_id", "owner_id", "status");

-- CreateIndex
CREATE INDEX "task_tenant_id_reviewer_id_status_idx" ON "app"."task"("tenant_id", "reviewer_id", "status");

-- CreateIndex
CREATE INDEX "task_tenant_id_due_date_idx" ON "app"."task"("tenant_id", "due_date");

-- CreateIndex
CREATE INDEX "task_tenant_id_control_id_idx" ON "app"."task"("tenant_id", "control_id");

-- CreateIndex
CREATE INDEX "task_tenant_id_roadmap_item_id_idx" ON "app"."task"("tenant_id", "roadmap_item_id");

-- CreateIndex
CREATE UNIQUE INDEX "task_tenant_id_number_key" ON "app"."task"("tenant_id", "number");

-- CreateIndex
CREATE INDEX "task_dependency_tenant_id_depends_on_id_idx" ON "app"."task_dependency"("tenant_id", "depends_on_id");

-- CreateIndex
CREATE INDEX "task_comment_task_id_created_at_idx" ON "app"."task_comment"("task_id", "created_at");

-- CreateIndex
CREATE INDEX "raci_entry_tenant_id_membership_id_idx" ON "app"."raci_entry"("tenant_id", "membership_id");

-- CreateIndex
CREATE INDEX "assignment_decision_tenant_id_created_at_idx" ON "app"."assignment_decision"("tenant_id", "created_at");

-- CreateIndex
CREATE INDEX "assignment_decision_task_id_created_at_idx" ON "app"."assignment_decision"("task_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "reminder_policy_tenant_id_priority_key" ON "app"."reminder_policy"("tenant_id", "priority") NULLS NOT DISTINCT;

-- CreateIndex
CREATE INDEX "reminder_tenant_id_sent_at_scheduled_for_idx" ON "app"."reminder"("tenant_id", "sent_at", "scheduled_for");

-- CreateIndex
CREATE UNIQUE INDEX "reminder_task_id_membership_id_offset_days_due_date_key" ON "app"."reminder"("task_id", "membership_id", "offset_days", "due_date");

-- CreateIndex
CREATE UNIQUE INDEX "escalation_rule_tenant_id_priority_key" ON "app"."escalation_rule"("tenant_id", "priority") NULLS NOT DISTINCT;

-- CreateIndex
CREATE INDEX "escalation_tenant_id_triggered_at_idx" ON "app"."escalation"("tenant_id", "triggered_at");

-- CreateIndex
CREATE UNIQUE INDEX "escalation_task_id_step_index_due_date_key" ON "app"."escalation"("task_id", "step_index", "due_date");

-- CreateIndex
CREATE INDEX "workload_snapshot_tenant_id_week_start_idx" ON "app"."workload_snapshot"("tenant_id", "week_start");

-- CreateIndex
CREATE INDEX "evidence_tenant_id_status_idx" ON "app"."evidence"("tenant_id", "status");

-- CreateIndex
CREATE INDEX "evidence_tenant_id_valid_until_idx" ON "app"."evidence"("tenant_id", "valid_until");

-- CreateIndex
CREATE UNIQUE INDEX "evidence_tenant_id_number_version_key" ON "app"."evidence"("tenant_id", "number", "version");

-- CreateIndex
CREATE UNIQUE INDEX "evidence_control_evidence_id_control_id_criterion_id_key" ON "app"."evidence_control"("evidence_id", "control_id", "criterion_id") NULLS NOT DISTINCT;

-- CreateIndex
CREATE INDEX "evidence_control_tenant_id_control_id_idx" ON "app"."evidence_control"("tenant_id", "control_id");

-- CreateIndex
CREATE INDEX "evidence_control_evidence_id_idx" ON "app"."evidence_control"("evidence_id");

-- CreateIndex
CREATE UNIQUE INDEX "evidence_task_evidence_id_task_id_required_key_key" ON "app"."evidence_task"("evidence_id", "task_id", "required_key") NULLS NOT DISTINCT;

-- CreateIndex
CREATE INDEX "evidence_task_task_id_idx" ON "app"."evidence_task"("task_id");

-- CreateIndex
CREATE INDEX "evidence_review_evidence_id_created_at_idx" ON "app"."evidence_review"("evidence_id", "created_at");

-- CreateIndex
CREATE INDEX "notification_setting_tenant_id_idx" ON "app"."notification_setting"("tenant_id");

-- CreateIndex
CREATE INDEX "notification_delivery_tenant_id_status_not_before_idx" ON "app"."notification_delivery"("tenant_id", "status", "not_before");

-- CreateIndex
CREATE UNIQUE INDEX "notification_delivery_tenant_id_idempotency_key_key" ON "app"."notification_delivery"("tenant_id", "idempotency_key");

-- CreateIndex
CREATE UNIQUE INDEX "notification_membership_id_dedupe_key_key" ON "app"."notification"("membership_id", "dedupe_key");

-- AddForeignKey
ALTER TABLE "app"."task" ADD CONSTRAINT "task_control_id_fkey" FOREIGN KEY ("control_id") REFERENCES "app"."control"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."task_dependency" ADD CONSTRAINT "task_dependency_task_id_fkey" FOREIGN KEY ("task_id") REFERENCES "app"."task"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."task_dependency" ADD CONSTRAINT "task_dependency_depends_on_id_fkey" FOREIGN KEY ("depends_on_id") REFERENCES "app"."task"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."task_comment" ADD CONSTRAINT "task_comment_task_id_fkey" FOREIGN KEY ("task_id") REFERENCES "app"."task"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."raci_entry" ADD CONSTRAINT "raci_entry_task_id_fkey" FOREIGN KEY ("task_id") REFERENCES "app"."task"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."assignment_decision" ADD CONSTRAINT "assignment_decision_task_id_fkey" FOREIGN KEY ("task_id") REFERENCES "app"."task"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."reminder" ADD CONSTRAINT "reminder_task_id_fkey" FOREIGN KEY ("task_id") REFERENCES "app"."task"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."escalation" ADD CONSTRAINT "escalation_task_id_fkey" FOREIGN KEY ("task_id") REFERENCES "app"."task"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."evidence_control" ADD CONSTRAINT "evidence_control_evidence_id_fkey" FOREIGN KEY ("evidence_id") REFERENCES "app"."evidence"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."evidence_control" ADD CONSTRAINT "evidence_control_control_id_fkey" FOREIGN KEY ("control_id") REFERENCES "app"."control"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."evidence_control" ADD CONSTRAINT "evidence_control_criterion_id_fkey" FOREIGN KEY ("criterion_id") REFERENCES "app"."maturity_criterion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."evidence_task" ADD CONSTRAINT "evidence_task_evidence_id_fkey" FOREIGN KEY ("evidence_id") REFERENCES "app"."evidence"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."evidence_task" ADD CONSTRAINT "evidence_task_task_id_fkey" FOREIGN KEY ("task_id") REFERENCES "app"."task"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."evidence_review" ADD CONSTRAINT "evidence_review_evidence_id_fkey" FOREIGN KEY ("evidence_id") REFERENCES "app"."evidence"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ═════════════════════════════════════════════════════════════════════════════
-- Hand-written below this line: checks, guards, row-level security, grants and audit triggers
-- (docs/ARCHITECTURE.md §5, §11–13). Prisma does not model these.
-- ═════════════════════════════════════════════════════════════════════════════

-- ─── Checks ──────────────────────────────────────────────────────────────────

ALTER TABLE app.task
  ADD CONSTRAINT task_owner_not_reviewer CHECK (owner_id IS NULL OR reviewer_id IS NULL OR owner_id <> reviewer_id),
  ADD CONSTRAINT task_target_level_range CHECK (target_level IS NULL OR target_level BETWEEN 0 AND 5),
  ADD CONSTRAINT task_estimate_positive CHECK (estimate_hours IS NULL OR estimate_hours >= 0),
  ADD CONSTRAINT task_dates_ordered CHECK (start_date IS NULL OR due_date IS NULL OR start_date <= due_date),
  ADD CONSTRAINT task_number_positive CHECK (number > 0);
ALTER TABLE app.task_dependency ADD CONSTRAINT task_dependency_not_self CHECK (task_id <> depends_on_id);
ALTER TABLE app.reminder_policy ADD CONSTRAINT reminder_policy_offsets CHECK (
  cardinality(offset_days) BETWEEN 1 AND 10 AND 0 <= ALL (offset_days) AND 90 >= ALL (offset_days));
ALTER TABLE app.evidence
  ADD CONSTRAINT evidence_file_complete CHECK (
    kind <> 'file' OR (storage_key IS NOT NULL AND sha256 IS NOT NULL AND size_bytes IS NOT NULL)),
  ADD CONSTRAINT evidence_sha256_format CHECK (sha256 IS NULL OR sha256 ~ '^[0-9a-f]{64}$'),
  ADD CONSTRAINT evidence_period_ordered CHECK (period_start IS NULL OR period_end IS NULL OR period_start <= period_end),
  ADD CONSTRAINT evidence_version_positive CHECK (version > 0);
ALTER TABLE app.notification_setting ADD CONSTRAINT notification_setting_quiet_range CHECK (
  (quiet_start IS NULL AND quiet_end IS NULL)
  OR (quiet_start BETWEEN 0 AND 1439 AND quiet_end BETWEEN 0 AND 1439));

-- ─── Dependency cycles ───────────────────────────────────────────────────────

-- Rejects an edge that would close a cycle. The per-tenant advisory lock serializes edge
-- inserts, so two concurrent inserts cannot each pass the check and form a cycle together.
CREATE FUNCTION app.task_dependency_no_cycle() RETURNS trigger
  LANGUAGE plpgsql SET search_path = app, pg_catalog
  AS $$
  BEGIN
    PERFORM pg_advisory_xact_lock(hashtextextended('task_dependency:' || NEW.tenant_id::text, 0));
    IF EXISTS (
      WITH RECURSIVE reach(id) AS (
        SELECT d.depends_on_id FROM app.task_dependency d WHERE d.task_id = NEW.depends_on_id
        UNION
        SELECT d.depends_on_id FROM app.task_dependency d JOIN reach r ON d.task_id = r.id
      )
      SELECT 1 FROM reach WHERE id = NEW.task_id
    ) OR NEW.depends_on_id = NEW.task_id THEN
      RAISE EXCEPTION 'task_dependency_no_cycle: dependency % -> % would create a cycle', NEW.task_id, NEW.depends_on_id
        USING ERRCODE = 'check_violation', CONSTRAINT = 'task_dependency_no_cycle';
    END IF;
    RETURN NEW;
  END $$;

CREATE TRIGGER task_dependency_no_cycle BEFORE INSERT OR UPDATE ON app.task_dependency
  FOR EACH ROW EXECUTE FUNCTION app.task_dependency_no_cycle();

-- ─── Evidence integrity ──────────────────────────────────────────────────────

-- A stored file never changes: the file columns are fixed once written, and a decided
-- (approved, rejected or expired) record changes only from approved to expired.
CREATE FUNCTION app.evidence_guard() RETURNS trigger
  LANGUAGE plpgsql SET search_path = app, pg_catalog
  AS $$
  BEGIN
    IF OLD.storage_key IS NOT NULL AND (
         NEW.storage_key IS DISTINCT FROM OLD.storage_key OR NEW.sha256 IS DISTINCT FROM OLD.sha256
         OR NEW.size_bytes IS DISTINCT FROM OLD.size_bytes OR NEW.mime_type IS DISTINCT FROM OLD.mime_type
         OR NEW.file_name IS DISTINCT FROM OLD.file_name) THEN
      RAISE EXCEPTION 'evidence_file_immutable: evidence % file is immutable; upload a new version instead', OLD.id
        USING ERRCODE = 'check_violation', CONSTRAINT = 'evidence_file_immutable';
    END IF;
    IF NEW.kind IS DISTINCT FROM OLD.kind OR NEW.number IS DISTINCT FROM OLD.number
       OR NEW.version IS DISTINCT FROM OLD.version THEN
      RAISE EXCEPTION 'evidence_identity_immutable: evidence % identity is immutable', OLD.id
        USING ERRCODE = 'check_violation', CONSTRAINT = 'evidence_identity_immutable';
    END IF;
    IF OLD.status IN ('approved', 'rejected', 'expired') AND NOT (
         (OLD.status = 'approved' AND NEW.status = 'expired')
         OR (NEW.status = OLD.status AND NEW.title = OLD.title
             AND NEW.description IS NOT DISTINCT FROM OLD.description
             AND NEW.period_start IS NOT DISTINCT FROM OLD.period_start
             AND NEW.period_end IS NOT DISTINCT FROM OLD.period_end
             AND NEW.valid_until IS NOT DISTINCT FROM OLD.valid_until)) THEN
      RAISE EXCEPTION 'evidence_decided_immutable: evidence % is %: it cannot change', OLD.id, OLD.status
        USING ERRCODE = 'check_violation', CONSTRAINT = 'evidence_decided_immutable';
    END IF;
    RETURN NEW;
  END $$;

CREATE TRIGGER evidence_guard BEFORE UPDATE ON app.evidence
  FOR EACH ROW EXECUTE FUNCTION app.evidence_guard();

-- ─── Row-level security ──────────────────────────────────────────────────────

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'tenant_counter', 'task', 'task_dependency', 'task_comment', 'raci_entry', 'assignment_decision',
    'reminder_policy', 'reminder', 'escalation_rule', 'escalation', 'workload_snapshot', 'evidence',
    'evidence_control', 'evidence_task', 'evidence_review', 'notification_setting', 'notification_delivery'
  ] LOOP
    EXECUTE format('ALTER TABLE app.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON app.%I FOR ALL TO murshid_app
         USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id())', t);
  END LOOP;
END $$;

-- ─── Append-only records ─────────────────────────────────────────────────────

REVOKE UPDATE, DELETE, TRUNCATE ON app.assignment_decision, app.evidence_review FROM murshid_app;
-- Escalations: only the acknowledgement is recorded afterwards.
REVOKE UPDATE, DELETE, TRUNCATE ON app.escalation FROM murshid_app;
GRANT UPDATE (acknowledged_at, acknowledged_by_id) ON app.escalation TO murshid_app;
-- Evidence rows are never deleted by the app; a wrong upload is rejected or superseded.
REVOKE DELETE, TRUNCATE ON app.evidence FROM murshid_app;

-- ─── Audit triggers ──────────────────────────────────────────────────────────
-- Not row-audited: tenant_counter, reminder (regenerated freely; sends are notifications),
-- workload_snapshot (derived), notification_delivery (operational log).
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'task', 'task_dependency', 'task_comment', 'raci_entry', 'assignment_decision', 'reminder_policy',
    'escalation_rule', 'escalation', 'evidence_control', 'evidence_task', 'evidence_review',
    'notification_setting'
  ] LOOP
    EXECUTE format(
      'CREATE TRIGGER audit_row AFTER INSERT OR UPDATE OR DELETE ON app.%I
         FOR EACH ROW EXECUTE FUNCTION app.audit_row()', t);
  END LOOP;
END $$;
-- The extracted text can be long and is already in the stored file.
CREATE TRIGGER audit_row AFTER INSERT OR UPDATE OR DELETE ON app.evidence
  FOR EACH ROW EXECUTE FUNCTION app.audit_row('text_excerpt', 'coach_report');
