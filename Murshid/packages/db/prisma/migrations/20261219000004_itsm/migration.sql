-- CreateEnum
CREATE TYPE "app"."ItsmRecordType" AS ENUM ('incident', 'problem', 'change', 'request', 'patch', 'release', 'ci', 'kb_article');

-- CreateEnum
CREATE TYPE "app"."SlaKind" AS ENUM ('response', 'resolution');

-- CreateEnum
CREATE TYPE "app"."CiClass" AS ENUM ('business_service', 'application', 'server', 'database', 'network_device', 'storage', 'security_device', 'cloud_service', 'end_user_device');

-- CreateEnum
CREATE TYPE "app"."CiStatus" AS ENUM ('planned', 'active', 'maintenance', 'retired');

-- CreateEnum
CREATE TYPE "app"."CiEnvironment" AS ENUM ('production', 'dr', 'test', 'development');

-- CreateEnum
CREATE TYPE "app"."Criticality" AS ENUM ('critical', 'high', 'medium', 'low');

-- CreateEnum
CREATE TYPE "app"."CiRelationType" AS ENUM ('depends_on', 'runs_on', 'connects_to', 'part_of');

-- CreateEnum
CREATE TYPE "app"."IncidentStatus" AS ENUM ('new', 'assigned', 'in_progress', 'on_hold', 'resolved', 'closed', 'cancelled');

-- CreateEnum
CREATE TYPE "app"."ProblemStatus" AS ENUM ('new', 'investigating', 'known_error', 'resolved', 'closed');

-- CreateEnum
CREATE TYPE "app"."KnownErrorStatus" AS ENUM ('draft', 'published', 'retired');

-- CreateEnum
CREATE TYPE "app"."KbArticleStatus" AS ENUM ('draft', 'published', 'retired');

-- CreateEnum
CREATE TYPE "app"."ChangeType" AS ENUM ('standard', 'normal', 'emergency');

-- CreateEnum
CREATE TYPE "app"."ChangeStatus" AS ENUM ('draft', 'submitted', 'assessment', 'cab_review', 'approved', 'scheduled', 'implementing', 'review', 'closed', 'rejected', 'failed', 'rolled_back', 'cancelled');

-- CreateEnum
CREATE TYPE "app"."RiskLevel" AS ENUM ('low', 'medium', 'high', 'critical');

-- CreateEnum
CREATE TYPE "app"."CabMeetingStatus" AS ENUM ('planned', 'held', 'cancelled');

-- CreateEnum
CREATE TYPE "app"."ReleaseStatus" AS ENUM ('planned', 'in_progress', 'deployed', 'cancelled');

-- CreateEnum
CREATE TYPE "app"."PatchSeverity" AS ENUM ('critical', 'high', 'medium', 'low');

-- CreateEnum
CREATE TYPE "app"."PatchStatus" AS ENUM ('open', 'in_progress', 'completed', 'exception', 'cancelled');

-- CreateEnum
CREATE TYPE "app"."PatchDeploymentStatus" AS ENUM ('pending', 'deployed', 'failed', 'not_applicable', 'excepted');

-- CreateEnum
CREATE TYPE "app"."RequestStatus" AS ENUM ('submitted', 'pending_approval', 'approved', 'in_fulfilment', 'fulfilled', 'rejected', 'cancelled', 'closed');

-- CreateEnum
CREATE TYPE "app"."PackageStatus" AS ENUM ('generated', 'submitted', 'approved', 'rejected');

