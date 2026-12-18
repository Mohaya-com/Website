-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "app";

-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "auth";

-- CreateEnum
CREATE TYPE "app"."TenantStatus" AS ENUM ('active', 'suspended', 'archived');

-- CreateEnum
CREATE TYPE "app"."MembershipStatus" AS ENUM ('invited', 'active', 'suspended', 'left');

-- CreateEnum
CREATE TYPE "app"."ScopeType" AS ENUM ('tenant', 'framework', 'domain', 'department', 'group');

-- CreateEnum
CREATE TYPE "app"."GroupKind" AS ENUM ('team', 'assignment_group', 'cab', 'pmo', 'committee');

-- CreateEnum
CREATE TYPE "app"."GroupRole" AS ENUM ('lead', 'member');

-- CreateEnum
CREATE TYPE "app"."SsoProtocol" AS ENUM ('oidc', 'saml');

-- CreateEnum
CREATE TYPE "app"."FrameworkStatus" AS ENUM ('draft', 'published', 'retired');

-- CreateEnum
CREATE TYPE "app"."TextStatus" AS ENUM ('official', 'working', 'pending');

-- CreateEnum
CREATE TYPE "app"."RequirementType" AS ENUM ('governance', 'policy', 'process', 'technical', 'reporting');

-- CreateEnum
CREATE TYPE "app"."MappingRelation" AS ENUM ('equivalent', 'partial', 'related');

-- CreateEnum
CREATE TYPE "app"."MappingOrigin" AS ENUM ('pack', 'curated', 'ai_suggested');

