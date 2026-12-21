import { db, disconnectAll } from "@murshid/db";
import { TenantSettingsSchema } from "@murshid/shared";
import { verifyPassword } from "better-auth/crypto";
import { afterAll, describe, expect, it } from "vitest";
import { closeRedis } from "../auth";
import { resolveContext } from "../context";
import { createTenant } from "../seed";
import { provision } from "./index";

/** `pnpm provision` (PLAN 6.6): a real installation's first tenant and administrators. */

const o = () => db("owner");
const slug = `prov-${Date.now().toString(36)}`;
const admin = { email: `Admin.${slug}@bank.example`, name: "First Admin", password: "first-password-123" };
const platform = { email: `platform.${slug}@bank.example`, name: "Platform Admin", password: "platform-password-123" };

async function credential(email: string) {
  const user = await o().user.findUniqueOrThrow({ where: { email: email.toLowerCase() } });
  const account = await o().account.findFirstOrThrow({ where: { userId: user.id, providerId: "credential" } });
  return { user, hash: account.password! };
}

afterAll(async () => {
  await closeRedis();
  await disconnectAll();
});

describe("provision", () => {
  it("creates a real tenant with its defaults, a Tenant Admin and a platform administrator", async () => {
    const result = await provision({ tenant: { slug, name: { ar: "بنك التجربة", en: "Trial Bank" }, admin }, platformAdmin: platform });
    expect(result.frameworks.length).toBeGreaterThan(0);
    expect(result.tenant).toMatchObject({ slug, created: true });
    expect(result.tenantAdmin).toMatchObject({ email: admin.email.toLowerCase(), created: true, passwordSet: true, madeAdmin: true });
    expect(result.platformAdmin).toMatchObject({ created: true, passwordSet: true });

    const tenant = await o().tenant.findUniqueOrThrow({ where: { id: result.tenant!.id } });
    // Not a demo tenant: AI is off until a Tenant Admin chooses a provider.
    expect(tenant.settings).toMatchObject({ isDemo: false, ai: { provider: "disabled" } });
    expect(await o().slaPolicy.count({ where: { tenantId: tenant.id } })).toBeGreaterThan(0);

    const { user, hash } = await credential(admin.email);
    expect(await verifyPassword({ hash, password: admin.password })).toBe(true);
    const ctx = await resolveContext({ userId: user.id, tenantId: tenant.id, requestId: "provision-test" });
    expect(ctx?.privileged).toBe(true);
    const grant = await o().roleAssignment.findFirst({ where: { membershipId: ctx!.membershipId!, scopeType: "tenant" }, include: { role: true } });
    expect(grant?.role.key).toBe("tenant_admin");

    const p = await credential(platform.email);
    expect(await o().platformAdmin.findUnique({ where: { userId: p.user.id } })).not.toBeNull();
  });

  it("is idempotent, and changes a password only when asked", async () => {
    const again = await provision({ tenant: { slug, name: { ar: "x", en: "x" }, admin: { ...admin, password: "another-password-456" } } });
    expect(again.tenant).toMatchObject({ created: false });
    expect(again.tenantAdmin).toMatchObject({ created: false, passwordSet: false, madeAdmin: false });
    expect((await o().tenant.findUniqueOrThrow({ where: { id: again.tenant!.id } })).name).toMatchObject({ en: "Trial Bank" });
    const before = await credential(admin.email);
    expect(await verifyPassword({ hash: before.hash, password: admin.password })).toBe(true);
    expect(await o().roleAssignment.count({ where: { tenantId: again.tenant!.id } })).toBe(1);

    const reset = await provision({ tenant: { slug, name: { ar: "x", en: "x" }, admin: { ...admin, password: "another-password-456" } }, resetPasswords: true });
    expect(reset.tenantAdmin).toMatchObject({ passwordSet: true });
    const after = await credential(admin.email);
    expect(await verifyPassword({ hash: after.hash, password: "another-password-456" })).toBe(true);
  });

  it("needs a password only to create a person or reset theirs", async () => {
    const { password: _, ...withoutPassword } = admin;
    const rerun = await provision({ tenant: { slug, name: { ar: "x", en: "x" }, admin: withoutPassword } });
    expect(rerun.tenantAdmin).toMatchObject({ created: false, passwordSet: false });
    await expect(provision({ tenant: { slug, name: { ar: "x", en: "x" }, admin: withoutPassword }, resetPasswords: true })).rejects.toThrow(/needs the new password/);
    await expect(provision({ platformAdmin: { email: `new.${slug}@bank.example`, name: "New" } })).rejects.toThrow(/password is needed/);
  });

  it("writes nothing when a new person has no password", async () => {
    const other = `${slug}-nopw`;
    await expect(
      provision({ tenant: { slug: other, name: { ar: "x", en: "x" }, admin: { email: `a.${other}@bank.example`, name: "A" } } }),
    ).rejects.toThrow(/password is needed/);
    expect(await o().tenant.findUnique({ where: { slug: other } })).toBeNull();
  });

  it("gives a tenant nobody has joined its defaults, as a run that stopped half-way leaves it", async () => {
    const other = `${slug}-half`;
    const half = await createTenant(other, { ar: "x", en: "x" }, TenantSettingsSchema.parse({}), "test");
    expect(await o().slaPolicy.count({ where: { tenantId: half.id } })).toBe(0);

    const result = await provision({
      tenant: { slug: other, name: { ar: "x", en: "x" }, admin: { email: `a.${other}@bank.example`, name: "A", password: "half-way-password-1" } },
    });
    expect(result.tenant).toMatchObject({ id: half.id, created: false });
    expect(await o().slaPolicy.count({ where: { tenantId: half.id } })).toBeGreaterThan(0);
    expect(await o().bridgeRule.count({ where: { tenantId: half.id } })).toBeGreaterThan(0);
  });

  it("refuses short passwords and malformed slugs before changing anything", async () => {
    await expect(provision({ platformAdmin: { ...platform, password: "short" } })).rejects.toThrow();
    await expect(provision({ tenant: { slug: "Not A Slug", name: { ar: "x", en: "x" }, admin } })).rejects.toThrow();
  });
});
