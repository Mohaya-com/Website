import { MOCK_MODEL } from "@murshid/ai";
import { documentClassification, type DocumentClassification } from "@murshid/ai/prompts";
import type { Prisma, Tx } from "@murshid/db";
import {
  checklistState,
  criteriaForDocument,
  DocumentTypeSchema,
  documentTypeLabel,
  furthestStep,
  isGap,
  isOpenTask,
  newId,
  parseRequiredEvidence,
  parseTenantSettings,
  pickText,
  REASON_MIN_LENGTH,
  requiredDocumentTypes,
  sortDocumentTypes,
  summarizeChecklist,
  type ChecklistCriterion,
  type ChecklistState,
  type EvidenceStatus,
  type LocalizedText,
  type RequiredEvidence,
  type SetupStatus,
  type SetupStep,
  type TaskStatus,
  type TenantSettings,
} from "@murshid/shared";
import { z } from "zod";
import { AiFailedError, AiUnavailableError, runStructured } from "../ai";
import { audit, hasPermission, requirePermission, withContext, type RequestContext } from "../context";
import { ConflictError, NotFoundError, ValidationError } from "../errors";
import { cleanFileName, createEvidence, evidenceMimeType, extractEvidenceText, type EvidenceUpload } from "../evidence";
import { naturalCompare } from "../frameworks";
import { MAX_UPLOAD_BYTES } from "../knowledge";
import { insertTask, setAssignee } from "../tasks";
import type {
  FrameworkChoice,
  DomainResponsibilityRow,
  SetupPeople,
  ChecklistCriterionText,
  ChecklistItem,
  ChecklistControl,
  ChecklistDomain,
  Checklist,
  ProposedTask,
} from "./types";

/**
 * The setup wizard (ADR 0031). A Tenant Admin with `setup:run` chooses the frameworks, says which
 * team and person answer for each domain, uploads the documents the bank already holds, records
 * the ones kept elsewhere or that do not apply, and hands what is still missing to people as
 * tasks. The checklist is never stored: it is worked out each time from the frameworks' maturity
 * criteria up to the tenant's default target level, the evidence, the exemptions and open tasks.
 */

const CLASSIFY_EXCERPT = 4_000;

// ---------------------------------------------------------------------------------------------
// State

export interface SetupState {
  status: SetupStatus;
  frameworks: string[];
  reached: SetupStep;
  completedAt: string | null;
}

/** Whether this person should be sent to the wizard: they may run it and it isn't finished. */
export function needsSetup(ctx: RequestContext): boolean {
  return hasPermission(ctx, "setup:run") && ctx.settings.setup.status !== "completed";
}

async function readSettings(tx: Tx, ctx: RequestContext): Promise<{ raw: object; settings: TenantSettings }> {
  const tenant = await tx.tenant.findUniqueOrThrow({ where: { id: ctx.tenantId }, select: { settings: true } });
  return { raw: (tenant.settings ?? {}) as object, settings: parseTenantSettings(tenant.settings) };
}

async function writeSetup(tx: Tx, ctx: RequestContext, patch: Partial<TenantSettings["setup"]>): Promise<TenantSettings["setup"]> {
  const { raw, settings } = await readSettings(tx, ctx);
  const setup = { ...settings.setup, ...patch };
  await tx.tenant.update({
    where: { id: ctx.tenantId },
    data: { settings: { ...raw, setup } as Prisma.InputJsonValue },
  });
  return setup;
}

export async function setupState(ctx: RequestContext): Promise<SetupState> {
  requirePermission(ctx, "setup:run");
  return withContext(ctx, async (tx) => {
    const { settings } = await readSettings(tx, ctx);
    const { status, frameworks, reached, completedAt } = settings.setup;
    return { status, frameworks, reached, completedAt };
  });
}

/** Records that the admin moved on to `step` (the furthest step reached only grows). */
export async function reachStep(ctx: RequestContext, step: SetupStep): Promise<void> {
  requirePermission(ctx, "setup:run");
  await withContext(ctx, async (tx) => {
    const { settings } = await readSettings(tx, ctx);
    await writeSetup(tx, ctx, {
      reached: furthestStep(settings.setup.reached, step),
      status: settings.setup.status === "completed" ? "completed" : "in_progress",
    });
  });
}

/** Ends the wizard; the admin goes to the dashboard from now on. */
export async function completeSetup(ctx: RequestContext): Promise<void> {
  requirePermission(ctx, "setup:run");
  await withContext(ctx, async (tx) => {
    const { settings } = await readSettings(tx, ctx);
    if (!settings.setup.frameworks.length) throw new ValidationError("Choose at least one framework", { field: "frameworks" });
    await writeSetup(tx, ctx, { status: "completed", completedAt: new Date().toISOString(), completedById: ctx.membershipId });
    await audit(tx, ctx, {
      action: "setup.completed",
      entityType: "tenant",
      entityId: ctx.tenantId,
      metadata: { frameworks: settings.setup.frameworks },
    });
  });
}

