-- AlterTable
ALTER TABLE "app"."evidence" ADD COLUMN     "document_type" TEXT;

-- CreateTable
CREATE TABLE "app"."domain_responsibility" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "framework_code" TEXT NOT NULL,
    "domain_code" TEXT NOT NULL,
    "group_id" UUID,
    "owner_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "domain_responsibility_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."document_exemption" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "framework_code" TEXT NOT NULL,
    "control_code" TEXT NOT NULL,
    "document_type" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "decided_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "document_exemption_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "domain_responsibility_tenant_id_framework_code_domain_code_key" ON "app"."domain_responsibility"("tenant_id", "framework_code", "domain_code");

-- CreateIndex
CREATE UNIQUE INDEX "document_exemption_tenant_id_framework_code_control_code_do_key" ON "app"."document_exemption"("tenant_id", "framework_code", "control_code", "document_type");

-- AddForeignKey
ALTER TABLE "app"."domain_responsibility" ADD CONSTRAINT "domain_responsibility_group_id_fkey" FOREIGN KEY ("group_id") REFERENCES "app"."user_group"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."domain_responsibility" ADD CONSTRAINT "domain_responsibility_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "app"."tenant_membership"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- ─── Row-level security ──────────────────────────────────────────────────────

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['domain_responsibility', 'document_exemption'] LOOP
    EXECUTE format('ALTER TABLE app.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON app.%I FOR ALL TO murshid_app
         USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id())', t);
    EXECUTE format(
      'CREATE TRIGGER audit_row AFTER INSERT OR UPDATE OR DELETE ON app.%I
         FOR EACH ROW EXECUTE FUNCTION app.audit_row()', t);
  END LOOP;
END $$;
