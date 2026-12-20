/**
 * Integration-test fixtures for core services. Writes as the owner role; never import from
 * runtime code (dependency-cruiser enforces this).
 */
import { db, withTenant, type Prisma } from "@murshid/db";
import { createMembership, createTenant, createUser, uid } from "@murshid/db/testing";
import { newId, SYSTEM_ROLES, type ScopeType, type SystemRoleKey } from "@murshid/shared";
import { resolveContext, type RequestContext } from "../context";
import { ensureBridge, ensureSlaDefaults } from "../itsm";

export async function systemRoleId(key: SystemRoleKey): Promise<string> {
  const existing = await db("owner").role.findFirst({ where: { tenantId: null, key } });
  if (existing) return existing.id;
  const id = uid();
  await db("owner").role.create({
    data: { id, tenantId: null, key, name: SYSTEM_ROLES[key].name, permissions: SYSTEM_ROLES[key].permissions, isSystem: true },
  });
  return id;
}

export type RoleGrant = SystemRoleKey | { role: SystemRoleKey; scopeType: ScopeType; scopeId: string };

export async function grantRoles(tenantId: string, membershipId: string, roles: RoleGrant[]): Promise<void> {
  for (const grant of roles) {
    const g = typeof grant === "string" ? { role: grant, scopeType: "tenant" as const, scopeId: null } : grant;
    await db("owner").roleAssignment.create({
      data: {
        id: uid(),
        tenantId,
        membershipId,
        roleId: await systemRoleId(g.role),
        scopeType: g.scopeType,
        scopeId: g.scopeId,
      },
    });
  }
}

/** A tenant custom role with `permissions`, granted tenant-wide (e.g. sod:override, which no system role holds). */
export async function grantCustomRole(tenantId: string, membershipId: string, key: string, permissions: string[]): Promise<void> {
  const roleId = uid();
  await db("owner").role.create({
    data: { id: roleId, tenantId, key, name: { ar: key, en: key }, permissions, isSystem: false },
  });
  await db("owner").roleAssignment.create({
    data: { id: uid(), tenantId, membershipId, roleId, scopeType: "tenant", scopeId: null },
  });
}

export async function setTenantSettings(tenantId: string, settings: Record<string, unknown>): Promise<void> {
  await db("owner").tenant.update({ where: { id: tenantId }, data: { settings: settings as Prisma.InputJsonValue } });
}

export interface TestActor {
  ctx: RequestContext;
  userId: string;
  membershipId: string;
}

/** A member of `tenantId` (a new tenant when omitted) holding `roles`, with a resolved context. */
export async function testActor(options: {
  tenantId?: string;
  roles?: RoleGrant[];
  name?: string;
  settings?: Record<string, unknown>;
}): Promise<TestActor> {
  const tenantId = options.tenantId ?? (await createTenant("core")).id;
  if (options.settings) await setTenantSettings(tenantId, options.settings);
  const user = await createUser(options.name ?? "actor");
  const membershipId = await createMembership(tenantId, user.id);
  await grantRoles(tenantId, membershipId, options.roles ?? []);
  const ctx = await resolveContext({ userId: user.id, tenantId, requestId: newId() });
  if (!ctx) throw new Error("testActor: context did not resolve");
  return { ctx, userId: user.id, membershipId };
}

/** Re-reads the context, e.g. after settings changed. */
export async function refreshContext(actor: TestActor): Promise<RequestContext> {
  const ctx = await resolveContext({ userId: actor.userId, tenantId: actor.ctx.tenantId, requestId: newId() });
  if (!ctx) throw new Error("refreshContext: context did not resolve");
  actor.ctx = ctx;
  return ctx;
}

export interface ItgfFixture {
  frameworkId: string;
  domains: Record<string, string>;
  /** control code → id */
  controls: Record<string, string>;
  levelIds: Record<number, string>;
  criteria: Record<string, string>;
}

/**
 * A tenant-scoped SAMA-ITGF-like framework: domains 3.3 and 3.4, controls 3.3.8, 3.3.9, 3.4.1
 * and 3.4.9, levels 0–5 and two generic level 3 criteria.
 */
export async function createItgfFixture(tenantId: string): Promise<ItgfFixture> {
  const o = db("owner");
  const frameworkId = uid();
  await o.framework.create({
    data: {
      id: frameworkId,
      tenantId,
      code: "SAMA-ITGF",
      version: "test",
      name: { ar: "إطار حوكمة تقنية المعلومات", en: "IT Governance Framework" },
      issuer: { ar: "", en: "SAMA" },
      packHash: "x",
    },
  });
  const domains = { "3.3": uid(), "3.4": uid() };
  await o.frameworkDomain.createMany({
    data: [
      { id: domains["3.3"], tenantId, frameworkId, code: "3.3", title: { ar: "", en: "IT Operations Management" }, sortOrder: 1 },
      { id: domains["3.4"], tenantId, frameworkId, code: "3.4", title: { ar: "", en: "System Change Management" }, sortOrder: 2 },
    ],
  });
  const defs: Array<[string, keyof typeof domains, string]> = [
    ["3.3.8", "3.3", "IT Incident Management"],
    ["3.3.9", "3.3", "Problem Management"],
    ["3.4.1", "3.4", ""],
    ["3.4.9", "3.4", "Patch Management"],
  ];
  const controls: Record<string, string> = {};
  await o.control.createMany({
    data: defs.map(([code, domain, title], i) => {
      controls[code] = uid();
      return { id: controls[code], tenantId, frameworkId, domainId: domains[domain], code, title: { ar: "", en: title }, sortOrder: i };
    }),
  });
  const modelId = uid();
  await o.maturityModel.create({ data: { id: modelId, tenantId, frameworkId, name: { ar: "", en: "Maturity" } } });
  const levelIds: Record<number, string> = {};
  await o.maturityLevel.createMany({
    data: [0, 1, 2, 3, 4, 5].map((level) => {
      levelIds[level] = uid();
      return { id: levelIds[level], tenantId, modelId, level, name: { ar: `المستوى ${level}`, en: `Level ${level}` } };
    }),
  });
  const criteria: Record<string, string> = { "L3-FORMAL-CONTROLS": uid(), "L3-KPIS": uid() };
  await o.maturityCriterion.createMany({
    data: [
      { id: criteria["L3-FORMAL-CONTROLS"]!, tenantId, modelId, levelId: levelIds[3]!, code: "L3-FORMAL-CONTROLS", text: { ar: "ضوابط رسمية", en: "Formal controls are defined and implemented." }, textStatus: "working", sortOrder: 1 },
      { id: criteria["L3-KPIS"]!, tenantId, modelId, levelId: levelIds[3]!, code: "L3-KPIS", text: { ar: "مؤشرات أداء", en: "Key performance indicators are defined and measured." }, textStatus: "working", sortOrder: 2 },
    ],
  });
  return { frameworkId, domains, controls, levelIds, criteria };
}