-- CreateTable
CREATE TABLE "app"."business_calendar" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" JSONB NOT NULL,
    "time_zone" TEXT NOT NULL DEFAULT 'Asia/Riyadh',
    "workweek" INTEGER[] DEFAULT ARRAY[0, 1, 2, 3, 4]::INTEGER[],
    "day_start" INTEGER NOT NULL DEFAULT 480,
    "day_end" INTEGER NOT NULL DEFAULT 960,
    "holidays" JSONB NOT NULL DEFAULT '[]',
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "business_calendar_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."sla_policy" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" JSONB NOT NULL,
    "record_type" "app"."ItsmRecordType" NOT NULL,
    "priorities" INTEGER[],
    "service_ids" UUID[],
    "item_codes" TEXT[],
    "response_minutes" INTEGER,
    "resolution_minutes" INTEGER NOT NULL,
    "calendar_id" UUID,
    "pause_statuses" TEXT[],
    "position" INTEGER NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sla_policy_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."sla_timer" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "record_type" "app"."ItsmRecordType" NOT NULL,
    "record_id" UUID NOT NULL,
    "policy_id" UUID NOT NULL,
    "kind" "app"."SlaKind" NOT NULL,
    "target_minutes" INTEGER NOT NULL,
    "started_at" TIMESTAMPTZ(6) NOT NULL,
    "paused_minutes" INTEGER NOT NULL DEFAULT 0,
    "paused_at" TIMESTAMPTZ(6),
    "breach_at" TIMESTAMPTZ(6),
    "stopped_at" TIMESTAMPTZ(6),
    "elapsed_minutes" INTEGER,
    "at_risk" BOOLEAN NOT NULL DEFAULT false,
    "at_risk_at" TIMESTAMPTZ(6),
    "breached" BOOLEAN NOT NULL DEFAULT false,
    "breached_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sla_timer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."itsm_activity" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "record_type" "app"."ItsmRecordType" NOT NULL,
    "record_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "body" TEXT,
    "data" JSONB,
    "author_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "itsm_activity_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."configuration_item" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "ci_class" "app"."CiClass" NOT NULL,
    "environment" "app"."CiEnvironment" NOT NULL DEFAULT 'production',
    "criticality" "app"."Criticality" NOT NULL DEFAULT 'medium',
    "status" "app"."CiStatus" NOT NULL DEFAULT 'active',
    "owner_id" UUID,
    "support_group_id" UUID,
    "security_relevant" BOOLEAN NOT NULL DEFAULT false,
    "attributes" JSONB NOT NULL DEFAULT '{}',
    "description" TEXT,
    "source_system" TEXT,
    "last_reconciled_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "configuration_item_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."ci_relationship" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "from_id" UUID NOT NULL,
    "to_id" UUID NOT NULL,
    "type" "app"."CiRelationType" NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ci_relationship_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."cmdb_reconciliation" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "source" TEXT NOT NULL,
    "file_name" TEXT,
    "total" INTEGER NOT NULL,
    "matched" INTEGER NOT NULL,
    "drifted" INTEGER NOT NULL,
    "missing" INTEGER NOT NULL,
    "unknown" INTEGER NOT NULL,
    "report" JSONB NOT NULL,
    "applied" BOOLEAN NOT NULL DEFAULT false,
    "run_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "cmdb_reconciliation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."incident" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "number" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "category" TEXT NOT NULL,
    "subcategory" TEXT,
    "impact" INTEGER NOT NULL,
    "urgency" INTEGER NOT NULL,
    "priority" INTEGER NOT NULL,
    "status" "app"."IncidentStatus" NOT NULL DEFAULT 'new',
    "channel" TEXT NOT NULL DEFAULT 'portal',
    "caller_id" UUID,
    "group_id" UUID,
    "assignee_id" UUID,
    "service_id" UUID,
    "problem_id" UUID,
    "caused_by_change_id" UUID,
    "on_hold_reason" TEXT,
    "major" BOOLEAN NOT NULL DEFAULT false,
    "major_declared_at" TIMESTAMPTZ(6),
    "major_declared_by_id" UUID,
    "major_manager_id" UUID,
    "pir" JSONB,
    "pir_completed_at" TIMESTAMPTZ(6),
    "pir_by_id" UUID,
    "resolution_code" TEXT,
    "resolution_notes" TEXT,
    "opened_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "responded_at" TIMESTAMPTZ(6),
    "resolved_at" TIMESTAMPTZ(6),
    "closed_at" TIMESTAMPTZ(6),
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "incident_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."incident_ci" (
    "tenant_id" UUID NOT NULL,
    "incident_id" UUID NOT NULL,
    "ci_id" UUID NOT NULL,

    CONSTRAINT "incident_ci_pkey" PRIMARY KEY ("incident_id","ci_id")
);

-- CreateTable
CREATE TABLE "app"."problem" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "number" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "status" "app"."ProblemStatus" NOT NULL DEFAULT 'new',
    "priority" INTEGER NOT NULL DEFAULT 3,
    "group_id" UUID,
    "assignee_id" UUID,
    "service_id" UUID,
    "rca_method" TEXT,
    "rca" JSONB,
    "root_cause" TEXT,
    "workaround" TEXT,
    "fix_change_id" UUID,
    "opened_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolved_at" TIMESTAMPTZ(6),
    "closed_at" TIMESTAMPTZ(6),
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "problem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."known_error" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "number" INTEGER NOT NULL,
    "problem_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "symptoms" TEXT NOT NULL,
    "workaround" TEXT NOT NULL,
    "status" "app"."KnownErrorStatus" NOT NULL DEFAULT 'draft',
    "article_id" UUID,
    "published_at" TIMESTAMPTZ(6),
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "known_error_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."kb_article" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "number" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "language" TEXT NOT NULL DEFAULT 'ar',
    "category" TEXT,
    "status" "app"."KbArticleStatus" NOT NULL DEFAULT 'draft',
    "review_date" DATE,
    "author_id" UUID,
    "published_at" TIMESTAMPTZ(6),
    "views" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "kb_article_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."kb_link" (
    "tenant_id" UUID NOT NULL,
    "article_id" UUID NOT NULL,
    "record_type" "app"."ItsmRecordType" NOT NULL,
    "record_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "kb_link_pkey" PRIMARY KEY ("article_id","record_type","record_id")
);