/** Opens the wizard again (Admin → Settings); nothing already recorded changes. */
export async function reopenSetup(ctx: RequestContext): Promise<void> {
  requirePermission(ctx, "setup:run");
  await withContext(ctx, async (tx) => {
    await writeSetup(tx, ctx, { status: "in_progress" });
    await audit(tx, ctx, { action: "setup.reopened", entityType: "tenant", entityId: ctx.tenantId });
  });
}

// ---------------------------------------------------------------------------------------------
// Step 1: frameworks

type FrameworkRow = Prisma.FrameworkGetPayload<{ include: { _count: { select: { domains: true; controls: true } } } }>;

/** Every version that isn't retired, per framework code, newest first. */
async function frameworkVersions(tx: Tx, codes?: readonly string[]): Promise<Map<string, FrameworkRow[]>> {
  const rows = await tx.framework.findMany({
    where: { status: { not: "retired" }, ...(codes ? { code: { in: [...codes] } } : {}) },
    include: { _count: { select: { domains: true, controls: true } } },
  });
  const byCode = new Map<string, FrameworkRow[]>();
  for (const row of rows) byCode.set(row.code, [...(byCode.get(row.code) ?? []), row]);
  for (const list of byCode.values()) list.sort((a, b) => naturalCompare(b.version, a.version));
  return byCode;
}

/**
 * The version in use of each framework code: the one chosen in step 1 when it is still available,
 * else the newest that is not retired.
 */
async function currentFrameworks(
  tx: Tx,
  codes?: readonly string[],
  versions: Readonly<Record<string, string>> = {},
): Promise<FrameworkRow[]> {
  const byCode = await frameworkVersions(tx, codes);
  return [...byCode.entries()]
    .map(([code, list]) => list.find((f) => f.version === versions[code]) ?? list[0]!)
    .sort((a, b) => Number(a.isStub) - Number(b.isStub) || a.code.localeCompare(b.code));
}

/** The frameworks in use for this tenant's setup. */
function chosenFrameworks(tx: Tx, setup: TenantSettings["setup"]): Promise<FrameworkRow[]> {
  return currentFrameworks(tx, setup.frameworks, setup.versions);
}

export async function frameworkChoices(ctx: RequestContext): Promise<FrameworkChoice[]> {
  requirePermission(ctx, "setup:run");
  return withContext(ctx, async (tx) => {
    const { settings } = await readSettings(tx, ctx);
    const chosen = new Set(settings.setup.frameworks);
    const byCode = await frameworkVersions(tx);
    return (await currentFrameworks(tx, undefined, settings.setup.versions)).map((f) => ({
      code: f.code,
      version: f.version,
      versionChosen: settings.setup.versions[f.code] === f.version,
      versions: (byCode.get(f.code) ?? []).map((v) => ({
        version: v.version,
        status: v.status,
        isStub: v.isStub,
        effectiveDate: v.effectiveDate ? v.effectiveDate.toISOString().slice(0, 10) : null,
        domainCount: v._count.domains,
        controlCount: v._count.controls,
      })),
      name: f.name as LocalizedText,
      issuer: f.issuer as LocalizedText,
      description: (f.description as LocalizedText | null) ?? null,
      isStub: f.isStub,
      domainCount: f._count.domains,
      controlCount: f._count.controls,
      selected: chosen.has(f.code),
    }));
  });
}

export const ChooseFrameworksSchema = z.object({
  codes: z.array(z.string().trim().min(1).max(40)).min(1, "Choose at least one framework").max(20),
  /** Version per code; a code left out follows the newest version. */
  versions: z.record(z.string().trim().min(1).max(40), z.string().trim().min(1).max(40)).default({}),
});

export async function chooseFrameworks(ctx: RequestContext, raw: z.input<typeof ChooseFrameworksSchema>): Promise<void> {
  requirePermission(ctx, "setup:run");
  const input = ChooseFrameworksSchema.parse(raw);
  const frameworks = [...new Set(input.codes)].sort();
  await withContext(ctx, async (tx) => {
    const byCode = await frameworkVersions(tx, frameworks);
    if (frameworks.some((c) => !byCode.has(c))) throw new ValidationError("Unknown framework", { field: "codes" });
    const versions: Record<string, string> = {};
    for (const code of frameworks) {
      const wanted = input.versions[code];
      if (!wanted) continue;
      if (!byCode.get(code)!.some((f) => f.version === wanted)) {
        throw new ValidationError("Unknown framework version", { field: "versions" });
      }
      versions[code] = wanted;
    }
    const { settings } = await readSettings(tx, ctx);
    await writeSetup(tx, ctx, {
      frameworks,
      versions,
      reached: furthestStep(settings.setup.reached, "teams"),
      status: settings.setup.status === "completed" ? "completed" : "in_progress",
    });
    await audit(tx, ctx, {
      action: "setup.frameworks",
      entityType: "tenant",
      entityId: ctx.tenantId,
      metadata: { frameworks, versions },
    });
  });
}

