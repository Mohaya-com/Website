-- Indexes the Phase 6 load test asked for (docs/load/phase6-load.md): SLA timers by record (the
-- unique index leads with record_type, an enum), tasks done in a period, and tasks created in one.

-- DropIndex
DROP INDEX "app"."task_tenant_id_status_idx";

-- CreateIndex
CREATE INDEX "sla_timer_record_id_idx" ON "app"."sla_timer"("record_id");

-- CreateIndex
CREATE INDEX "task_tenant_id_status_completed_at_idx" ON "app"."task"("tenant_id", "status", "completed_at");

-- CreateIndex
CREATE INDEX "task_tenant_id_created_at_idx" ON "app"."task"("tenant_id", "created_at");