-- CreateTable
CREATE TABLE "app"."change_request" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "number" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "type" "app"."ChangeType" NOT NULL,
    "category" TEXT NOT NULL,
    "justification" TEXT,
    "impact_assessment" TEXT,
    "risk_answers" JSONB NOT NULL DEFAULT '{}',
    "risk_score" INTEGER NOT NULL DEFAULT 0,
    "risk_level" "app"."RiskLevel" NOT NULL DEFAULT 'low',
    "implementation_plan" TEXT,
    "test_plan" TEXT,
    "rollback_plan" TEXT,
    "security_review_required" BOOLEAN NOT NULL DEFAULT false,
    "security_review_status" TEXT,
    "security_reviewer_id" UUID,
    "security_reviewed_at" TIMESTAMPTZ(6),
    "security_review_notes" TEXT,
    "planned_start" TIMESTAMPTZ(6),
    "planned_end" TIMESTAMPTZ(6),
    "actual_start" TIMESTAMPTZ(6),
    "actual_end" TIMESTAMPTZ(6),
    "status" "app"."ChangeStatus" NOT NULL DEFAULT 'draft',
    "requester_id" UUID NOT NULL,
    "change_manager_id" UUID,
    "implementer_id" UUID,
    "group_id" UUID,
    "service_id" UUID,
    "template_id" UUID,
    "release_id" UUID,
    "conflicts" JSONB,
    "outcome" TEXT,
    "pir" JSONB,
    "pir_completed_at" TIMESTAMPTZ(6),
    "pir_by_id" UUID,
    "submitted_at" TIMESTAMPTZ(6),
    "approved_at" TIMESTAMPTZ(6),
    "closed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "change_request_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."change_ci" (
    "tenant_id" UUID NOT NULL,
    "change_id" UUID NOT NULL,
    "ci_id" UUID NOT NULL,

    CONSTRAINT "change_ci_pkey" PRIMARY KEY ("change_id","ci_id")
);