// ---------------------------------------------------------------------------------------------
// Step 2: teams and owners

async function peopleOf(tx: Tx): Promise<SetupPeople> {
  const [groups, members] = await Promise.all([
    tx.group.findMany({
      orderBy: [{ kind: "asc" }, { code: "asc" }],
      select: { id: true, code: true, name: true, kind: true, _count: { select: { members: true } } },
    }),
    tx.tenantMembership.findMany({
      where: { status: "active" },
      select: { id: true, jobTitle: true, user: { select: { name: true, email: true } } },
      orderBy: { user: { name: "asc" } },
    }),
  ]);
  return {
    groups: groups.map((g) => ({ id: g.id, code: g.code, name: g.name as LocalizedText, kind: g.kind, memberCount: g._count.members })),
    members: members.map((m) => ({
      id: m.id,
      name: m.user.name,
      email: m.user.email,
      jobTitle: (m.jobTitle as LocalizedText | null) ?? null,
    })),
  };
}

export async function setupPeople(ctx: RequestContext): Promise<SetupPeople> {
  requirePermission(ctx, "setup:run");
  return withContext(ctx, (tx) => peopleOf(tx));
}

export async function domainResponsibilities(ctx: RequestContext): Promise<DomainResponsibilityRow[]> {
  requirePermission(ctx, "setup:run");
  return withContext(ctx, async (tx) => {
    const { settings } = await readSettings(tx, ctx);
    const frameworks = await chosenFrameworks(tx, settings.setup);
    const [domains, saved] = await Promise.all([
      tx.frameworkDomain.findMany({
        where: { frameworkId: { in: frameworks.map((f) => f.id) } },
        select: { frameworkId: true, code: true, title: true, titleStatus: true, sortOrder: true, _count: { select: { controls: true } } },
      }),
      tx.domainResponsibility.findMany({ where: { frameworkCode: { in: settings.setup.frameworks } } }),
    ]);
    const savedBy = new Map(saved.map((r) => [`${r.frameworkCode}|${r.domainCode}`, r]));
    return frameworks.flatMap((f) =>
      domains
        .filter((d) => d.frameworkId === f.id)
        .sort((a, b) => a.sortOrder - b.sortOrder || naturalCompare(a.code, b.code))
        .map((d) => {
          const row = savedBy.get(`${f.code}|${d.code}`);
          return {
            frameworkCode: f.code,
            frameworkName: f.name as LocalizedText,
            domainCode: d.code,
            title: d.title as LocalizedText,
            titleStatus: d.titleStatus,
            controlCount: d._count.controls,
            groupId: row?.groupId ?? null,
            ownerId: row?.ownerId ?? null,
          };
        }),
    );
  });
}

export const ResponsibilitiesSchema = z.object({
  rows: z
    .array(
      z.object({
        frameworkCode: z.string().min(1).max(40),
        domainCode: z.string().min(1).max(40),
        groupId: z.uuid().nullable(),
        ownerId: z.uuid().nullable(),
      }),
    )
    .max(500),
});

export async function saveResponsibilities(ctx: RequestContext, raw: z.input<typeof ResponsibilitiesSchema>): Promise<void> {
  requirePermission(ctx, "setup:run");
  const { rows } = ResponsibilitiesSchema.parse(raw);
  await withContext(ctx, async (tx) => {
    const { settings } = await readSettings(tx, ctx);
    const chosen = new Set(settings.setup.frameworks);
    if (rows.some((r) => !chosen.has(r.frameworkCode))) throw new ValidationError("Unknown framework", { field: "rows" });
    const groupIds = [...new Set(rows.map((r) => r.groupId).filter((x): x is string => !!x))];
    const ownerIds = [...new Set(rows.map((r) => r.ownerId).filter((x): x is string => !!x))];
    const [groups, owners] = await Promise.all([
      tx.group.count({ where: { id: { in: groupIds } } }),
      tx.tenantMembership.count({ where: { id: { in: ownerIds }, status: "active" } }),
    ]);
    if (groups !== groupIds.length) throw new NotFoundError("Group");
    if (owners !== ownerIds.length) throw new ValidationError("Choose an active member", { field: "ownerId" });
    for (const r of rows) {
      await tx.domainResponsibility.upsert({
        where: { tenantId_frameworkCode_domainCode: { tenantId: ctx.tenantId, frameworkCode: r.frameworkCode, domainCode: r.domainCode } },
        create: { id: newId(), tenantId: ctx.tenantId, ...r },
        update: { groupId: r.groupId, ownerId: r.ownerId },
      });
    }
    await writeSetup(tx, ctx, {
      reached: furthestStep(settings.setup.reached, "documents"),
      status: settings.setup.status === "completed" ? "completed" : "in_progress",
    });
  });
}

