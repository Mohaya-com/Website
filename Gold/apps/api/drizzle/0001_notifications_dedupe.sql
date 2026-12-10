DROP INDEX "notifications_dedupe_idx";--> statement-breakpoint
ALTER TABLE "notifications" ADD COLUMN "seq" bigserial NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "notifications_dedupe_uq" ON "notifications" USING btree ("dedupe_key","device_id");--> statement-breakpoint
CREATE INDEX "push_device_idx" ON "push_subscriptions" USING btree ("device_id");