-- CreateTable
CREATE TABLE "app"."standard_change_template" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" JSONB NOT NULL,
    "description" TEXT,
    "category" TEXT NOT NULL,
    "implementation_plan" TEXT NOT NULL,
    "test_plan" TEXT,
    "rollback_plan" TEXT NOT NULL,
    "risk_level" "app"."RiskLevel" NOT NULL DEFAULT 'low',
    "ci_classes" "app"."CiClass"[],
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "standard_change_template_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."change_approval" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "change_id" UUID NOT NULL,
    "meeting_id" UUID,
    "approver_id" UUID NOT NULL,
    "role" TEXT NOT NULL,
    "decision" TEXT NOT NULL,
    "reason" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "change_approval_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."cab_meeting" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "number" INTEGER NOT NULL,
    "group_id" UUID NOT NULL,
    "emergency" BOOLEAN NOT NULL DEFAULT false,
    "scheduled_at" TIMESTAMPTZ(6) NOT NULL,
    "duration_minutes" INTEGER NOT NULL DEFAULT 60,
    "location" TEXT,
    "chair_id" UUID,
    "status" "app"."CabMeetingStatus" NOT NULL DEFAULT 'planned',
    "attendees" UUID[],
    "minutes" TEXT,
    "minutes_published_at" TIMESTAMPTZ(6),
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "cab_meeting_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."cab_agenda_item" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "meeting_id" UUID NOT NULL,
    "change_id" UUID NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,
    "outcome" TEXT,
    "notes" TEXT,

    CONSTRAINT "cab_agenda_item_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."freeze_window" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "name" JSONB NOT NULL,
    "starts_at" TIMESTAMPTZ(6) NOT NULL,
    "ends_at" TIMESTAMPTZ(6) NOT NULL,
    "ci_classes" "app"."CiClass"[],
    "service_ids" UUID[],
    "reason" TEXT,
    "allow_emergency" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "freeze_window_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."release" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "number" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "version" TEXT NOT NULL,
    "description" TEXT,
    "planned_date" DATE,
    "deployed_at" TIMESTAMPTZ(6),
    "status" "app"."ReleaseStatus" NOT NULL DEFAULT 'planned',
    "owner_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "release_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."patch" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "number" INTEGER NOT NULL,
    "reference" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "vendor" TEXT NOT NULL,
    "product" TEXT,
    "severity" "app"."PatchSeverity" NOT NULL,
    "released_at" DATE NOT NULL,
    "target_date" DATE NOT NULL,
    "status" "app"."PatchStatus" NOT NULL DEFAULT 'open',
    "exception_reason" TEXT,
    "exception_approved_by_id" UUID,
    "exception_expires_at" DATE,
    "owner_id" UUID,
    "completed_at" TIMESTAMPTZ(6),
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "patch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."patch_deployment" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "patch_id" UUID NOT NULL,
    "ci_id" UUID NOT NULL,
    "status" "app"."PatchDeploymentStatus" NOT NULL DEFAULT 'pending',
    "deployed_at" TIMESTAMPTZ(6),
    "change_id" UUID,
    "notes" TEXT,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "patch_deployment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."catalog_item" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" JSONB NOT NULL,
    "description" JSONB NOT NULL,
    "category" TEXT NOT NULL,
    "form" JSONB NOT NULL DEFAULT '[]',
    "approval_steps" JSONB NOT NULL DEFAULT '[]',
    "fulfilment_group_id" UUID,
    "expected_days" INTEGER,
    "position" INTEGER NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "catalog_item_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."service_request" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "number" INTEGER NOT NULL,
    "item_id" UUID NOT NULL,
    "requester_id" UUID NOT NULL,
    "for_id" UUID,
    "answers" JSONB NOT NULL DEFAULT '{}',
    "status" "app"."RequestStatus" NOT NULL DEFAULT 'submitted',
    "approval_request_id" UUID,
    "group_id" UUID,
    "assignee_id" UUID,
    "fulfilment_notes" TEXT,
    "fulfilled_at" TIMESTAMPTZ(6),
    "closed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "service_request_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."itsm_control_tag" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "record_type" "app"."ItsmRecordType" NOT NULL,
    "record_id" UUID NOT NULL,
    "control_id" UUID NOT NULL,
    "origin" TEXT NOT NULL,
    "rule_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "itsm_control_tag_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."bridge_rule" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" JSONB NOT NULL,
    "record_type" "app"."ItsmRecordType" NOT NULL,
    "filter" JSONB NOT NULL DEFAULT '{}',
    "control_refs" TEXT[],
    "kpi_codes" TEXT[],
    "packages" BOOLEAN NOT NULL DEFAULT true,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "bridge_rule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."kpi_definition" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" JSONB NOT NULL,
    "description" JSONB,
    "unit" TEXT NOT NULL,
    "direction" TEXT NOT NULL,
    "target" DOUBLE PRECISION,
    "warning" DOUBLE PRECISION,
    "calculator" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "kpi_definition_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."kpi_control" (
    "tenant_id" UUID NOT NULL,
    "kpi_id" UUID NOT NULL,
    "control_id" UUID NOT NULL,

    CONSTRAINT "kpi_control_pkey" PRIMARY KEY ("kpi_id","control_id")
);

-- CreateTable
CREATE TABLE "app"."kpi_measurement" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "kpi_id" UUID NOT NULL,
    "period_start" DATE NOT NULL,
    "period_end" DATE NOT NULL,
    "value" DOUBLE PRECISION,
    "numerator" DOUBLE PRECISION,
    "denominator" DOUBLE PRECISION,
    "source" TEXT NOT NULL DEFAULT 'auto',
    "details" JSONB,
    "computed_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "kpi_measurement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."evidence_package" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "control_id" UUID NOT NULL,
    "rule_id" UUID,
    "period_start" DATE NOT NULL,
    "period_end" DATE NOT NULL,
    "status" "app"."PackageStatus" NOT NULL DEFAULT 'generated',
    "manifest" JSONB NOT NULL,
    "manifest_sha256" TEXT NOT NULL,
    "manifest_key" TEXT NOT NULL,
    "pdf_key" TEXT,
    "xlsx_key" TEXT NOT NULL,
    "evidence_id" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "generated_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "evidence_package_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."external_record_ref" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "source" TEXT NOT NULL,
    "external_id" TEXT NOT NULL,
    "record_type" "app"."ItsmRecordType" NOT NULL,
    "record_id" UUID NOT NULL,
    "hash" TEXT NOT NULL,
    "synced_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "external_record_ref_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."sync_run" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "source" TEXT NOT NULL,
    "record_type" "app"."ItsmRecordType" NOT NULL,
    "started_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finished_at" TIMESTAMPTZ(6),
    "created" INTEGER NOT NULL DEFAULT 0,
    "updated" INTEGER NOT NULL DEFAULT 0,
    "unchanged" INTEGER NOT NULL DEFAULT 0,
    "failed" INTEGER NOT NULL DEFAULT 0,
    "errors" JSONB NOT NULL DEFAULT '[]',

    CONSTRAINT "sync_run_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "business_calendar_tenant_id_code_key" ON "app"."business_calendar"("tenant_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "sla_policy_tenant_id_code_key" ON "app"."sla_policy"("tenant_id", "code");