export const NewTeamSchema = z.object({
  name: z
    .object({ ar: z.string().trim().max(120), en: z.string().trim().max(120) })
    .refine((n) => n.ar.length >= 2 || n.en.length >= 2, "Give the team a name"),
  memberIds: z.array(z.uuid()).max(200).default([]),
  leadId: z.uuid().nullable().default(null),
});

function teamCode(name: { ar: string; en: string }): string {
  const base = name.en
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 24);
  return `TEAM-${base || newId().slice(0, 8).toUpperCase()}`;
}

/** A new team for a domain, made from the wizard (kind `team`). Returns its id. */
export async function createTeam(ctx: RequestContext, raw: z.input<typeof NewTeamSchema>): Promise<string> {
  requirePermission(ctx, "setup:run");
  const input = NewTeamSchema.parse(raw);
  const memberIds = [...new Set([...input.memberIds, ...(input.leadId ? [input.leadId] : [])])];
  return withContext(ctx, async (tx) => {
    const active = await tx.tenantMembership.count({ where: { id: { in: memberIds }, status: "active" } });
    if (active !== memberIds.length) throw new ValidationError("Choose an active member", { field: "memberIds" });
    const base = teamCode(input.name);
    let code = base;
    for (let n = 2; await tx.group.findFirst({ where: { code }, select: { id: true } }); n++) code = `${base}-${n}`;
    const id = newId();
    const name = { ar: input.name.ar || input.name.en, en: input.name.en || input.name.ar };
    await tx.group.create({ data: { id, tenantId: ctx.tenantId, code, name, kind: "team" } });
    if (memberIds.length) {
      await tx.groupMember.createMany({
        data: memberIds.map((membershipId) => ({
          tenantId: ctx.tenantId,
          groupId: id,
          membershipId,
          role: membershipId === input.leadId ? ("lead" as const) : ("member" as const),
        })),
      });
    }
    return id;
  });
}

// ---------------------------------------------------------------------------------------------
// The checklist (steps 3 to 6)

const EVIDENCE_RANK: Record<EvidenceStatus, number> = { approved: 0, submitted: 1, draft: 2, rejected: 3, expired: 4 };

interface ControlFacts {
  id: string;
  code: string;
  frameworkId: string;
  frameworkCode: string;
  domainCode: string;
}

/** The selected frameworks' controls and maturity criteria, for the checklist and for writes. */
async function scopeOf(tx: Tx, setup: TenantSettings["setup"]) {
  const frameworks = await chosenFrameworks(tx, setup);
  const ids = frameworks.map((f) => f.id);
  const [domains, controls, models] = await Promise.all([
    tx.frameworkDomain.findMany({
      where: { frameworkId: { in: ids } },
      select: { id: true, frameworkId: true, code: true, title: true, titleStatus: true, sortOrder: true },
    }),
    tx.control.findMany({
      where: { frameworkId: { in: ids }, children: { none: {} } },
      select: {
        id: true,
        code: true,
        title: true,
        titleStatus: true,
        frameworkId: true,
        domainId: true,
        parentId: true,
        sortOrder: true,
        requirements: { select: { textStatus: true } },
      },
    }),
    tx.maturityModel.findMany({
      where: { frameworkId: { in: ids } },
      select: {
        frameworkId: true,
        criteria: {
          select: {
            id: true,
            code: true,
            text: true,
            textStatus: true,
            controlId: true,
            evidenceTypes: true,
            sortOrder: true,
            level: { select: { level: true } },
          },
        },
      },
    }),
  ]);
  const parentIds = [...new Set(controls.map((c) => c.parentId).filter((id): id is string => !!id))];
  const parents = parentIds.length
    ? await tx.control.findMany({ where: { id: { in: parentIds } }, select: { id: true, code: true, title: true, titleStatus: true } })
    : [];
  const parentOf = new Map(parents.map((p) => [p.id, { code: p.code, title: p.title as LocalizedText, titleStatus: p.titleStatus }]));
  const criterionText = new Map<string, ChecklistCriterionText>(
    models.flatMap((m) =>
      m.criteria.map((c) => [c.id, { code: c.code, level: c.level.level, text: c.text as LocalizedText, textStatus: c.textStatus }] as const),
    ),
  );
  const criteriaOf = new Map<string, ChecklistCriterion[]>(
    models.map((m) => [
      m.frameworkId,
      [...m.criteria]
        .sort((a, b) => a.sortOrder - b.sortOrder)
        .map((c) => ({ id: c.id, level: c.level.level, controlId: c.controlId, evidenceTypes: c.evidenceTypes })),
    ]),
  );
  return { frameworks, domains, controls, criteriaOf, parentOf, criterionText };
}

