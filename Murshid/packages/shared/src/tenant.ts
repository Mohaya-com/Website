import { z } from "zod";
import { LOCALES } from "./locale";
import { RELAXABLE_SOD_RULES, type SodRuleId } from "./sod";

export const AI_PROVIDERS = ["anthropic", "openai-compatible", "mock", "disabled"] as const;
export type AiProviderSetting = (typeof AI_PROVIDERS)[number];
/** Providers that send data outside the deployment. */
export const EXTERNAL_AI_PROVIDERS: readonly AiProviderSetting[] = ["anthropic"];

/** Per-tenant settings stored in app.tenant.settings (jsonb). Unknown keys are dropped. */
export const TenantSettingsSchema = z.object({
  defaultLocale: z.enum(LOCALES).default("ar"),
  timeZone: z.string().default("Asia/Riyadh"),
  /** Working days, 0 = Sunday. Saudi default: Sunday to Thursday. */
  workweek: z.array(z.number().int().min(0).max(6)).default([0, 1, 2, 3, 4]),
  ai: z
    .object({
      /** "mock" gives deterministic demo answers and is refused outside demo tenants in production. */
      provider: z.enum(AI_PROVIDERS).default("disabled"),
      /** Overrides the deployment's default model for this provider. */
      model: z.string().max(100).nullable().default(null),
      /** When a Tenant Admin acknowledged that data leaves the deployment (external provider). */
      externalAcknowledgedAt: z.string().nullable().default(null),
      externalAcknowledgedById: z.string().nullable().default(null),
      redactPii: z.boolean().default(true),
      /** Input plus output tokens per calendar month; null means no quota. */
      monthlyTokenQuota: z.number().int().min(1000).nullable().default(null),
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
  maturity: z
    .object({
      /** How domain and framework levels are computed from control levels (ARCHITECTURE §9). */
      aggregation: z.enum(["mean", "min", "weighted"]).default("mean"),
      /** Weights for "weighted", keyed "<framework code>:<control code>"; missing controls weigh 1. */
      weights: z.record(z.string(), z.number().min(0).max(100)).default({}),
      /** Whether evidence-driven level changes apply at once or wait for an assessor. */
      evidenceChanges: z.enum(["auto", "confirm"]).default("auto"),
      /** Target level for controls that have none of their own. */
      defaultTarget: z.number().int().min(1).max(5).default(3),
    })
    .prefault({}),
  tasks: z
    .object({
      /** Local hour at which reminders and escalations are sent. */
      notifyHour: z.number().int().min(0).max(23).default(8),
      /** Days before an evidence record's valid-until date to warn its submitter. */
      evidenceExpiryWarningDays: z.number().int().min(1).max(90).default(14),
    })
    .prefault({}),
  /** Smart assignment (ARCHITECTURE §12). Weights are relative; they need not sum to 100. */
  assignment: z
    .object({
      weights: z
        .object({
          skill: z.number().min(0).max(100).default(30),
          certification: z.number().min(0).max(100).default(15),
          fit: z.number().min(0).max(100).default(15),
          workload: z.number().min(0).max(100).default(20),
          onTime: z.number().min(0).max(100).default(15),
          continuity: z.number().min(0).max(100).default(5),
        })
        .prefault({}),
      /** Exclude people whose load would pass this share of capacity (1.2 = 120%). */
      capacityCap: z.number().min(0.5).max(3).default(1.2),
      horizonWeeks: z.number().int().min(1).max(12).default(4),
    })
    .prefault({}),
  teamHealth: z
    .object({
      overloaded: z.number().min(0.5).max(3).default(1),
      burnout: z.number().min(0.5).max(3).default(1.2),
      burnoutWeeks: z.number().int().min(2).max(8).default(3),
      overdueTasks: z.number().int().min(1).max(50).default(3),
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
