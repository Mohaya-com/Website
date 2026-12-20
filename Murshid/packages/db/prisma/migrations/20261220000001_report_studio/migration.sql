-- CreateEnum
CREATE TYPE "app"."TemplateKind" AS ENUM ('policy', 'procedure', 'raci', 'committee_charter', 'kpi_sheet');

-- CreateEnum
CREATE TYPE "app"."DocumentStatus" AS ENUM ('draft', 'in_review', 'approved', 'published', 'retired');

-- CreateEnum
CREATE TYPE "app"."InspectionStatus" AS ENUM ('in_progress', 'scored', 'cancelled');

-- CreateEnum
CREATE TYPE "app"."InspectionItemKind" AS ENUM ('evidence_request', 'question');

-- CreateEnum
CREATE TYPE "app"."GapStatus" AS ENUM ('open', 'proposed', 'accepted', 'rejected');

-- CreateEnum
CREATE TYPE "app"."RegulatoryStatus" AS ENUM ('registered', 'analysed', 'in_review', 'approved', 'rejected');

-- CreateEnum
CREATE TYPE "app"."ImpactType" AS ENUM ('new', 'changed', 'retired');

-- CreateEnum
CREATE TYPE "app"."ImpactDecision" AS ENUM ('proposed', 'accepted', 'rejected');

-- CreateTable
CREATE TABLE "app"."daily_rollup" (
    "tenant_id" UUID NOT NULL,
    "day" DATE NOT NULL,
    "metric" TEXT NOT NULL,
    "dimension" TEXT NOT NULL,
    "dimension_id" TEXT NOT NULL,
    "value" DOUBLE PRECISION NOT NULL,
    "computed_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "daily_rollup_pkey" PRIMARY KEY ("tenant_id","day","metric","dimension","dimension_id")
);

