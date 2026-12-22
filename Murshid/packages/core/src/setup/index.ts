/**
 * Provisioning for a real installation (docs/ops/INSTALL.md): the global catalogue, the framework
 * packs and the template library, then a tenant and its first administrator, and optionally a
 * platform administrator. No demo data. Idempotent: what exists is left as it is, except that
 * `resetPasswords` gives existing administrators the passwords passed in.
 *
 * Runs as the owner role (a release job or a one-off pod), like the migrations: only the owner may
 * grant platform administration.
 */
import { db, withTenant } from "@murshid/db";
import { newId, TenantSettingsSchema, type LocalizedText } from "@murshid/shared";
import { hashPassword } from "better-auth/crypto";
import { z } from "zod";
import { createCredentialUser } from "../auth";
import { ensureBridge, ensureSlaDefaults } from "../itsm";
import { createTenant, importGlobalFrameworks, syncGlobalCatalogue } from "../seed";
import { syncTemplateLibrary } from "../templates";

const REASON = "provision: installation";

/** Better Auth's limits (auth/instance.ts). */
export const PASSWORD_MIN = 12;
const Password = z.string().min(PASSWORD_MIN).max(128);

const Person = z.object({
  email: z.email().transform((e) => e.trim().toLowerCase()),
  name: z.string().trim().min(1).max(200),
  /**
   * Their first password; they enrol in two-factor authentication at their first sign-in. Needed
   * to create the person or to reset their password, not otherwise.
   */
  password: Password.optional(),
});

export const ProvisionInputSchema = z.object({
  tenant: z
    .object({
      slug: z.string().regex(/^[a-z0-9][a-z0-9-]{1,48}[a-z0-9]$/, "a slug: lowercase letters, digits and hyphens"),
      name: z.object({ ar: z.string().trim().min(1).max(200), en: z.string().trim().min(1).max(200) }),
      admin: Person,
    })
    .optional(),
  platformAdmin: Person.optional(),
  resetPasswords: z.boolean().default(false),
});
export type ProvisionInput = z.input<typeof ProvisionInputSchema>;

export interface ProvisionResult {
  frameworks: Array<{ code: string; version: string; mode: string }>;
  templates: { created: number; updated: number };
  tenant: { slug: string; id: string; created: boolean } | null;
  tenantAdmin: { email: string; created: boolean; passwordSet: boolean; madeAdmin: boolean } | null;
  platformAdmin: { email: string; created: boolean; passwordSet: boolean } | null;
}

/**
 * Fails before anything is written when a person can't be created or reset for want of a password,
 * so a bad run leaves no half-made tenant behind.
 */
async function checkPeople(people: Array<z.infer<typeof Person>>, reset: boolean): Promise<void> {
  for (const person of people) {
    if (person.password) continue;
    const existing = await db("app").user.findUnique({ where: { email: person.email }, select: { id: true } });
    if (!existing) throw new Error(`${person.email} doesn't exist yet: a password is needed to create them`);
    if (reset) throw new Error(`Resetting ${person.email}'s password needs the new password`);
  }
}

/** Finds or creates a person with a password; `reset` replaces the password of one who exists. */
async function ensurePerson(
  person: z.infer<typeof Person>,
  reset: boolean,
): Promise<{ id: string; created: boolean; passwordSet: boolean }> {
  const existing = await db("app").user.findUnique({ where: { email: person.email } });
  if (!existing) {
    if (!person.password) throw new Error(`${person.email} doesn't exist yet: a password is needed to create them`);
    const id = await createCredentialUser({ email: person.email, name: person.name, password: person.password, locale: "ar" });
    return { id, created: true, passwordSet: true };
  }
  if (!reset) return { id: existing.id, created: false, passwordSet: false };
  if (!person.password) throw new Error(`Resetting ${person.email}'s password needs the new password`);
  const hash = await hashPassword(person.password);
  const account = await db("app").account.findFirst({ where: { userId: existing.id, providerId: "credential" } });
  if (account) await db("app").account.update({ where: { id: account.id }, data: { password: hash } });
  else
    await db("app").account.create({
      data: { id: newId(), userId: existing.id, accountId: existing.id, providerId: "credential", password: hash },
    });
  return { id: existing.id, created: false, passwordSet: true };
}

export async function provision(
  input: ProvisionInput,
  log: (line: string) => void = () => {},
): Promise<ProvisionResult> {
  const parsed = ProvisionInputSchema.parse(input);
  await checkPeople(
    [parsed.platformAdmin, parsed.tenant?.admin].filter((p): p is z.infer<typeof Person> => Boolean(p)),
    parsed.resetPasswords,
  );
  log("System roles and skills…");
  await syncGlobalCatalogue();
  log("Framework packs…");
  const frameworks = await importGlobalFrameworks();
  log("Template library…");
  const templates = await syncTemplateLibrary();
  const result: ProvisionResult = {
    frameworks,
    templates: { created: templates.created, updated: templates.updated },
    tenant: null,
    tenantAdmin: null,
    platformAdmin: null,
  };

  if (parsed.platformAdmin) {
    log(`Platform administrator ${parsed.platformAdmin.email}…`);
    const person = await ensurePerson(parsed.platformAdmin, parsed.resetPasswords);
    await db("owner").platformAdmin.upsert({ where: { userId: person.id }, create: { userId: person.id }, update: {} });
    result.platformAdmin = { email: parsed.platformAdmin.email, created: person.created, passwordSet: person.passwordSet };
  }

  if (parsed.tenant) {
    const { slug, name, admin } = parsed.tenant;
    log(`Tenant ${slug}…`);
    // A new tenant starts in the setup wizard (ADR 0031); an existing one keeps its settings.
    const tenant = await createTenant(slug, name as LocalizedText, TenantSettingsSchema.parse({ setup: { status: "pending" } }), REASON);
    const person = await ensurePerson(admin, parsed.resetPasswords);
    const madeAdmin = await withTenant(
      { tenantId: tenant.id, actorType: "system" },
      async (tx) => {
        // A new tenant starts with the default SLA calendar and policies, KPIs and bridge rules, in
        // the transaction that gives it its first member. A tenant nobody has joined yet counts as
        // new: a run that stopped after creating it left it without them.
        if (tenant.created || (await tx.tenantMembership.count()) === 0) {
          await ensureSlaDefaults(tx, tenant.id);
          await ensureBridge(tx, tenant.id);
        }
        let membership = await tx.tenantMembership.findFirst({ where: { tenantId: tenant.id, userId: person.id } });
        if (!membership)
          membership = await tx.tenantMembership.create({
            data: { id: newId(), tenantId: tenant.id, userId: person.id, status: "active" },
          });
        else if (membership.status !== "active")
          membership = await tx.tenantMembership.update({ where: { id: membership.id }, data: { status: "active" } });
        const role = await tx.role.findFirstOrThrow({ where: { tenantId: null, key: "tenant_admin" } });
        const held = await tx.roleAssignment.findFirst({
          where: { membershipId: membership.id, roleId: role.id, scopeType: "tenant" },
        });
        if (held) return false;
        await tx.roleAssignment.create({
          data: { id: newId(), tenantId: tenant.id, membershipId: membership.id, roleId: role.id, scopeType: "tenant", scopeId: null, source: "manual" },
        });
        return true;
      },
      { reason: REASON, timeoutMs: 60_000 },
    );
    result.tenant = { slug, id: tenant.id, created: tenant.created };
    result.tenantAdmin = { email: admin.email, created: person.created, passwordSet: person.passwordSet, madeAdmin };
  }
  return result;
}