async function buildChecklist(tx: Tx, settings: TenantSettings): Promise<Checklist> {
  const targetLevel = settings.maturity.defaultTarget;
  const { frameworks, domains, controls, criteriaOf, parentOf, criterionText } = await scopeOf(tx, settings.setup);
  const controlIds = controls.map((c) => c.id);
  const [links, exemptions, tasks, responsibilities] = await Promise.all([
    controlIds.length
      ? tx.evidenceControl.findMany({
          where: { controlId: { in: controlIds }, evidence: { documentType: { not: null } } },
          select: { controlId: true, evidence: { select: { id: true, number: true, status: true, documentType: true } } },
        })
      : [],
    tx.documentExemption.findMany({ where: { frameworkCode: { in: settings.setup.frameworks } } }),
    controlIds.length
      ? tx.task.findMany({
          where: { controlId: { in: controlIds } },
          select: { id: true, number: true, status: true, controlId: true, requiredEvidence: true },
          orderBy: { number: "asc" },
        })
      : [],
    tx.domainResponsibility.findMany({ where: { frameworkCode: { in: settings.setup.frameworks } } }),
  ]);

  const evidenceBy = new Map<string, Array<{ id: string; number: number; status: EvidenceStatus }>>();
  for (const link of links) {
    const key = `${link.controlId}|${link.evidence.documentType}`;
    const list = evidenceBy.get(key) ?? [];
    if (!list.some((e) => e.id === link.evidence.id)) list.push({ ...link.evidence, status: link.evidence.status as EvidenceStatus });
    evidenceBy.set(key, list);
  }
  const exemptBy = new Map(exemptions.map((x) => [`${x.frameworkCode}|${x.controlCode}|${x.documentType}`, x]));
  const taskBy = new Map<string, { id: string; number: number; status: TaskStatus }>();
  for (const t of tasks) {
    if (!isOpenTask(t.status as TaskStatus) || !t.controlId) continue;
    for (const item of parseRequiredEvidence(t.requiredEvidence)) {
      const key = `${t.controlId}|${item.documentType}`;
      if (item.documentType && !taskBy.has(key)) taskBy.set(key, { id: t.id, number: t.number, status: t.status as TaskStatus });
    }
  }
  const responsibleBy = new Map(responsibilities.map((r) => [`${r.frameworkCode}|${r.domainCode}`, r]));

  const allTypes = new Set<string>();
  const statesByFramework = new Map<string, ChecklistState[]>();
  const checklistDomains: ChecklistDomain[] = [];
  for (const f of frameworks) {
    const criteria = criteriaOf.get(f.id) ?? [];
    const frameworkStates: ChecklistState[] = [];
    for (const d of domains.filter((x) => x.frameworkId === f.id).sort((a, b) => a.sortOrder - b.sortOrder || naturalCompare(a.code, b.code))) {
      const domainControls: ChecklistControl[] = controls
        .filter((c) => c.domainId === d.id)
        .sort((a, b) => naturalCompare(a.code, b.code))
        .map((c) => {
          const items = requiredDocumentTypes(criteria, c.id, targetLevel).map((type): ChecklistItem => {
            allTypes.add(type);
            const held = [...(evidenceBy.get(`${c.id}|${type}`) ?? [])].sort((a, b) => EVIDENCE_RANK[a.status] - EVIDENCE_RANK[b.status]);
            const exemption = exemptBy.get(`${f.code}|${c.code}|${type}`);
            const task = taskBy.get(`${c.id}|${type}`) ?? null;
            const state = checklistState({ evidence: held.map((e) => e.status), exempt: !!exemption, openTask: !!task });
            const best = held[0] && ["approved", "submitted", "draft"].includes(held[0].status) ? held[0] : null;
            return {
              documentType: type,
              label: documentTypeLabel(type),
              criteria: criteriaForDocument(criteria, c.id, type, targetLevel)
                .map((id) => criterionText.get(id))
                .filter((x): x is ChecklistCriterionText => !!x),
              state,
              evidence: best,
              exemption: exemption ? { reason: exemption.reason } : null,
              task,
            };
          });
          return {
            id: c.id,
            code: c.code,
            title: c.title as LocalizedText,
            titleStatus: c.titleStatus,
            parent: (c.parentId && parentOf.get(c.parentId)) || null,
            requirements: {
              total: c.requirements.length,
              pending: c.requirements.filter((r) => r.textStatus === "pending").length,
            },
            items,
          };
        });
      const states = domainControls.flatMap((c) => c.items.map((i) => i.state));
      frameworkStates.push(...states);
      const responsible = responsibleBy.get(`${f.code}|${d.code}`);
      checklistDomains.push({
        frameworkCode: f.code,
        domainCode: d.code,
        title: d.title as LocalizedText,
        titleStatus: d.titleStatus,
        groupId: responsible?.groupId ?? null,
        ownerId: responsible?.ownerId ?? null,
        controls: domainControls,
        summary: summarizeChecklist(states),
      });
    }
    statesByFramework.set(f.code, frameworkStates);
  }
  return {
    targetLevel,
    frameworks: frameworks.map((f) => ({
      code: f.code,
      name: f.name as LocalizedText,
      isStub: f.isStub,
      summary: summarizeChecklist(statesByFramework.get(f.code) ?? []),
    })),
    domains: checklistDomains,
    documentTypes: sortDocumentTypes(allTypes),
    summary: summarizeChecklist([...statesByFramework.values()].flat()),
  };
}

