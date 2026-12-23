import { readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { db, Prisma, withTenant, type Tx } from "@murshid/db";
import {
  newId,
  SYSTEM_ROLES,
  TenantSettingsSchema,
  type LocalizedText,
  type TenantSettings,
  type SystemRoleKey,
} from "@murshid/shared";
import { base32Encode, createCredentialUser, enrollTotpForDemo } from "../auth";
import { config } from "../config";
import { importPackFile } from "../frameworks";
import { verifyAllAuditChains } from "../jobs";
import { syncTemplateLibrary } from "../templates";
import { seedDemoBankPhase2, type Phase2Summary } from "./phase2";
import { ensureBridge, ensureSlaDefaults } from "../itsm";
import { seedDemoBankPhase3, type Phase3Summary } from "./phase3";
import { seedDemoBankPhase4, type Phase4Summary } from "./phase4";
import { seedDemoBankPhase5, type Phase5Summary } from "./phase5";
import { seedDemoBankPhase6, type Phase6Summary } from "./phase6";
import {
  CONSULTANT,
  CONSULTANT_DOMAIN,
  DEMO_BANK_PEOPLE,
  DEMO_DOMAIN,
  DEPARTMENTS,
  GROUPS,
  PLATFORM_ADMIN,
  SECOND_DOMAIN,
  SECOND_TENANT_DEPARTMENTS,
  SECOND_TENANT_PEOPLE,
  SKILLS,
  type DepartmentSeed,
  type PersonSeed,
} from "./data";

const FRAMEWORKS_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../../frameworks");
const json = (v: unknown) => v as Prisma.InputJsonValue;
const SEED_REASON = "seed: fictional demo data";

export interface SeedOptions {
  password: string;
  /** Pre-enrols tenant and platform administrators in TOTP with this secret (demo only). */
  totpSecret?: string | null;
  log?: (message: string) => void;
}

export interface SeedSummary {
  frameworks: Array<{ code: string; version: string; mode: string }>;
  tenants: Array<{ slug: string; created: boolean; members: number }>;
  logins: Array<{ email: string; tenant: string; roles: string[] }>;
  totpUri: string | null;
  phase2: Phase2Summary | null;
  phase3: Phase3Summary | null;
  phase4: Phase4Summary | null;
  phase5: Phase5Summary | null;
  phase6: Phase6Summary | null;
}

/** System roles and the skill catalogue: global rows, written by the platform role. */
export async function syncGlobalCatalogue(): Promise<void> {
  await withTenant(
    { tenantId: null, actorType: "system" },
    async (tx) => {
      for (const def of Object.values(SYSTEM_ROLES)) {
        const existing = await tx.role.findFirst({ where: { tenantId: null, key: def.key } });
        const data = {
          name: json(def.name),
          description: json(def.description),
          permissions: def.permissions,
          isSystem: true,
        };
        if (existing) await tx.role.update({ where: { id: existing.id }, data });
        else await tx.role.create({ data: { id: newId(), tenantId: null, key: def.key, ...data } });
      }
      for (const skill of SKILLS) {
        const existing = await tx.skill.findFirst({ where: { tenantId: null, key: skill.key } });
        if (existing)
          await tx.skill.update({
            where: { id: existing.id },
            data: { name: json(skill.name), category: skill.category },
          });
        else
          await tx.skill.create({
            data: {
              id: newId(),
              tenantId: null,
              key: skill.key,
              name: json(skill.name),
              category: skill.category,
            },
          });
      }
    },
    { role: "platform", reason: "seed: system catalogue" },
  );
}

/** Imports every pack in frameworks/ as global content (idempotent). */
export async function importGlobalFrameworks() {
  const files = readdirSync(FRAMEWORKS_DIR)
    .filter((f) => /\.(ya?ml|json)$/.test(f))
    .sort();
  const results = [];
  for (const file of files) {
    const r = await importPackFile(path.join(FRAMEWORKS_DIR, file), {
      scope: { kind: "global" },
      dryRun: false,
    });
    results.push({ code: r.code, version: r.version, mode: r.mode });
  }
  return results;
}

async function ensureUser(
  email: string,
  name: string,
  password: string,
  locale?: "ar" | "en",
): Promise<string> {
  const existing = await db("app").user.findUnique({ where: { email } });
  if (existing) return existing.id;
  return createCredentialUser({ email, name, password, locale });
}

/**
 * Creates a tenant through `app.platform_create_tenant` unless one with the slug exists. Demo
 * tenants (the default) use the deterministic mock AI provider; `pnpm provision` passes real
 * settings.
 */
export async function createTenant(
  slug: string,
  name: LocalizedText,
  settings: TenantSettings = TenantSettingsSchema.parse({ isDemo: true, ai: { provider: "mock" } }),
  reason: string = SEED_REASON,
): Promise<{ id: string; created: boolean }> {
  const existing = await withTenant(
    { tenantId: null, actorType: "system" },
    (tx) =>
      tx.$queryRaw<Array<{ id: string; slug: string }>>`SELECT id, slug FROM app.platform_list_tenants()`,
    {
      role: "platform",
    },
  );
  const found = existing.find((t) => t.slug === slug);
  if (found) return { id: found.id, created: false };
  const id = newId();
  await withTenant(
    { tenantId: null, actorType: "system" },
    (tx) =>
      tx.$queryRaw`SELECT app.platform_create_tenant(${id}::uuid, ${slug}, ${JSON.stringify(name)}::jsonb, ${JSON.stringify(settings)}::jsonb)`,
    { role: "platform", reason },
  );
  return { id, created: true };
}

interface TenantSeedInput {
  tenantId: string;
  departments: DepartmentSeed[];
  groups: typeof GROUPS;
  people: Array<PersonSeed & { userId: string; external?: boolean }>;
}

async function seedTenantData(tx: Tx, input: TenantSeedInput): Promise<number> {
  const { tenantId } = input;
  const departmentIds = new Map<string, string>();
  for (const d of input.departments) {
    const id = newId();
    await tx.department.create({
      data: {
        id,
        tenantId,
        code: d.code,
        name: json(d.name),
        parentId: d.parent ? departmentIds.get(d.parent)! : null,
      },
    });
    departmentIds.set(d.code, id);
  }
  const groupIds = new Map<string, string>();
  for (const g of input.groups) {
    const id = newId();
    await tx.group.create({
      data: {
        id,
        tenantId,
        code: g.code,
        kind: g.kind,
        name: json(g.name),
        description: g.description ? json(g.description) : Prisma.DbNull,
      },
    });
    groupIds.set(g.code, id);
  }

  const roles = await tx.role.findMany({
    where: { tenantId: null, isSystem: true },
    select: { id: true, key: true },
  });
  const roleIds = new Map(roles.map((r) => [r.key, r.id]));
  const skills = await tx.skill.findMany({ where: { tenantId: null }, select: { id: true, key: true } });
  const skillIds = new Map(skills.map((s) => [s.key, s.id]));
  const itgf = await tx.framework.findFirst({
    where: { tenantId: null, code: "SAMA-ITGF", status: "published" },
    orderBy: { createdAt: "desc" },
  });
  const domainIds = new Map(
    itgf
      ? (
          await tx.frameworkDomain.findMany({
            where: { frameworkId: itgf.id },
            select: { id: true, code: true },
          })
        ).map((d) => [d.code, d.id])
      : [],
  );

  const membershipIds = new Map<string, string>();
  for (const p of input.people) {
    const id = newId();
    await tx.tenantMembership.create({
      data: {
        id,
        tenantId,
        userId: p.userId,
        status: "active",
        departmentId: departmentIds.get(p.department) ?? null,
        jobTitle: json(p.title),
        isExternal: p.external ?? false,
      },
    });
    membershipIds.set(p.handle, id);
  }

  const today = new Date();
  for (const [n, p] of input.people.entries()) {
    const membershipId = membershipIds.get(p.handle)!;
    if (p.manager)
      await tx.tenantMembership.update({
        where: { id: membershipId },
        data: { managerId: membershipIds.get(p.manager)! },
      });
    for (const r of p.roles) {
      const key: SystemRoleKey = typeof r === "string" ? r : r.role;
      let scopeType: "tenant" | "domain" | "department" | "group" = "tenant";
      let scopeId: string | null = null;
      if (typeof r !== "string") {
        if ("domain" in r) {
          const domainId = domainIds.get(r.domain);
          if (!domainId) continue; // framework not loaded: skip the scoped grant
          [scopeType, scopeId] = ["domain", domainId];
        } else if ("department" in r) [scopeType, scopeId] = ["department", departmentIds.get(r.department)!];
        else [scopeType, scopeId] = ["group", groupIds.get(r.group)!];
      }
      await tx.roleAssignment.create({
        data: {
          id: newId(),
          tenantId,
          membershipId,
          roleId: roleIds.get(key)!,
          scopeType,
          scopeId,
          source: "manual",
        },
      });
    }
    for (const g of p.groups ?? []) {
      const code = typeof g === "string" ? g : g.code;
      await tx.groupMember.create({
        data: {
          tenantId,
          groupId: groupIds.get(code)!,
          membershipId,
          role: typeof g === "string" ? "member" : "lead",
        },
      });
    }
    await tx.userProfile.create({ data: { membershipId, tenantId, capacityHoursPerWeek: p.capacity ?? 40 } });
    for (const [skill, level] of Object.entries(p.skills ?? {})) {
      const skillId = skillIds.get(skill);
      if (skillId) await tx.profileSkill.create({ data: { tenantId, membershipId, skillId, level } });
    }
    for (const [i, code] of (p.certifications ?? []).entries()) {
      // Spread issue dates so that some certifications expire within the year (assignment and reminders use this later).
      const issued = new Date(Date.UTC(today.getUTCFullYear() - 1 - ((n + i) % 3), (n * 5 + i) % 12, 1));
      const expires = new Date(Date.UTC(issued.getUTCFullYear() + 3, issued.getUTCMonth(), 1));
      await tx.certification.create({
        data: { id: newId(), tenantId, membershipId, code, issuedAt: issued, expiresAt: expires },
      });
    }
  }
  return input.people.length;
}

/**
 * Seeds the global catalogue, the framework packs and two fictional tenants. Safe to run
 * again: global content is synced, and tenants that already exist are left as they are.
 */
export async function seed(options: SeedOptions): Promise<SeedSummary> {
  const log = options.log ?? (() => {});
  log("Syncing system roles and the skill catalogue…");
  await syncGlobalCatalogue();
  log("Importing framework packs…");
  const frameworks = await importGlobalFrameworks();
  log("Syncing the template library…");
  await syncTemplateLibrary();

  const summary: SeedSummary = { frameworks, tenants: [], logins: [], totpUri: null, phase2: null, phase3: null, phase4: null, phase5: null, phase6: null };
  const adminId = await ensureUser(PLATFORM_ADMIN.email, PLATFORM_ADMIN.name, options.password, "en");
  await db("owner").platformAdmin.upsert({
    where: { userId: adminId },
    create: { userId: adminId },
    update: {},
  });
  summary.logins.push({ email: PLATFORM_ADMIN.email, tenant: "(platform)", roles: ["platform_admin"] });
  const totpUsers = [adminId];

  const consultantEmail = `${CONSULTANT.handle}@${CONSULTANT_DOMAIN}`;
  const consultantId = await ensureUser(consultantEmail, CONSULTANT.name, options.password);

  const tenants: Array<{
    slug: string;
    name: LocalizedText;
    domain: string;
    departments: DepartmentSeed[];
    groups: typeof GROUPS;
    people: PersonSeed[];
    /** Where the setup wizard stands (ADR 0031): Demo Bank is set up, Sample Finance isn't. */
    setup: "completed" | "pending";
  }> = [
    {
      slug: "demo-bank",
      name: { ar: "البنك التجريبي", en: "Demo Bank" },
      domain: DEMO_DOMAIN,
      departments: DEPARTMENTS,
      groups: GROUPS,
      people: DEMO_BANK_PEOPLE,
      setup: "completed",
    },
    {
      slug: "sample-finance",
      name: { ar: "شركة التمويل النموذجية", en: "Sample Finance Company" },
      domain: SECOND_DOMAIN,
      departments: SECOND_TENANT_DEPARTMENTS,
      groups: [],
      people: SECOND_TENANT_PEOPLE,
      setup: "pending",
    },
  ];

  for (const t of tenants) {
    const tenant = await createTenant(
      t.slug,
      t.name,
      TenantSettingsSchema.parse({ isDemo: true, ai: { provider: "mock" }, setup: { status: t.setup } }),
    );
    const people: TenantSeedInput["people"] = [];
    for (const p of t.people) {
      const email = `${p.handle}@${t.domain}`;
      const userId = await ensureUser(email, p.name, options.password, p.locale);
      people.push({ ...p, userId });
      summary.logins.push({
        email,
        tenant: t.slug,
        roles: p.roles.map((r) => (typeof r === "string" ? r : `${r.role}*`)),
      });
      if (p.roles.includes("tenant_admin")) totpUsers.push(userId);
    }
    people.push({
      ...CONSULTANT,
      department: t.departments.some((d) => d.code === CONSULTANT.department)
        ? CONSULTANT.department
        : t.departments[0]!.code,
      userId: consultantId,
      external: true,
    });
    summary.logins.push({ email: consultantEmail, tenant: t.slug, roles: ["external_consultant"] });
    if (!tenant.created) {
      log(`Tenant ${t.slug} already exists; leaving its data as it is (pnpm db:reset starts over).`);
      summary.tenants.push({ slug: t.slug, created: false, members: 0 });
      continue;
    }
    log(`Seeding ${t.slug}…`);
    const members = await withTenant(
      { tenantId: tenant.id, actorType: "system" },
      async (tx) => {
        const count = await seedTenantData(tx, { tenantId: tenant.id, departments: t.departments, groups: t.groups, people });
        // A new tenant starts with the default SLA calendar and policies, KPIs and bridge rules.
        await ensureSlaDefaults(tx, tenant.id);
        await ensureBridge(tx, tenant.id);
        return count;
      },
      {
        reason: SEED_REASON,
        timeoutMs: 120_000,
      },
    );
    summary.tenants.push({ slug: t.slug, created: true, members });
    if (t.slug === "demo-bank") {
      log("Seeding demo-bank assessment, knowledge base and roadmaps…");
      const userIds = new Map(people.filter((p) => !p.external).map((p) => [p.handle, p.userId]));
      summary.phase2 = await seedDemoBankPhase2({ tenantId: tenant.id, userIds, consultantUserId: consultantId, log });
      log("Seeding demo-bank tasks, evidence, reviews and escalations…");
      summary.phase3 = await seedDemoBankPhase3({ tenantId: tenant.id, userIds, log });
      log("Seeding demo-bank IT service management (a year of history)…");
      summary.phase4 = await seedDemoBankPhase4({ tenantId: tenant.id, userIds, log });
      log("Seeding demo-bank documents, a mock inspection, regulatory watch and rollups…");
      summary.phase5 = await seedDemoBankPhase5({ tenantId: tenant.id, userIds, log });
      log("Seeding fictional peer banks for the benchmark and demo-bank's integration connections…");
      summary.phase6 = await seedDemoBankPhase6({ tenantId: tenant.id, userIds, createPeer: createTenant, log });
    }
  }
  // As the worker does nightly: a full audit-chain check per tenant, saved as the viewer's checkpoint.
  log("Checking every audit chain (the nightly job)…");
  await verifyAllAuditChains();

  if (options.totpSecret) {
    for (const userId of totpUsers)
      await enrollTotpForDemo(userId, options.totpSecret, config().BETTER_AUTH_SECRET);
    summary.totpUri = `otpauth://totp/QuPetra%20demo?secret=${base32Encode(options.totpSecret)}&issuer=QuPetra`;
  }
  return summary;
}
