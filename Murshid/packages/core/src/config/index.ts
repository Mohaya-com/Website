import { z } from "zod";

/** Empty strings in .env mean "not set". */
const optional = <T extends z.ZodType>(schema: T) =>
  z.preprocess((v) => (v === "" ? undefined : v), schema.optional());

/** Server configuration from the environment. See .env.example; nothing secret is defaulted in code. */
const ConfigSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  APP_URL: z.url().default("http://localhost:3100"),
  REDIS_URL: z.string().default("redis://localhost:6380"),
  BETTER_AUTH_SECRET: z.string().min(32, "BETTER_AUTH_SECRET must be at least 32 characters"),
  SESSION_IDLE_MINUTES: z.coerce.number().int().min(5).max(240).default(30),
  SESSION_ABSOLUTE_MINUTES: z.coerce
    .number()
    .int()
    .min(30)
    .max(24 * 60)
    .default(720),
  /** On unless explicitly turned off (development .env turns it off for the demo accounts). */
  MFA_REQUIRED_FOR_PRIVILEGED: z
    .enum(["true", "false"])
    .default("true")
    .transform((v) => v === "true"),
  LOCKOUT_MAX_ATTEMPTS: z.coerce.number().int().min(3).max(20).default(5),
  LOCKOUT_WINDOW_MINUTES: z.coerce.number().int().min(1).max(240).default(15),
  /** Extra origins Better Auth trusts: IdP endpoints for SSO discovery and token calls. */
  AUTH_TRUSTED_ORIGINS: z
    .string()
    .default("https://login.microsoftonline.com")
    .transform((v) =>
      v
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  // AI providers (docs/ARCHITECTURE.md §10). Keys are deployment-wide; tenants choose a provider.
  ANTHROPIC_API_KEY: optional(z.string().min(1)),
  ANTHROPIC_MODEL: z.string().default("claude-opus-5-5"),
  ANTHROPIC_BASE_URL: optional(z.url()),
  OPENAI_COMPAT_BASE_URL: optional(z.url()),
  OPENAI_COMPAT_MODEL: optional(z.string().min(1)),
  OPENAI_COMPAT_API_KEY: optional(z.string().min(1)),
  /** "hash" is a local, dependency-free embedder (keyword-like similarity); see ADR 0008. */
  EMBEDDINGS_PROVIDER: z.enum(["hash", "openai-compatible"]).default("hash"),
  EMBEDDINGS_BASE_URL: optional(z.url()),
  EMBEDDINGS_MODEL: optional(z.string().min(1)),
  EMBEDDINGS_API_KEY: optional(z.string().min(1)),
  // Evidence files (ARCHITECTURE §13): a local directory, or S3-compatible storage (MinIO in compose).
  STORAGE_DRIVER: z.enum(["fs", "s3"]).default("fs"),
  /** Relative paths resolve from the workspace root (the folder with pnpm-workspace.yaml). */
  STORAGE_FS_ROOT: z.string().default(".data/files"),
  S3_ENDPOINT: optional(z.url()),
  S3_REGION: z.string().default("us-east-1"),
  S3_BUCKET: z.string().default("murshid"),
  S3_ACCESS_KEY_ID: optional(z.string().min(1)),
  S3_SECRET_ACCESS_KEY: optional(z.string().min(1)),
  S3_FORCE_PATH_STYLE: z
    .enum(["true", "false"])
    .default("true")
    .transform((v) => v === "true"),
  S3_SSE: optional(z.enum(["AES256", "aws:kms"])),
  // Email (ARCHITECTURE §15). Without SMTP_HOST, email deliveries are recorded as skipped.
  SMTP_HOST: optional(z.string().min(1)),
  SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(1025),
  SMTP_SECURE: z
    .enum(["true", "false"])
    .default("false")
    .transform((v) => v === "true"),
  SMTP_USER: optional(z.string().min(1)),
  SMTP_PASSWORD: optional(z.string().min(1)),
  MAIL_FROM: z.string().default("Murshid <no-reply@murshid.example>"),
  /**
   * Microsoft Teams: "webhook" posts to the channel a tenant connects in Admin › Integrations
   * (falling back to the stub for tenants without one); "stub" only logs; "off" disables it.
   */
  TEAMS_MODE: z.enum(["webhook", "stub", "off"]).default("webhook"),
  /** Key ring for integration secrets: "kid:base64key,…" (32-byte keys). See ADR 0025. */
  SECRETS_KEYRING: optional(z.string().min(1)),
  /** The key new secrets are wrapped with; defaults to the last key in the ring. */
  SECRETS_ACTIVE_KEY: optional(z.string().min(1)),
  /** Hosts integrations may call: "servicenow.bank.example,.atlassian.net" (a leading dot allows subdomains). Empty: any host. */
  INTEGRATIONS_ALLOWED_HOSTS: z
    .string()
    .default("")
    .transform((v) =>
      v
        .split(",")
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean),
    ),
  /** Allow plain http:// integration URLs (local mocks in development and tests only). */
  INTEGRATIONS_ALLOW_HTTP: z
    .enum(["true", "false"])
    .default("false")
    .transform((v) => v === "true"),
  /** Requests per minute per signed-in person for the API and server actions (0 turns it off). */
  RATE_LIMIT_PER_MINUTE: z.coerce.number().int().min(0).max(100_000).default(600),
  /** Chromium for PDF reports (ITSM evidence packages). Empty: packages carry XLSX and JSON only. */
  PDF_CHROMIUM_PATH: optional(z.string().min(1)),
  AUTH_RATE_LIMIT: z
    .enum(["true", "false"])
    .default("true")
    .transform((v) => v === "true"),
});

export type Config = z.infer<typeof ConfigSchema>;

let cached: Config | undefined;

export function config(): Config {
  if (cached) return cached;
  const parsed = ConfigSchema.safeParse(process.env);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new Error(`Invalid configuration: ${problems}`);
  }
  if (parsed.data.NODE_ENV === "production" && parsed.data.BETTER_AUTH_SECRET.startsWith("dev-only")) {
    throw new Error("BETTER_AUTH_SECRET still has the development value; set a real secret in production.");
  }
  if (parsed.data.NODE_ENV === "production" && parsed.data.INTEGRATIONS_ALLOW_HTTP) {
    throw new Error("INTEGRATIONS_ALLOW_HTTP is for local development; integrations use HTTPS in production.");
  }
  cached = parsed.data;
  return cached;
}

/** For tests that change the environment. */
export function resetConfig(): void {
  cached = undefined;
}
