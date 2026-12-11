// Deno-only: reads Edge Function secrets. Never import from browser code.
const DEV_HMAC_KEY = "dev-only-identity-hmac-key-not-secret";

export function env(name: string, fallback?: string): string {
  const v = Deno.env.get(name) ?? fallback;
  if (v === undefined || v === "") throw new Error(`missing env ${name}`);
  return v;
}

export const config = {
  supabaseUrl: () => env("SUPABASE_URL"),
  anonKey: () => env("SUPABASE_ANON_KEY"),
  serviceKey: () => env("SUPABASE_SERVICE_ROLE_KEY"),
  compoundSlug: () => env("COMPOUND_SLUG", "mohaya"),
  allowedOrigins: () => env("ALLOWED_ORIGINS", "http://localhost:5173").split(",").map((s) => s.trim()),
  /** The dev key is only allowed when APP_ENV=development. Staging/production must set a secret. */
  hmacKey: () => {
    const k = Deno.env.get("IDENTITY_HMAC_KEY");
    if (k) return k;
    if (Deno.env.get("APP_ENV") === "development") return DEV_HMAC_KEY;
    throw new Error("IDENTITY_HMAC_KEY is not set");
  },
  encKey: () => Deno.env.get("IDENTITY_ENC_KEY") ?? null,
};