-- CreateIndex
CREATE INDEX "sla_timer_tenant_id_stopped_at_breach_at_idx" ON "app"."sla_timer"("tenant_id", "stopped_at", "breach_at");

-- CreateIndex
CREATE UNIQUE INDEX "sla_timer_record_type_record_id_kind_key" ON "app"."sla_timer"("record_type", "record_id", "kind");

-- CreateIndex
CREATE INDEX "itsm_activity_record_type_record_id_created_at_idx" ON "app"."itsm_activity"("record_type", "record_id", "created_at");

-- CreateIndex
CREATE INDEX "configuration_item_tenant_id_ci_class_idx" ON "app"."configuration_item"("tenant_id", "ci_class");

-- CreateIndex
CREATE UNIQUE INDEX "configuration_item_tenant_id_name_key" ON "app"."configuration_item"("tenant_id", "name");

-- CreateIndex
CREATE INDEX "ci_relationship_to_id_idx" ON "app"."ci_relationship"("to_id");

-- CreateIndex
CREATE UNIQUE INDEX "ci_relationship_from_id_to_id_type_key" ON "app"."ci_relationship"("from_id", "to_id", "type");

-- CreateIndex
CREATE INDEX "cmdb_reconciliation_tenant_id_created_at_idx" ON "app"."cmdb_reconciliation"("tenant_id", "created_at");

-- CreateIndex
CREATE INDEX "incident_tenant_id_status_idx" ON "app"."incident"("tenant_id", "status");

-- CreateIndex
CREATE INDEX "incident_tenant_id_opened_at_idx" ON "app"."incident"("tenant_id", "opened_at");

-- CreateIndex
CREATE INDEX "incident_problem_id_idx" ON "app"."incident"("problem_id");

-- CreateIndex
CREATE UNIQUE INDEX "incident_tenant_id_number_key" ON "app"."incident"("tenant_id", "number");

-- CreateIndex
CREATE INDEX "incident_ci_ci_id_idx" ON "app"."incident_ci"("ci_id");