-- CreateTable
CREATE TABLE "app"."template" (
    "id" UUID NOT NULL,
    "tenant_id" UUID,
    "key" TEXT NOT NULL,
    "kind" "app"."TemplateKind" NOT NULL,
    "title" JSONB NOT NULL,
    "description" JSONB NOT NULL,
    "control_refs" TEXT[],
    "current_version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "template_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."template_version" (
    "id" UUID NOT NULL,
    "tenant_id" UUID,
    "template_id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "body" JSONB NOT NULL,
    "placeholders" TEXT[],
    "change_note" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "template_version_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."generated_document" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "number" INTEGER NOT NULL,
    "template_id" UUID NOT NULL,
    "template_version" INTEGER NOT NULL,
    "title" JSONB NOT NULL,
    "status" "app"."DocumentStatus" NOT NULL DEFAULT 'draft',
    "current_version" INTEGER NOT NULL DEFAULT 1,
    "approved_version" INTEGER,
    "owner_id" UUID,
    "department_id" UUID,
    "approval_request_id" UUID,
    "approved_at" TIMESTAMPTZ(6),
    "published_at" TIMESTAMPTZ(6),
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "generated_document_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."document_version" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "document_id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "values" JSONB NOT NULL,
    "content" JSONB NOT NULL,
    "ai_interaction_id" UUID,
    "change_note" TEXT,
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "document_version_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."inspection" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "number" INTEGER NOT NULL,
    "framework_id" UUID NOT NULL,
    "domain_id" UUID,
    "status" "app"."InspectionStatus" NOT NULL DEFAULT 'in_progress',
    "readiness" DOUBLE PRECISION,
    "rating" TEXT,
    "summary" JSONB,
    "ai_interaction_id" UUID,
    "approval_request_id" UUID,
    "started_by_id" UUID,
    "scored_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "inspection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."inspection_item" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "inspection_id" UUID NOT NULL,
    "control_id" UUID NOT NULL,
    "kind" "app"."InspectionItemKind" NOT NULL,
    "sort_order" INTEGER NOT NULL,
    "prompt" JSONB NOT NULL,
    "criterion_key" TEXT,
    "response" TEXT,
    "evidence_ids" UUID[],
    "responded_by_id" UUID,
    "responded_at" TIMESTAMPTZ(6),
    "score" INTEGER,
    "finding" JSONB,

    CONSTRAINT "inspection_item_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."inspection_gap" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "inspection_id" UUID NOT NULL,
    "control_id" UUID NOT NULL,
    "severity" TEXT NOT NULL,
    "title" JSONB NOT NULL,
    "recommendation" JSONB NOT NULL,
    "status" "app"."GapStatus" NOT NULL DEFAULT 'open',
    "task_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "inspection_gap_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."regulatory_update" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "number" INTEGER NOT NULL,
    "issuer" TEXT NOT NULL,
    "reference_number" TEXT,
    "title" JSONB NOT NULL,
    "summary" JSONB NOT NULL,
    "issued_on" DATE NOT NULL,
    "effective_on" DATE,
    "text_status" "app"."TextStatus" NOT NULL DEFAULT 'working',
    "framework_id" UUID,
    "status" "app"."RegulatoryStatus" NOT NULL DEFAULT 'registered',
    "ai_interaction_id" UUID,
    "approval_request_id" UUID,
    "created_by_id" UUID,
    "analysed_at" TIMESTAMPTZ(6),
    "decided_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "regulatory_update_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."regulatory_impact" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "update_id" UUID NOT NULL,
    "control_id" UUID,
    "control_ref" TEXT NOT NULL,
    "impact_type" "app"."ImpactType" NOT NULL,
    "sort_order" INTEGER NOT NULL,
    "rationale" JSONB NOT NULL,
    "proposed_tasks" JSONB NOT NULL,
    "decision" "app"."ImpactDecision" NOT NULL DEFAULT 'proposed',
    "decided_by_id" UUID,
    "decided_at" TIMESTAMPTZ(6),
    "created_task_ids" UUID[],

    CONSTRAINT "regulatory_impact_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "daily_rollup_tenant_id_metric_dimension_day_idx" ON "app"."daily_rollup"("tenant_id", "metric", "dimension", "day");

-- CreateIndex
CREATE UNIQUE INDEX "template_tenant_id_key_key" ON "app"."template"("tenant_id", "key");

-- CreateIndex
CREATE UNIQUE INDEX "template_version_template_id_version_key" ON "app"."template_version"("template_id", "version");

-- CreateIndex
CREATE INDEX "generated_document_tenant_id_status_idx" ON "app"."generated_document"("tenant_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "generated_document_tenant_id_number_key" ON "app"."generated_document"("tenant_id", "number");

-- CreateIndex
CREATE UNIQUE INDEX "document_version_document_id_version_key" ON "app"."document_version"("document_id", "version");

-- CreateIndex
CREATE UNIQUE INDEX "inspection_tenant_id_number_key" ON "app"."inspection"("tenant_id", "number");

-- CreateIndex
CREATE INDEX "inspection_item_tenant_id_inspection_id_idx" ON "app"."inspection_item"("tenant_id", "inspection_id");

-- CreateIndex
CREATE INDEX "inspection_gap_tenant_id_inspection_id_idx" ON "app"."inspection_gap"("tenant_id", "inspection_id");

-- CreateIndex
CREATE UNIQUE INDEX "regulatory_update_tenant_id_number_key" ON "app"."regulatory_update"("tenant_id", "number");

-- CreateIndex
CREATE INDEX "regulatory_impact_tenant_id_update_id_idx" ON "app"."regulatory_impact"("tenant_id", "update_id");

-- AddForeignKey
ALTER TABLE "app"."template_version" ADD CONSTRAINT "template_version_template_id_fkey" FOREIGN KEY ("template_id") REFERENCES "app"."template"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."generated_document" ADD CONSTRAINT "generated_document_template_id_fkey" FOREIGN KEY ("template_id") REFERENCES "app"."template"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."document_version" ADD CONSTRAINT "document_version_document_id_fkey" FOREIGN KEY ("document_id") REFERENCES "app"."generated_document"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."inspection_item" ADD CONSTRAINT "inspection_item_inspection_id_fkey" FOREIGN KEY ("inspection_id") REFERENCES "app"."inspection"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."inspection_item" ADD CONSTRAINT "inspection_item_control_id_fkey" FOREIGN KEY ("control_id") REFERENCES "app"."control"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."inspection_gap" ADD CONSTRAINT "inspection_gap_inspection_id_fkey" FOREIGN KEY ("inspection_id") REFERENCES "app"."inspection"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."inspection_gap" ADD CONSTRAINT "inspection_gap_control_id_fkey" FOREIGN KEY ("control_id") REFERENCES "app"."control"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."regulatory_impact" ADD CONSTRAINT "regulatory_impact_update_id_fkey" FOREIGN KEY ("update_id") REFERENCES "app"."regulatory_update"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."regulatory_impact" ADD CONSTRAINT "regulatory_impact_control_id_fkey" FOREIGN KEY ("control_id") REFERENCES "app"."control"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ─── Grants: the template library is global content, written by the platform role ─────

GRANT SELECT, INSERT, UPDATE, DELETE ON app.template, app.template_version TO murshid_platform;

-- ─── Row-level security ──────────────────────────────────────────────────────

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'daily_rollup', 'generated_document', 'document_version', 'inspection', 'inspection_item',
    'inspection_gap', 'regulatory_update', 'regulatory_impact'
  ] LOOP
    EXECUTE format('ALTER TABLE app.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON app.%I FOR ALL TO murshid_app
         USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id())', t);
  END LOOP;
END $$;

-- Templates: global library rows (tenant_id NULL) are readable by every tenant and written only
-- by the platform role; a tenant may keep its own templates.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['template', 'template_version'] LOOP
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

-- ─── Append-only records ─────────────────────────────────────────────────────
-- A document version is never edited: a change is a new version. Template versions likewise.

REVOKE UPDATE, DELETE, TRUNCATE ON app.document_version FROM murshid_app;
REVOKE UPDATE, TRUNCATE ON app.template_version FROM murshid_app;

-- The approved version of a document changes only when an approval completes (from in_review).
CREATE FUNCTION app.generated_document_guard() RETURNS trigger
  LANGUAGE plpgsql AS $$
  BEGIN
    IF NEW.approved_version IS DISTINCT FROM OLD.approved_version AND OLD.status <> 'in_review' THEN
      RAISE EXCEPTION 'document_approved_version_immutable: the approved version of a document changes only through approval'
        USING ERRCODE = 'check_violation', CONSTRAINT = 'document_approved_version_immutable';
    END IF;
    IF NEW.template_id IS DISTINCT FROM OLD.template_id OR NEW.number IS DISTINCT FROM OLD.number THEN
      RAISE EXCEPTION 'document_identity_immutable: a document''s template and number cannot change'
        USING ERRCODE = 'check_violation', CONSTRAINT = 'document_identity_immutable';
    END IF;
    RETURN NEW;
  END $$;

CREATE TRIGGER generated_document_guard BEFORE UPDATE ON app.generated_document
  FOR EACH ROW EXECUTE FUNCTION app.generated_document_guard();

-- ─── Audit triggers ──────────────────────────────────────────────────────────
-- Not row-audited: daily_rollup (derived, rebuilt by the worker). Version bodies are long and the
-- rows hold them, so they are kept out of the audit log.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'template', 'generated_document', 'inspection', 'inspection_item', 'inspection_gap',
    'regulatory_update', 'regulatory_impact'
  ] LOOP
    EXECUTE format(
      'CREATE TRIGGER audit_row AFTER INSERT OR UPDATE OR DELETE ON app.%I
         FOR EACH ROW EXECUTE FUNCTION app.audit_row()', t);
  END LOOP;
END $$;
CREATE TRIGGER audit_row AFTER INSERT OR UPDATE OR DELETE ON app.template_version
  FOR EACH ROW EXECUTE FUNCTION app.audit_row('body');
CREATE TRIGGER audit_row AFTER INSERT OR UPDATE OR DELETE ON app.document_version
  FOR EACH ROW EXECUTE FUNCTION app.audit_row('content', 'values');