export const KNOWLEDGE_EN = `# Murshid demo notes

3.3 IT Operations Management

3.3.8 IT Incident Management
Incidents are recorded in the service desk tool, classified by impact and urgency, and escalated when the resolution target is at risk. Major incidents trigger a post-incident review.

3.3.9 Problem Management
Recurring incidents are analysed to find the root cause. Known errors are documented with workarounds.

3.4 System Change Management

3.4.9 Patch Management
Security patches are assessed, tested in a staging environment and deployed within defined timelines according to severity.

3.4.1 Change approval
Every change to production systems is approved by the change advisory board before implementation.
`;

export const KNOWLEDGE_AR = `٣٫٣٫٨ إدارة حوادث تقنية المعلومات
تُسجَّل الحوادث في نظام مكتب الخدمة وتُصنَّف حسب الأثر والأولوية، ويُصعَّد الحادث عند تعرض هدف الحل للخطر.

٣٫٤٫٩ إدارة التحديثات
تُقيَّم التحديثات الأمنية وتُختبر في بيئة اختبار قبل نشرها خلال مدد محددة حسب الخطورة.
`;

export function textFile(text: string, fileName = "notes.md") {
  return { fileName, mimeType: "text/markdown", bytes: new TextEncoder().encode(text) };
}

export interface ItsmFixture {
  tenantId: string;
  itgf: ItgfFixture;
  /** Service desk agent (logs incidents). */
  agent: TestActor;
  /** Resolver in AG-SD-L1; also raises changes. */
  resolver: TestActor;
  /** Lead of AG-SD-L1. */
  lead: TestActor;
  problemManager: TestActor;
  changeManager: TestActor;
  cab1: TestActor;
  cab2: TestActor;
  /** Member of AG-SECOPS (security reviews). */
  security: TestActor;
  cio: TestActor;
  /** An employee with portal rights only. */
  employee: TestActor;
  groups: Record<"l1" | "cab" | "ecab" | "secops" | "itsc", string>;
}

/**
 * A tenant with the ITSM cast: people with their system roles, the assignment, CAB, ECAB,
 * security and major-incident groups, the default SLA calendar and policies, the ITGF fixture
 * and the default bridge rules.
 */
export async function createItsmFixture(): Promise<ItsmFixture> {
  const agent = await testActor({ roles: ["service_desk_agent"], name: "agent" });
  const tenantId = agent.ctx.tenantId;
  const actor = (roles: RoleGrant[], name: string) => testActor({ tenantId, roles, name });
  const [resolver, lead, problemManager, changeManager, cab1, cab2, security, cio, employee] = [
    await actor(["itsm_resolver"], "resolver"),
    await actor(["itsm_resolver"], "lead"),
    await actor(["problem_manager"], "problem-manager"),
    await actor(["change_manager"], "change-manager"),
    await actor(["cab_member"], "cab-one"),
    await actor(["cab_member"], "cab-two"),
    await actor(["cab_member"], "security"),
    await actor(["cio"], "cio"),
    await actor(["task_executor"], "employee"),
  ];
  const o = db("owner");
  const group = async (code: string, kind: "assignment_group" | "cab" | "committee", members: Array<[TestActor, "lead" | "member"]>) => {
    const id = uid();
    await o.group.create({ data: { id, tenantId, code, kind, name: { ar: code, en: code } } });
    await o.groupMember.createMany({ data: members.map(([a, role]) => ({ tenantId, groupId: id, membershipId: a.membershipId, role })) });
    return id;
  };
  const groups = {
    l1: await group("AG-SD-L1", "assignment_group", [[resolver, "member"], [lead, "lead"], [agent, "member"]]),
    cab: await group("CAB", "cab", [[cab1, "member"], [cab2, "member"], [security, "member"], [changeManager, "lead"]]),
    ecab: await group("ECAB", "cab", [[cab1, "member"], [changeManager, "lead"]]),
    secops: await group("AG-SECOPS", "assignment_group", [[security, "member"], [resolver, "member"]]),
    itsc: await group("ITSC", "committee", [[cio, "lead"]]),
  };
  const itgf = await createItgfFixture(tenantId);
  await withTenant({ tenantId, actorType: "system" }, async (tx) => {
    await ensureSlaDefaults(tx, tenantId);
    await ensureBridge(tx, tenantId);
  });
  return { tenantId, itgf, agent, resolver, lead, problemManager, changeManager, cab1, cab2, security, cio, employee, groups };
}
