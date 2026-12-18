import { z } from "zod";
import { LOCALES } from "./locale";
import { RELAXABLE_SOD_RULES, type SodRuleId } from "./sod";

/** Per-tenant settings stored in app.tenant.settings (jsonb). Unknown keys are dropped. */
export const TenantSettingsSchema = z.object({
  defaultLocale: z.enum(LOCALES).default("ar"),
  timeZone: z.string().default("Asia/Riyadh"),
  /** Working days, 0 = Sunday. Saudi default: Sunday to Thursday. */
  workweek: z.array(z.number().int().min(0).max(6)).default([0, 1, 2, 3, 4]),
  ai: z
    .object({
      provider: z.enum(["anthropic", "openai-compatible", "disabled"]).default("disabled"),
      /** When a Tenant Admin acknowledged that data leaves the deployment (external provider). */
      externalAcknowledgedAt: z.string().nullable().default(null),
      redactPii: z.boolean().default(true),
    })
    .prefault({}),
  session: z
    .object({
      /** Stricter idle timeout for this tenant than the platform default, in minutes. */
      idleMinutes: z.number().int().min(5).max(240).nullable().default(null),
    })
    .prefault({}),
  sod: z
    .object({
      /** Relaxable segregation-of-duties rules switched off by a Tenant Admin. */
      relaxed: z.array(z.enum(RELAXABLE_SOD_RULES as [SodRuleId, ...SodRuleId[]])).default([]),
    })
    .prefault({}),
  /** Demo tenants show a banner on every screen. */
  isDemo: z.boolean().default(false),
});

export type TenantSettings = z.infer<typeof TenantSettingsSchema>;

export function parseTenantSettings(value: unknown): TenantSettings {
  const parsed = TenantSettingsSchema.safeParse(value ?? {});
  return parsed.success ? parsed.data : TenantSettingsSchema.parse({});
}