-- CreateTable
CREATE TABLE "auth"."user" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "email_verified" BOOLEAN NOT NULL DEFAULT false,
    "image" TEXT,
    "two_factor_enabled" BOOLEAN DEFAULT false,
    "locale" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "auth"."session" (
    "id" UUID NOT NULL,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "token" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "ip_address" TEXT,
    "user_agent" TEXT,
    "user_id" UUID NOT NULL,

    CONSTRAINT "session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "auth"."account" (
    "id" UUID NOT NULL,
    "account_id" TEXT NOT NULL,
    "provider_id" TEXT NOT NULL,
    "user_id" UUID NOT NULL,
    "access_token" TEXT,
    "refresh_token" TEXT,
    "id_token" TEXT,
    "access_token_expires_at" TIMESTAMPTZ(6),
    "refresh_token_expires_at" TIMESTAMPTZ(6),
    "scope" TEXT,
    "password" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "account_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "auth"."verification" (
    "id" UUID NOT NULL,
    "identifier" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "verification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "auth"."two_factor" (
    "id" UUID NOT NULL,
    "secret" TEXT NOT NULL,
    "backup_codes" TEXT NOT NULL,
    "user_id" UUID NOT NULL,
    "verified" BOOLEAN DEFAULT false,
    "failed_verification_count" INTEGER DEFAULT 0,
    "locked_until" TIMESTAMPTZ(6),

    CONSTRAINT "two_factor_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "auth"."sso_provider" (
    "id" UUID NOT NULL,
    "issuer" TEXT NOT NULL,
    "oidc_config" TEXT,
    "saml_config" TEXT,
    "user_id" UUID NOT NULL,
    "provider_id" TEXT NOT NULL,
    "organization_id" TEXT,
    "domain" TEXT NOT NULL,

    CONSTRAINT "sso_provider_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."tenant" (
    "id" UUID NOT NULL,
    "slug" TEXT NOT NULL,
    "name" JSONB NOT NULL,
    "status" "app"."TenantStatus" NOT NULL DEFAULT 'active',
    "settings" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tenant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."platform_admin" (
    "user_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "platform_admin_pkey" PRIMARY KEY ("user_id")
);

-- CreateTable
CREATE TABLE "app"."tenant_membership" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "status" "app"."MembershipStatus" NOT NULL DEFAULT 'active',
    "department_id" UUID,
    "manager_id" UUID,
    "job_title" JSONB,
    "employee_number" TEXT,
    "is_external" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tenant_membership_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."department" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" JSONB NOT NULL,
    "parent_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "department_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."role" (
    "id" UUID NOT NULL,
    "tenant_id" UUID,
    "key" TEXT NOT NULL,
    "name" JSONB NOT NULL,
    "description" JSONB,
    "permissions" TEXT[],
    "is_system" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "role_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."role_assignment" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "membership_id" UUID NOT NULL,
    "role_id" UUID NOT NULL,
    "scope_type" "app"."ScopeType" NOT NULL DEFAULT 'tenant',
    "scope_id" UUID,
    "granted_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "role_assignment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."user_group" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" JSONB NOT NULL,
    "kind" "app"."GroupKind" NOT NULL DEFAULT 'team',
    "description" JSONB,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_group_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."group_member" (
    "tenant_id" UUID NOT NULL,
    "group_id" UUID NOT NULL,
    "membership_id" UUID NOT NULL,
    "role" "app"."GroupRole" NOT NULL DEFAULT 'member',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "group_member_pkey" PRIMARY KEY ("group_id","membership_id")
);

-- CreateTable
CREATE TABLE "app"."skill" (
    "id" UUID NOT NULL,
    "tenant_id" UUID,
    "key" TEXT NOT NULL,
    "name" JSONB NOT NULL,
    "category" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "skill_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."user_profile" (
    "membership_id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "capacity_hours_per_week" INTEGER NOT NULL DEFAULT 40,
    "availability" JSONB NOT NULL DEFAULT '[]',
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_profile_pkey" PRIMARY KEY ("membership_id")
);

-- CreateTable
CREATE TABLE "app"."profile_skill" (
    "tenant_id" UUID NOT NULL,
    "membership_id" UUID NOT NULL,
    "skill_id" UUID NOT NULL,
    "level" INTEGER NOT NULL,

    CONSTRAINT "profile_skill_pkey" PRIMARY KEY ("membership_id","skill_id")
);

-- CreateTable
CREATE TABLE "app"."certification" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "membership_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "issued_at" DATE,
    "expires_at" DATE,

    CONSTRAINT "certification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."tenant_sso_config" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "provider_id" TEXT NOT NULL,
    "protocol" "app"."SsoProtocol" NOT NULL,
    "display_name" JSONB NOT NULL,
    "email_domains" TEXT[],
    "group_role_map" JSONB NOT NULL DEFAULT '{}',
    "jit_default_role_key" TEXT NOT NULL DEFAULT 'task_executor',
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tenant_sso_config_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."break_glass_grant" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "platform_user_id" UUID NOT NULL,
    "reason" TEXT NOT NULL,
    "starts_at" TIMESTAMPTZ(6) NOT NULL,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "revoked_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "break_glass_grant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."framework" (
    "id" UUID NOT NULL,
    "tenant_id" UUID,
    "code" TEXT NOT NULL,
    "version" TEXT NOT NULL,
    "name" JSONB NOT NULL,
    "issuer" JSONB NOT NULL,
    "description" JSONB,
    "status" "app"."FrameworkStatus" NOT NULL DEFAULT 'published',
    "is_stub" BOOLEAN NOT NULL DEFAULT false,
    "effective_date" DATE,
    "supersedes_id" UUID,
    "pack_hash" TEXT NOT NULL,
    "source_note" TEXT,
    "imported_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "framework_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."framework_domain" (
    "id" UUID NOT NULL,
    "tenant_id" UUID,
    "framework_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "title" JSONB NOT NULL,
    "title_status" "app"."TextStatus" NOT NULL DEFAULT 'pending',
    "sort_order" INTEGER NOT NULL,

    CONSTRAINT "framework_domain_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."control" (
    "id" UUID NOT NULL,
    "tenant_id" UUID,
    "framework_id" UUID NOT NULL,
    "domain_id" UUID NOT NULL,
    "parent_id" UUID,
    "code" TEXT NOT NULL,
    "title" JSONB NOT NULL,
    "title_status" "app"."TextStatus" NOT NULL DEFAULT 'pending',
    "principle" JSONB,
    "objective" JSONB,
    "text_status" "app"."TextStatus" NOT NULL DEFAULT 'pending',
    "sort_order" INTEGER NOT NULL,

    CONSTRAINT "control_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."control_requirement" (
    "id" UUID NOT NULL,
    "tenant_id" UUID,
    "framework_id" UUID NOT NULL,
    "control_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "type" "app"."RequirementType" NOT NULL DEFAULT 'process',
    "text" JSONB NOT NULL,
    "text_status" "app"."TextStatus" NOT NULL DEFAULT 'pending',
    "evidence_hints" TEXT[],
    "sort_order" INTEGER NOT NULL,

    CONSTRAINT "control_requirement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."control_mapping" (
    "id" UUID NOT NULL,
    "tenant_id" UUID,
    "from_control_id" UUID NOT NULL,
    "to_control_id" UUID,
    "to_ref" TEXT NOT NULL,
    "relation" "app"."MappingRelation" NOT NULL,
    "strength" DOUBLE PRECISION,
    "origin" "app"."MappingOrigin" NOT NULL DEFAULT 'pack',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "control_mapping_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."maturity_model" (
    "id" UUID NOT NULL,
    "tenant_id" UUID,
    "framework_id" UUID NOT NULL,
    "name" JSONB NOT NULL,

    CONSTRAINT "maturity_model_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."maturity_level" (
    "id" UUID NOT NULL,
    "tenant_id" UUID,
    "model_id" UUID NOT NULL,
    "level" INTEGER NOT NULL,
    "name" JSONB NOT NULL,
    "description" JSONB,
    "text_status" "app"."TextStatus" NOT NULL DEFAULT 'pending',

    CONSTRAINT "maturity_level_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."maturity_criterion" (
    "id" UUID NOT NULL,
    "tenant_id" UUID,
    "model_id" UUID NOT NULL,
    "level_id" UUID NOT NULL,
    "control_id" UUID,
    "code" TEXT NOT NULL,
    "text" JSONB NOT NULL,
    "text_status" "app"."TextStatus" NOT NULL DEFAULT 'pending',
    "evidence_types" TEXT[],
    "sort_order" INTEGER NOT NULL,

    CONSTRAINT "maturity_criterion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."framework_import" (
    "id" UUID NOT NULL,
    "tenant_id" UUID,
    "framework_id" UUID,
    "code" TEXT NOT NULL,
    "version" TEXT NOT NULL,
    "file_name" TEXT NOT NULL,
    "pack_hash" TEXT NOT NULL,
    "dry_run" BOOLEAN NOT NULL,
    "diff" JSONB NOT NULL,
    "imported_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "framework_import_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."outbox_event" (
    "id" UUID NOT NULL,
    "tenant_id" UUID,
    "type" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "available_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "claimed_at" TIMESTAMPTZ(6),
    "processed_at" TIMESTAMPTZ(6),
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "last_error" TEXT,

    CONSTRAINT "outbox_event_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."notification" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "membership_id" UUID NOT NULL,
    "type" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "read_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."audit_log" (
    "id" BIGSERIAL NOT NULL,
    "tenant_id" UUID,
    "occurred_at" TIMESTAMPTZ(6) NOT NULL,
    "actor_type" TEXT NOT NULL,
    "actor_id" UUID,
    "request_id" TEXT,
    "action" TEXT NOT NULL,
    "entity_type" TEXT,
    "entity_id" TEXT,
    "before" JSONB,
    "after" JSONB,
    "changed_fields" TEXT[],
    "reason" TEXT,
    "metadata" JSONB,
    "ip" INET,
    "user_agent" TEXT,
    "prev_hash" BYTEA,
    "hash" BYTEA NOT NULL,

    CONSTRAINT "audit_log_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "user_email_key" ON "auth"."user"("email");

-- CreateIndex
CREATE UNIQUE INDEX "session_token_key" ON "auth"."session"("token");

-- CreateIndex
CREATE INDEX "session_user_id_idx" ON "auth"."session"("user_id");

-- CreateIndex
CREATE INDEX "account_user_id_idx" ON "auth"."account"("user_id");

-- CreateIndex
CREATE INDEX "verification_identifier_idx" ON "auth"."verification"("identifier");

-- CreateIndex
CREATE INDEX "two_factor_user_id_idx" ON "auth"."two_factor"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "sso_provider_provider_id_key" ON "auth"."sso_provider"("provider_id");

-- CreateIndex
CREATE UNIQUE INDEX "tenant_slug_key" ON "app"."tenant"("slug");

-- CreateIndex
CREATE INDEX "tenant_membership_user_id_idx" ON "app"."tenant_membership"("user_id");

-- CreateIndex
CREATE INDEX "tenant_membership_tenant_id_department_id_idx" ON "app"."tenant_membership"("tenant_id", "department_id");

-- CreateIndex
CREATE UNIQUE INDEX "tenant_membership_tenant_id_user_id_key" ON "app"."tenant_membership"("tenant_id", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "department_tenant_id_code_key" ON "app"."department"("tenant_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "role_tenant_id_key_key" ON "app"."role"("tenant_id", "key") NULLS NOT DISTINCT;

-- CreateIndex
CREATE INDEX "role_assignment_tenant_id_membership_id_idx" ON "app"."role_assignment"("tenant_id", "membership_id");

-- CreateIndex
CREATE UNIQUE INDEX "role_assignment_membership_id_role_id_scope_type_scope_id_key" ON "app"."role_assignment"("membership_id", "role_id", "scope_type", "scope_id") NULLS NOT DISTINCT;

-- CreateIndex
CREATE UNIQUE INDEX "user_group_tenant_id_code_key" ON "app"."user_group"("tenant_id", "code");

-- CreateIndex
CREATE INDEX "group_member_tenant_id_membership_id_idx" ON "app"."group_member"("tenant_id", "membership_id");

-- CreateIndex
CREATE UNIQUE INDEX "skill_tenant_id_key_key" ON "app"."skill"("tenant_id", "key") NULLS NOT DISTINCT;

-- CreateIndex
CREATE INDEX "user_profile_tenant_id_idx" ON "app"."user_profile"("tenant_id");

-- CreateIndex
CREATE INDEX "profile_skill_tenant_id_skill_id_idx" ON "app"."profile_skill"("tenant_id", "skill_id");

-- CreateIndex
CREATE INDEX "certification_tenant_id_code_idx" ON "app"."certification"("tenant_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "certification_membership_id_code_key" ON "app"."certification"("membership_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "tenant_sso_config_provider_id_key" ON "app"."tenant_sso_config"("provider_id");

-- CreateIndex
CREATE INDEX "tenant_sso_config_tenant_id_idx" ON "app"."tenant_sso_config"("tenant_id");

-- CreateIndex
CREATE INDEX "break_glass_grant_tenant_id_platform_user_id_idx" ON "app"."break_glass_grant"("tenant_id", "platform_user_id");

-- CreateIndex
CREATE UNIQUE INDEX "framework_tenant_id_code_version_key" ON "app"."framework"("tenant_id", "code", "version") NULLS NOT DISTINCT;

-- CreateIndex
CREATE UNIQUE INDEX "framework_domain_framework_id_code_key" ON "app"."framework_domain"("framework_id", "code");

-- CreateIndex
CREATE INDEX "control_domain_id_idx" ON "app"."control"("domain_id");

-- CreateIndex
CREATE UNIQUE INDEX "control_framework_id_code_key" ON "app"."control"("framework_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "control_requirement_control_id_code_key" ON "app"."control_requirement"("control_id", "code");

-- CreateIndex
CREATE INDEX "control_mapping_to_ref_idx" ON "app"."control_mapping"("to_ref");

-- CreateIndex
CREATE UNIQUE INDEX "control_mapping_from_control_id_to_ref_key" ON "app"."control_mapping"("from_control_id", "to_ref");

-- CreateIndex
CREATE UNIQUE INDEX "maturity_model_framework_id_key" ON "app"."maturity_model"("framework_id");

-- CreateIndex
CREATE UNIQUE INDEX "maturity_level_model_id_level_key" ON "app"."maturity_level"("model_id", "level");

-- CreateIndex
CREATE UNIQUE INDEX "maturity_criterion_model_id_code_key" ON "app"."maturity_criterion"("model_id", "code");

-- CreateIndex
CREATE INDEX "framework_import_tenant_id_code_idx" ON "app"."framework_import"("tenant_id", "code");

-- CreateIndex
CREATE INDEX "outbox_event_processed_at_available_at_idx" ON "app"."outbox_event"("processed_at", "available_at");

-- CreateIndex
CREATE INDEX "notification_tenant_id_membership_id_read_at_idx" ON "app"."notification"("tenant_id", "membership_id", "read_at");

-- CreateIndex
CREATE INDEX "audit_log_tenant_id_id_idx" ON "app"."audit_log"("tenant_id", "id" DESC);

-- CreateIndex
CREATE INDEX "audit_log_tenant_id_entity_type_entity_id_idx" ON "app"."audit_log"("tenant_id", "entity_type", "entity_id");

-- CreateIndex
CREATE INDEX "audit_log_tenant_id_actor_id_idx" ON "app"."audit_log"("tenant_id", "actor_id");

-- AddForeignKey
ALTER TABLE "auth"."session" ADD CONSTRAINT "session_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "auth"."user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "auth"."account" ADD CONSTRAINT "account_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "auth"."user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "auth"."two_factor" ADD CONSTRAINT "two_factor_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "auth"."user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "auth"."sso_provider" ADD CONSTRAINT "sso_provider_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "auth"."user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."platform_admin" ADD CONSTRAINT "platform_admin_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "auth"."user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."tenant_membership" ADD CONSTRAINT "tenant_membership_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "app"."tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."tenant_membership" ADD CONSTRAINT "tenant_membership_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "auth"."user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."tenant_membership" ADD CONSTRAINT "tenant_membership_department_id_fkey" FOREIGN KEY ("department_id") REFERENCES "app"."department"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."tenant_membership" ADD CONSTRAINT "tenant_membership_manager_id_fkey" FOREIGN KEY ("manager_id") REFERENCES "app"."tenant_membership"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."department" ADD CONSTRAINT "department_parent_id_fkey" FOREIGN KEY ("parent_id") REFERENCES "app"."department"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."role_assignment" ADD CONSTRAINT "role_assignment_membership_id_fkey" FOREIGN KEY ("membership_id") REFERENCES "app"."tenant_membership"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."role_assignment" ADD CONSTRAINT "role_assignment_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "app"."role"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."group_member" ADD CONSTRAINT "group_member_group_id_fkey" FOREIGN KEY ("group_id") REFERENCES "app"."user_group"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."group_member" ADD CONSTRAINT "group_member_membership_id_fkey" FOREIGN KEY ("membership_id") REFERENCES "app"."tenant_membership"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."user_profile" ADD CONSTRAINT "user_profile_membership_id_fkey" FOREIGN KEY ("membership_id") REFERENCES "app"."tenant_membership"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."profile_skill" ADD CONSTRAINT "profile_skill_membership_id_fkey" FOREIGN KEY ("membership_id") REFERENCES "app"."tenant_membership"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."profile_skill" ADD CONSTRAINT "profile_skill_skill_id_fkey" FOREIGN KEY ("skill_id") REFERENCES "app"."skill"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."certification" ADD CONSTRAINT "certification_membership_id_fkey" FOREIGN KEY ("membership_id") REFERENCES "app"."tenant_membership"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."framework" ADD CONSTRAINT "framework_supersedes_id_fkey" FOREIGN KEY ("supersedes_id") REFERENCES "app"."framework"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."framework_domain" ADD CONSTRAINT "framework_domain_framework_id_fkey" FOREIGN KEY ("framework_id") REFERENCES "app"."framework"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."control" ADD CONSTRAINT "control_framework_id_fkey" FOREIGN KEY ("framework_id") REFERENCES "app"."framework"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."control" ADD CONSTRAINT "control_domain_id_fkey" FOREIGN KEY ("domain_id") REFERENCES "app"."framework_domain"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."control" ADD CONSTRAINT "control_parent_id_fkey" FOREIGN KEY ("parent_id") REFERENCES "app"."control"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."control_requirement" ADD CONSTRAINT "control_requirement_control_id_fkey" FOREIGN KEY ("control_id") REFERENCES "app"."control"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."control_mapping" ADD CONSTRAINT "control_mapping_from_control_id_fkey" FOREIGN KEY ("from_control_id") REFERENCES "app"."control"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."control_mapping" ADD CONSTRAINT "control_mapping_to_control_id_fkey" FOREIGN KEY ("to_control_id") REFERENCES "app"."control"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."maturity_model" ADD CONSTRAINT "maturity_model_framework_id_fkey" FOREIGN KEY ("framework_id") REFERENCES "app"."framework"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."maturity_level" ADD CONSTRAINT "maturity_level_model_id_fkey" FOREIGN KEY ("model_id") REFERENCES "app"."maturity_model"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."maturity_criterion" ADD CONSTRAINT "maturity_criterion_model_id_fkey" FOREIGN KEY ("model_id") REFERENCES "app"."maturity_model"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."maturity_criterion" ADD CONSTRAINT "maturity_criterion_level_id_fkey" FOREIGN KEY ("level_id") REFERENCES "app"."maturity_level"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."maturity_criterion" ADD CONSTRAINT "maturity_criterion_control_id_fkey" FOREIGN KEY ("control_id") REFERENCES "app"."control"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."notification" ADD CONSTRAINT "notification_membership_id_fkey" FOREIGN KEY ("membership_id") REFERENCES "app"."tenant_membership"("id") ON DELETE CASCADE ON UPDATE CASCADE;