export async function documentChecklist(ctx: RequestContext): Promise<Checklist> {
  requirePermission(ctx, "setup:run");
  return withContext(ctx, async (tx) => buildChecklist(tx, (await readSettings(tx, ctx)).settings));
}

/** A control of a selected framework and the criteria that apply to it, or a not-found error. */
async function controlInScope(tx: Tx, ctx: RequestContext, controlId: string) {
  const { settings } = await readSettings(tx, ctx);
  const { frameworks, domains, controls, criteriaOf } = await scopeOf(tx, settings.setup);
  const control = controls.find((c) => c.id === controlId);
  if (!control) throw new NotFoundError("Control");
  const framework = frameworks.find((f) => f.id === control.frameworkId)!;
  const domain = domains.find((d) => d.id === control.domainId)!;
  const criteria = criteriaOf.get(framework.id) ?? [];
  const facts: ControlFacts = { id: control.id, code: control.code, frameworkId: framework.id, frameworkCode: framework.code, domainCode: domain.code };
  return { control: facts, criteria, settings, targetLevel: settings.maturity.defaultTarget };
}

function checkRequired(criteria: readonly ChecklistCriterion[], control: ControlFacts, type: string, targetLevel: number): void {
  if (!requiredDocumentTypes(criteria, control.id, targetLevel).includes(type)) {
    throw new ValidationError("This control does not ask for that document type", { field: "documentType" });
  }
}

// ---------------------------------------------------------------------------------------------
// Step 3: uploads

export interface UploadSuggestion {
  controlId: string | null;
  documentType: string | null;
  confidence: DocumentClassification["confidence"];
  reason: LocalizedText;
  /** "model": the tenant's AI provider; "rules": the file name and text rules (no model available). */
  source: "model" | "rules";
}

function checkFile(file: EvidenceUpload): { fileName: string; mimeType: string } {
  const fileName = cleanFileName(file.fileName);
  const mimeType = evidenceMimeType(fileName);
  if (!mimeType) throw new ValidationError("This file type is not accepted as evidence", { field: "file" });
  if (file.bytes.byteLength === 0) throw new ValidationError("The file is empty", { field: "file" });
  if (file.bytes.byteLength > MAX_UPLOAD_BYTES) throw new ValidationError("The file is larger than 20 MB", { field: "file" });
  return { fileName, mimeType };
}

/**
 * Suggests the control and document type of a file in a bulk upload. Nothing is stored: the
 * admin confirms or corrects the suggestion, then the file is sent again with `uploadDocument`.
 */
export async function classifyUpload(ctx: RequestContext, file: EvidenceUpload): Promise<UploadSuggestion> {
  requirePermission(ctx, "setup:run");
  const { fileName, mimeType } = checkFile(file);
  const checklist = await documentChecklist(ctx);
  const controls = checklist.domains.flatMap((d) =>
    d.controls
      .filter((c) => c.items.length > 0)
      .map((c) => ({ id: c.id, code: c.code, title: c.title.en, titleAr: c.title.ar, domain: d.domainCode, types: c.items.map((i) => i.documentType) })),
  );
  if (!controls.length) {
    return {
      controlId: null,
      documentType: null,
      confidence: "low",
      reason: { ar: "لا توجد ضوابط تطلب مستندات في الأطر المختارة بعد.", en: "No control in the chosen frameworks asks for documents yet." },
      source: "rules",
    };
  }
  const excerpt = ((await extractEvidenceText(file.bytes, fileName, mimeType)) ?? "").slice(0, CLASSIFY_EXCERPT);
  const input = {
    fileName,
    excerpt,
    controls: controls.map(({ code, title, titleAr, domain }) => ({ code, title, titleAr, domain })),
    documentTypes: checklist.documentTypes.map((key) => ({ key, ...documentTypeLabel(key) })),
  };
  const codes = new Set(controls.map((c) => c.code));
  const types = new Set(checklist.documentTypes);
  let output: DocumentClassification;
  let source: UploadSuggestion["source"] = "model";
  try {
    const run = await runStructured(ctx, documentClassification, input, (o) => [
      ...(o.controlCode && !codes.has(o.controlCode) ? [`Unknown control code: ${o.controlCode}`] : []),
      ...(o.documentType && !types.has(o.documentType) ? [`Unknown document type: ${o.documentType}`] : []),
    ]);
    output = run.data;
    // The mock provider answers with the same rules, so say so rather than «suggested by a model».
    if (run.model === MOCK_MODEL) source = "rules";
  } catch (error) {
    if (!(error instanceof AiUnavailableError) && !(error instanceof AiFailedError)) throw error;
    output = documentClassification.mock(input);
    source = "rules";
  }
  const control = controls.find((c) => c.code === output.controlCode) ?? null;
  // A type the control doesn't ask for is no use as a suggestion.
  const documentType = output.documentType && (!control || control.types.includes(output.documentType)) ? output.documentType : null;
  return { controlId: control?.id ?? null, documentType, confidence: output.confidence, reason: output.reason, source };
}