-- CreateIndex
CREATE INDEX "problem_tenant_id_status_idx" ON "app"."problem"("tenant_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "problem_tenant_id_number_key" ON "app"."problem"("tenant_id", "number");

-- CreateIndex
CREATE INDEX "known_error_problem_id_idx" ON "app"."known_error"("problem_id");

-- CreateIndex
CREATE UNIQUE INDEX "known_error_tenant_id_number_key" ON "app"."known_error"("tenant_id", "number");

-- CreateIndex
CREATE INDEX "kb_article_tenant_id_status_idx" ON "app"."kb_article"("tenant_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "kb_article_tenant_id_number_key" ON "app"."kb_article"("tenant_id", "number");

-- CreateIndex
CREATE INDEX "kb_link_record_type_record_id_idx" ON "app"."kb_link"("record_type", "record_id");

-- CreateIndex
CREATE INDEX "change_request_tenant_id_status_idx" ON "app"."change_request"("tenant_id", "status");

-- CreateIndex
CREATE INDEX "change_request_tenant_id_planned_start_idx" ON "app"."change_request"("tenant_id", "planned_start");

-- CreateIndex
CREATE UNIQUE INDEX "change_request_tenant_id_number_key" ON "app"."change_request"("tenant_id", "number");

-- CreateIndex
CREATE INDEX "change_ci_ci_id_idx" ON "app"."change_ci"("ci_id");

-- CreateIndex
CREATE UNIQUE INDEX "standard_change_template_tenant_id_code_key" ON "app"."standard_change_template"("tenant_id", "code");

-- CreateIndex
CREATE INDEX "change_approval_change_id_idx" ON "app"."change_approval"("change_id");

-- CreateIndex
CREATE INDEX "cab_meeting_tenant_id_scheduled_at_idx" ON "app"."cab_meeting"("tenant_id", "scheduled_at");

-- CreateIndex
CREATE UNIQUE INDEX "cab_meeting_tenant_id_number_key" ON "app"."cab_meeting"("tenant_id", "number");

-- CreateIndex
CREATE INDEX "cab_agenda_item_change_id_idx" ON "app"."cab_agenda_item"("change_id");

-- CreateIndex
CREATE UNIQUE INDEX "cab_agenda_item_meeting_id_change_id_key" ON "app"."cab_agenda_item"("meeting_id", "change_id");

-- CreateIndex
CREATE INDEX "freeze_window_tenant_id_starts_at_idx" ON "app"."freeze_window"("tenant_id", "starts_at");

-- CreateIndex
CREATE UNIQUE INDEX "release_tenant_id_number_key" ON "app"."release"("tenant_id", "number");

-- CreateIndex
CREATE INDEX "patch_tenant_id_status_idx" ON "app"."patch"("tenant_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "patch_tenant_id_number_key" ON "app"."patch"("tenant_id", "number");

-- CreateIndex
CREATE INDEX "patch_deployment_ci_id_idx" ON "app"."patch_deployment"("ci_id");

-- CreateIndex
CREATE UNIQUE INDEX "patch_deployment_patch_id_ci_id_key" ON "app"."patch_deployment"("patch_id", "ci_id");

-- CreateIndex
CREATE UNIQUE INDEX "catalog_item_tenant_id_code_key" ON "app"."catalog_item"("tenant_id", "code");

-- CreateIndex
CREATE INDEX "service_request_tenant_id_status_idx" ON "app"."service_request"("tenant_id", "status");

-- CreateIndex
CREATE INDEX "service_request_tenant_id_requester_id_idx" ON "app"."service_request"("tenant_id", "requester_id");

-- CreateIndex
CREATE UNIQUE INDEX "service_request_tenant_id_number_key" ON "app"."service_request"("tenant_id", "number");

-- CreateIndex
CREATE INDEX "itsm_control_tag_tenant_id_control_id_record_type_idx" ON "app"."itsm_control_tag"("tenant_id", "control_id", "record_type");

-- CreateIndex
CREATE UNIQUE INDEX "itsm_control_tag_record_type_record_id_control_id_key" ON "app"."itsm_control_tag"("record_type", "record_id", "control_id");

-- CreateIndex
CREATE UNIQUE INDEX "bridge_rule_tenant_id_code_key" ON "app"."bridge_rule"("tenant_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "kpi_definition_tenant_id_code_key" ON "app"."kpi_definition"("tenant_id", "code");

-- CreateIndex
CREATE INDEX "kpi_control_control_id_idx" ON "app"."kpi_control"("control_id");

-- CreateIndex
CREATE INDEX "kpi_measurement_tenant_id_period_start_idx" ON "app"."kpi_measurement"("tenant_id", "period_start");

-- CreateIndex
CREATE UNIQUE INDEX "kpi_measurement_kpi_id_period_start_key" ON "app"."kpi_measurement"("kpi_id", "period_start");

-- CreateIndex
CREATE INDEX "evidence_package_tenant_id_period_start_idx" ON "app"."evidence_package"("tenant_id", "period_start");

-- CreateIndex
CREATE UNIQUE INDEX "evidence_package_control_id_period_start_version_key" ON "app"."evidence_package"("control_id", "period_start", "version");

-- CreateIndex
CREATE UNIQUE INDEX "external_record_ref_tenant_id_source_record_type_external_i_key" ON "app"."external_record_ref"("tenant_id", "source", "record_type", "external_id");

-- CreateIndex
CREATE UNIQUE INDEX "external_record_ref_record_type_record_id_key" ON "app"."external_record_ref"("record_type", "record_id");

-- CreateIndex
CREATE INDEX "sync_run_tenant_id_started_at_idx" ON "app"."sync_run"("tenant_id", "started_at");

-- AddForeignKey
ALTER TABLE "app"."sla_policy" ADD CONSTRAINT "sla_policy_calendar_id_fkey" FOREIGN KEY ("calendar_id") REFERENCES "app"."business_calendar"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."sla_timer" ADD CONSTRAINT "sla_timer_policy_id_fkey" FOREIGN KEY ("policy_id") REFERENCES "app"."sla_policy"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."ci_relationship" ADD CONSTRAINT "ci_relationship_from_id_fkey" FOREIGN KEY ("from_id") REFERENCES "app"."configuration_item"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."ci_relationship" ADD CONSTRAINT "ci_relationship_to_id_fkey" FOREIGN KEY ("to_id") REFERENCES "app"."configuration_item"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."incident" ADD CONSTRAINT "incident_problem_id_fkey" FOREIGN KEY ("problem_id") REFERENCES "app"."problem"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."incident_ci" ADD CONSTRAINT "incident_ci_incident_id_fkey" FOREIGN KEY ("incident_id") REFERENCES "app"."incident"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."incident_ci" ADD CONSTRAINT "incident_ci_ci_id_fkey" FOREIGN KEY ("ci_id") REFERENCES "app"."configuration_item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."known_error" ADD CONSTRAINT "known_error_problem_id_fkey" FOREIGN KEY ("problem_id") REFERENCES "app"."problem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."kb_link" ADD CONSTRAINT "kb_link_article_id_fkey" FOREIGN KEY ("article_id") REFERENCES "app"."kb_article"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."change_request" ADD CONSTRAINT "change_request_template_id_fkey" FOREIGN KEY ("template_id") REFERENCES "app"."standard_change_template"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."change_request" ADD CONSTRAINT "change_request_release_id_fkey" FOREIGN KEY ("release_id") REFERENCES "app"."release"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."change_ci" ADD CONSTRAINT "change_ci_change_id_fkey" FOREIGN KEY ("change_id") REFERENCES "app"."change_request"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."change_ci" ADD CONSTRAINT "change_ci_ci_id_fkey" FOREIGN KEY ("ci_id") REFERENCES "app"."configuration_item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."change_approval" ADD CONSTRAINT "change_approval_change_id_fkey" FOREIGN KEY ("change_id") REFERENCES "app"."change_request"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."cab_agenda_item" ADD CONSTRAINT "cab_agenda_item_meeting_id_fkey" FOREIGN KEY ("meeting_id") REFERENCES "app"."cab_meeting"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."cab_agenda_item" ADD CONSTRAINT "cab_agenda_item_change_id_fkey" FOREIGN KEY ("change_id") REFERENCES "app"."change_request"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."patch_deployment" ADD CONSTRAINT "patch_deployment_patch_id_fkey" FOREIGN KEY ("patch_id") REFERENCES "app"."patch"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."patch_deployment" ADD CONSTRAINT "patch_deployment_ci_id_fkey" FOREIGN KEY ("ci_id") REFERENCES "app"."configuration_item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."service_request" ADD CONSTRAINT "service_request_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "app"."catalog_item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."itsm_control_tag" ADD CONSTRAINT "itsm_control_tag_control_id_fkey" FOREIGN KEY ("control_id") REFERENCES "app"."control"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."kpi_control" ADD CONSTRAINT "kpi_control_kpi_id_fkey" FOREIGN KEY ("kpi_id") REFERENCES "app"."kpi_definition"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."kpi_control" ADD CONSTRAINT "kpi_control_control_id_fkey" FOREIGN KEY ("control_id") REFERENCES "app"."control"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."kpi_measurement" ADD CONSTRAINT "kpi_measurement_kpi_id_fkey" FOREIGN KEY ("kpi_id") REFERENCES "app"."kpi_definition"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."evidence_package" ADD CONSTRAINT "evidence_package_control_id_fkey" FOREIGN KEY ("control_id") REFERENCES "app"."control"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ─── Checks Prisma cannot express ────────────────────────────────────────────

ALTER TABLE app.incident
  ADD CONSTRAINT incident_impact_range CHECK (impact BETWEEN 1 AND 3),
  ADD CONSTRAINT incident_urgency_range CHECK (urgency BETWEEN 1 AND 3),
  ADD CONSTRAINT incident_priority_range CHECK (priority BETWEEN 1 AND 4);
ALTER TABLE app.problem ADD CONSTRAINT problem_priority_range CHECK (priority BETWEEN 1 AND 4);
ALTER TABLE app.ci_relationship ADD CONSTRAINT ci_relationship_not_self CHECK (from_id <> to_id);
ALTER TABLE app.freeze_window ADD CONSTRAINT freeze_window_order CHECK (ends_at > starts_at);
ALTER TABLE app.change_request
  ADD CONSTRAINT change_request_window_order CHECK (planned_end IS NULL OR planned_start IS NULL OR planned_end > planned_start);
ALTER TABLE app.business_calendar
  ADD CONSTRAINT business_calendar_hours CHECK (day_start >= 0 AND day_end <= 1440 AND day_end > day_start);
ALTER TABLE app.sla_policy
  ADD CONSTRAINT sla_policy_targets CHECK (resolution_minutes > 0 AND (response_minutes IS NULL OR response_minutes > 0));
ALTER TABLE app.change_approval
  ADD CONSTRAINT change_approval_decision CHECK (decision IN ('approve', 'reject', 'abstain'));

-- ─── Segregation of duties: nobody approves their own change ─────────────────
-- The service checks this first (with a clear message); the trigger keeps it true for any writer.

CREATE FUNCTION app.change_approval_guard() RETURNS trigger
  LANGUAGE plpgsql AS $$
  DECLARE requester uuid;
  BEGIN
    SELECT requester_id INTO requester FROM app.change_request WHERE id = NEW.change_id;
    IF requester = NEW.approver_id AND NEW.decision <> 'abstain' THEN
      RAISE EXCEPTION 'change_approval_not_requester: the requester of a change cannot approve or reject it'
        USING ERRCODE = 'check_violation', CONSTRAINT = 'change_approval_not_requester';
    END IF;
    RETURN NEW;
  END $$;

CREATE TRIGGER change_approval_guard BEFORE INSERT ON app.change_approval
  FOR EACH ROW EXECUTE FUNCTION app.change_approval_guard();

-- ─── Evidence packages: generated files are write-once ───────────────────────

CREATE FUNCTION app.evidence_package_guard() RETURNS trigger
  LANGUAGE plpgsql AS $$
  BEGIN
    IF NEW.manifest_key IS DISTINCT FROM OLD.manifest_key OR NEW.manifest_sha256 IS DISTINCT FROM OLD.manifest_sha256
       OR NEW.xlsx_key IS DISTINCT FROM OLD.xlsx_key OR NEW.pdf_key IS DISTINCT FROM OLD.pdf_key
       OR NEW.manifest IS DISTINCT FROM OLD.manifest OR NEW.control_id IS DISTINCT FROM OLD.control_id
       OR NEW.period_start IS DISTINCT FROM OLD.period_start OR NEW.period_end IS DISTINCT FROM OLD.period_end
       OR NEW.version IS DISTINCT FROM OLD.version THEN
      RAISE EXCEPTION 'evidence_package_immutable: a generated evidence package cannot be changed; generate a new version'
        USING ERRCODE = 'check_violation', CONSTRAINT = 'evidence_package_immutable';
    END IF;
    RETURN NEW;
  END $$;

CREATE TRIGGER evidence_package_guard BEFORE UPDATE ON app.evidence_package
  FOR EACH ROW EXECUTE FUNCTION app.evidence_package_guard();

-- ─── Row-level security ──────────────────────────────────────────────────────

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'business_calendar', 'sla_policy', 'sla_timer', 'itsm_activity', 'configuration_item', 'ci_relationship',
    'cmdb_reconciliation', 'incident', 'incident_ci', 'problem', 'known_error', 'kb_article', 'kb_link',
    'change_request', 'change_ci', 'standard_change_template', 'change_approval', 'cab_meeting',
    'cab_agenda_item', 'freeze_window', 'release', 'patch', 'patch_deployment', 'catalog_item',
    'service_request', 'itsm_control_tag', 'bridge_rule', 'kpi_definition', 'kpi_control', 'kpi_measurement',
    'evidence_package', 'external_record_ref', 'sync_run'
  ] LOOP
    EXECUTE format('ALTER TABLE app.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON app.%I FOR ALL TO murshid_app
         USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id())', t);
  END LOOP;
END $$;

-- ─── Append-only records ─────────────────────────────────────────────────────

REVOKE UPDATE, DELETE, TRUNCATE ON app.itsm_activity, app.change_approval FROM murshid_app;
-- Packages are superseded by a new version, never deleted.
REVOKE DELETE, TRUNCATE ON app.evidence_package FROM murshid_app;

-- ─── Audit triggers ──────────────────────────────────────────────────────────
-- Not row-audited: sla_timer (clock bookkeeping, recomputed every sweep; breaches are recorded on
-- the record's activity), itsm_activity (an append-only log in its own right), kpi_measurement
-- (derived, recomputed), external_record_ref and sync_run (sync bookkeeping).
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'business_calendar', 'sla_policy', 'configuration_item', 'ci_relationship', 'incident', 'incident_ci',
    'problem', 'known_error', 'kb_link', 'change_request', 'change_ci', 'standard_change_template',
    'change_approval', 'cab_meeting', 'cab_agenda_item', 'freeze_window', 'release', 'patch',
    'patch_deployment', 'catalog_item', 'service_request', 'itsm_control_tag', 'bridge_rule',
    'kpi_definition', 'kpi_control'
  ] LOOP
    EXECUTE format(
      'CREATE TRIGGER audit_row AFTER INSERT OR UPDATE OR DELETE ON app.%I
         FOR EACH ROW EXECUTE FUNCTION app.audit_row()', t);
  END LOOP;
END $$;
-- Long bodies are kept out of the audit log; the rows themselves hold them.
CREATE TRIGGER audit_row AFTER INSERT OR UPDATE OR DELETE ON app.kb_article
  FOR EACH ROW EXECUTE FUNCTION app.audit_row('body');
CREATE TRIGGER audit_row AFTER INSERT OR UPDATE OR DELETE ON app.cmdb_reconciliation
  FOR EACH ROW EXECUTE FUNCTION app.audit_row('report');
CREATE TRIGGER audit_row AFTER INSERT OR UPDATE OR DELETE ON app.evidence_package
  FOR EACH ROW EXECUTE FUNCTION app.audit_row('manifest');
