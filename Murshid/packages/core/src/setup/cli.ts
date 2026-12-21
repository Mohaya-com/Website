/**
 * `pnpm provision`: prepares a real installation (docs/ops/INSTALL.md, step 6). Needs the owner,
 * app and platform database URLs and BETTER_AUTH_SECRET.
 *
 *   pnpm provision --tenant <slug> --name-ar "<Arabic name>" --name-en "<English name>" \
 *     --admin-email <email> --admin-name "<name>" \
 *     [--platform-admin-email <email> --platform-admin-name "<name>"] [--reset-passwords]
 *
 * Passwords come from PROVISION_ADMIN_PASSWORD and PROVISION_PLATFORM_ADMIN_PASSWORD (at least
 * 12 characters), and are needed only to create a person or with --reset-passwords. In a terminal,
 * a missing one is generated and shown once; elsewhere (a job whose output goes to a log) nothing
 * is generated.
 */
import { disconnectAll } from "@murshid/db";
import { randomBytes } from "node:crypto";
import { closeRedis } from "../auth";
import { provision, type ProvisionInput } from "./index";

function flag(name: string): string | undefined {
  const at = process.argv.indexOf(`--${name}`);
  return at >= 0 ? process.argv[at + 1] : undefined;
}

/**
 * The password from the environment; in a terminal, a generated one (shown at the end if it was
 * used). Elsewhere none: enough for people who already exist, and provision() says when it isn't.
 */
const generated = new Map<string, string>();
function password(variable: string, email: string): string | undefined {
  const given = process.env[variable];
  if (given) return given;
  if (!process.stdout.isTTY) return undefined;
  const value = randomBytes(18).toString("base64url");
  generated.set(email.trim().toLowerCase(), value);
  return value;
}

async function main() {
  const input: ProvisionInput = { resetPasswords: process.argv.includes("--reset-passwords") };
  const slug = flag("tenant");
  if (slug) {
    const [ar, en, email, name] = [flag("name-ar"), flag("name-en"), flag("admin-email"), flag("admin-name")];
    if (!ar || !en || !email || !name) throw new Error("--tenant needs --name-ar, --name-en, --admin-email and --admin-name");
    input.tenant = { slug, name: { ar, en }, admin: { email, name, password: password("PROVISION_ADMIN_PASSWORD", email) } };
  }
  const platformEmail = flag("platform-admin-email");
  if (platformEmail) {
    const name = flag("platform-admin-name");
    if (!name) throw new Error("--platform-admin-email needs --platform-admin-name");
    input.platformAdmin = { email: platformEmail, name, password: password("PROVISION_PLATFORM_ADMIN_PASSWORD", platformEmail) };
  }
  const result = await provision(input, (line) => console.log(line));
  console.log(`Framework packs: ${result.frameworks.map((f) => `${f.code} ${f.version} (${f.mode})`).join(", ")}`);
  console.log(`Template library: ${result.templates.created} new, ${result.templates.updated} updated`);
  if (result.platformAdmin)
    console.log(`Platform administrator ${result.platformAdmin.email}: ${result.platformAdmin.created ? "created" : "already there"}${result.platformAdmin.passwordSet ? ", password set" : ""}`);
  if (result.tenant && result.tenantAdmin)
    console.log(
      `Tenant ${result.tenant.slug}: ${result.tenant.created ? "created" : "already there"}. ` +
        `Administrator ${result.tenantAdmin.email}: ${result.tenantAdmin.created ? "created" : "already there"}` +
        `${result.tenantAdmin.passwordSet ? ", password set" : ""}${result.tenantAdmin.madeAdmin ? ", made Tenant Admin" : ""}`,
    );
  const show = [result.platformAdmin, result.tenantAdmin].filter((p) => p?.passwordSet && generated.has(p.email));
  if (show.length) {
    console.log("\nGenerated passwords, shown only now. Keep them in your vault; each person sets up");
    console.log("two-factor authentication at their first sign-in:");
    for (const p of show) console.log(`  ${p!.email}: ${generated.get(p!.email)}`);
  }
}

main()
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeRedis().catch(() => {});
    await disconnectAll().catch(() => {});
  });