export const UploadDocumentSchema = z.object({
  controlId: z.uuid(),
  documentType: DocumentTypeSchema,
  title: z.string().trim().max(300).optional(),
});

/**
 * Stores a document the bank already holds as evidence for a control (linked to the criteria the
 * type helps prove), runs the coach and hands it to review. Returns the evidence id.
 */
export async function uploadDocument(ctx: RequestContext, raw: z.input<typeof UploadDocumentSchema>, file: EvidenceUpload): Promise<string> {
  requirePermission(ctx, "setup:run");
  const input = UploadDocumentSchema.parse(raw);
  const { fileName } = checkFile(file);
  const { control, criteria, targetLevel } = await withContext(ctx, (tx) => controlInScope(tx, ctx, input.controlId));
  checkRequired(criteria, control, input.documentType, targetLevel);
  const title = input.title && input.title.length >= 2 ? input.title : fileName.replace(/\.[^.]+$/, "").padEnd(2, "_");
  return createEvidence(
    ctx,
    {
      controlId: control.id,
      criterionIds: criteriaForDocument(criteria, control.id, input.documentType, targetLevel),
      title,
      kind: "file",
      documentType: input.documentType,
    },
    file,
    { authorizedBy: "setup", submit: true },
  );
}

// ---------------------------------------------------------------------------------------------
// Step 5: manual entries

export const ManualEntrySchema = z.discriminatedUnion("mode", [
  z.object({
    mode: z.literal("link"),
    controlId: z.uuid(),
    documentType: DocumentTypeSchema,
    url: z.url({ protocol: /^https?$/ }).max(2000),
  }),
  z.object({
    mode: z.literal("record"),
    controlId: z.uuid(),
    documentType: DocumentTypeSchema,
    reference: z.string().trim().min(2).max(300),
  }),
  z.object({
    mode: z.literal("exempt"),
    controlId: z.uuid(),
    documentType: DocumentTypeSchema,
    reason: z.string().trim().min(REASON_MIN_LENGTH, `Give a reason of at least ${REASON_MIN_LENGTH} characters`).max(2000),
  }),
]);
export type ManualEntryInput = z.input<typeof ManualEntrySchema>;

/**
 * A document held elsewhere (a link, or a record in another system), which becomes evidence
 * under review like an upload, or one that does not apply to the control, with the reason.
 */
export async function recordManualEntry(ctx: RequestContext, raw: ManualEntryInput): Promise<void> {
  requirePermission(ctx, "setup:run");
  const input = ManualEntrySchema.parse(raw);
  const { control, criteria, targetLevel, settings } = await withContext(ctx, (tx) => controlInScope(tx, ctx, input.controlId));
  checkRequired(criteria, control, input.documentType, targetLevel);
  if (input.mode === "exempt") {
    await withContext(ctx, async (tx) => {
      const key = { tenantId: ctx.tenantId, frameworkCode: control.frameworkCode, controlCode: control.code, documentType: input.documentType };
      await tx.documentExemption.upsert({
        where: { tenantId_frameworkCode_controlCode_documentType: key },
        create: { id: newId(), ...key, reason: input.reason, decidedById: ctx.membershipId! },
        update: { reason: input.reason, decidedById: ctx.membershipId! },
      });
    });
    return;
  }
  const label = pickText(documentTypeLabel(input.documentType), settings.defaultLocale);
  await createEvidence(
    ctx,
    {
      controlId: control.id,
      criterionIds: criteriaForDocument(criteria, control.id, input.documentType, targetLevel),
      title: `${label} ${control.code}`,
      ...(input.mode === "link" ? { kind: "link" as const, externalUrl: input.url } : { kind: "system_record" as const, externalRef: input.reference }),
      documentType: input.documentType,
    },
    undefined,
    { authorizedBy: "setup", submit: true },
  );
}

/** Takes back a "does not apply" mark. */
export async function removeExemption(ctx: RequestContext, raw: { controlId: string; documentType: string }): Promise<void> {
  requirePermission(ctx, "setup:run");
  const documentType = DocumentTypeSchema.parse(raw.documentType);
  await withContext(ctx, async (tx) => {
    const { control } = await controlInScope(tx, ctx, z.uuid().parse(raw.controlId));
    await tx.documentExemption.deleteMany({ where: { frameworkCode: control.frameworkCode, controlCode: control.code, documentType } });
  });
}

// ---------------------------------------------------------------------------------------------
// Step 6: tasks for what is still missing

/** One proposed task per control with documents that are missing and that no open task asks for. */
export function proposeTasks(checklist: Checklist): ProposedTask[] {
  return checklist.domains.flatMap((d) =>
    d.controls
      .map((c) => ({ c, missing: c.items.filter((i) => i.state === "missing").map((i) => i.documentType) }))
      .filter(({ missing }) => missing.length > 0)
      .map(({ c, missing }) => ({
        controlId: c.id,
        controlCode: c.code,
        controlTitle: c.title,
        frameworkCode: d.frameworkCode,
        domainCode: d.domainCode,
        documentTypes: missing,
        groupId: d.groupId,
        ownerId: d.ownerId,
      })),
  );
}

export const AssignGapsSchema = z.object({
  tasks: z
    .array(
      z.object({
        controlId: z.uuid(),
        documentTypes: z.array(DocumentTypeSchema).min(1).max(20),
        groupId: z.uuid().nullable(),
        ownerId: z.uuid().nullable(),
        dueDate: z.iso.date().nullable(),
      }),
    )
    .min(1, "Choose at least one task")
    .max(500),
});

/**
 * Creates the tasks the admin decided on: one per control, asking for its missing documents, for
 * the chosen team and person. Documents another open task already asks for are left out.
 */
export async function assignGaps(ctx: RequestContext, raw: z.input<typeof AssignGapsSchema>): Promise<string[]> {
  requirePermission(ctx, "setup:run");
  const input = AssignGapsSchema.parse(raw);
  return withContext(ctx, async (tx) => {
    const { settings } = await readSettings(tx, ctx);
    const checklist = await buildChecklist(tx, settings);
    const { criteriaOf } = await scopeOf(tx, settings.setup);
    const controlsById = new Map(
      checklist.domains.flatMap((d) => d.controls.map((c) => [c.id, { control: c, domain: d }] as const)),
    );
    const frameworkIdOf = new Map(
      (await chosenFrameworks(tx, settings.setup)).map((f) => [f.code, f.id] as const),
    );
    const created: string[] = [];
    for (const wanted of input.tasks) {
      const found = controlsById.get(wanted.controlId);
      if (!found) throw new NotFoundError("Control");
      const { control, domain } = found;
      const gaps = new Set(control.items.filter((i) => i.state === "missing").map((i) => i.documentType));
      const types = sortDocumentTypes(wanted.documentTypes.filter((t) => gaps.has(t)));
      if (!types.length) continue;
      const criteria = criteriaOf.get(frameworkIdOf.get(domain.frameworkCode)!) ?? [];
      const requiredItems: RequiredEvidence[] = types.map((type, i) => ({
        key: `d${i + 1}`,
        title: documentTypeLabel(type),
        criterionIds: criteriaForDocument(criteria, control.id, type, checklist.targetLevel),
        documentType: type,
      }));
      const list = { ar: types.map((t) => documentTypeLabel(t).ar).join("، "), en: types.map((t) => documentTypeLabel(t).en).join(", ") };
      const taskId = await insertTask(
        tx,
        ctx,
        {
          title: { ar: `توفير مستندات الضابط ${control.code}`, en: `Provide the documents for control ${control.code}` },
          description: {
            ar: `حدّد معالج الإعداد أن هذه المستندات ناقصة للضابط ${control.code} (${domain.frameworkCode}): ${list.ar}. ارفع كل مستند في بنده.`,
            en: `The setup wizard found these documents missing for control ${control.code} (${domain.frameworkCode}): ${list.en}. Upload each one against its item.`,
          },
          controlId: control.id,
          targetLevel: checklist.targetLevel,
          priority: "medium",
          status: "todo",
          dueDate: wanted.dueDate,
          groupId: wanted.groupId,
        },
        { authorizedBy: "setup", requiredItems },
      );
      if (wanted.ownerId) await setAssignee(tx, ctx, taskId, "owner", wanted.ownerId);
      for (const item of control.items) if (types.includes(item.documentType)) item.state = "assigned";
      created.push(taskId);
    }
    if (!created.length) throw new ConflictError("Every chosen document already has a task or is no longer missing", { code: "nothing_to_assign" });
    await audit(tx, ctx, {
      action: "setup.tasks_created",
      entityType: "tenant",
      entityId: ctx.tenantId,
      metadata: { count: created.length },
    });
    return created;
  });
}

/** Counts for the wizard's last screen. */
export function gapCount(checklist: Checklist): number {
  return checklist.domains.reduce((n, d) => n + d.controls.reduce((m, c) => m + c.items.filter((i) => isGap(i.state)).length, 0), 0);
}

export type {
  FrameworkVersionChoice,
  FrameworkChoice,
  DomainResponsibilityRow,
  SetupPeople,
  ChecklistCriterionText,
  ChecklistItem,
  ChecklistControl,
  ChecklistDomain,
  ChecklistFramework,
  Checklist,
  ProposedTask,
} from "./types";
export * from "./advice";
