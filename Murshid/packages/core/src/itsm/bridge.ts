import type { Tx } from "@murshid/db";
import {
  BridgeFilterSchema,
  BridgeRuleInputSchema,
  lt,
  matchesFilter,
  newId,
  parseControlRef,
  type BridgeRuleInput,
  type ItsmRecordType,
  type LocalizedText,
  type RecordFacts,
} from "@murshid/shared";
import { requirePermission, withContext, type RequestContext } from "../context";
import { ConflictError, NotFoundError, ValidationError } from "../errors";
import { KPI_CATALOGUE } from "./kpi-calc";

/**
 * The compliance bridge (PLAN 4.9, docs/ARCHITECTURE.md §14). Rules tag ITSM records to
 * controls; the tags drive the control page's ITSM section, the KPIs and the monthly evidence
 * packages. The default ITGF rules and KPIs are copied to a tenant on first use, so each tenant
 * edits its own set and nothing is hard-coded.
 */

export interface DefaultRule {
  code: string;
  name: LocalizedText;
  recordType: ItsmRecordType;
  filter: Record<string, Array<string | number | boolean>>;
  controlRefs: string[];
  kpiCodes: string[];
  packages: boolean;
}

/** The default mapping from docs/ARCHITECTURE.md §14 (codes from the brief). */
export const DEFAULT_BRIDGE_RULES: DefaultRule[] = [
  {
    code: "ITGF-INCIDENTS",
    name: lt("الحوادث ← إدارة الحوادث", "Incidents → incident management"),
    recordType: "incident",
    filter: {},
    controlRefs: ["SAMA-ITGF:3.3.8"],
    kpiCodes: ["inc_mtta", "inc_mttr", "inc_sla_met", "inc_major_pir"],
    packages: true,
  },
  {
    code: "ITGF-PROBLEMS",
    name: lt("المشكلات ← إدارة المشكلات", "Problems → problem management"),
    recordType: "problem",
    filter: {},
    controlRefs: ["SAMA-ITGF:3.3.9"],
    kpiCodes: ["prb_p12_linked", "prb_open_age", "prb_known_errors"],
    packages: true,
  },
  {
    code: "ITGF-CHANGES",
    name: lt("التغييرات ← إدارة التغيير", "Changes → change management"),
    recordType: "change",
    filter: {},
    controlRefs: ["SAMA-ITGF:3.4.1", "SAMA-ITGF:3.4.2", "SAMA-ITGF:3.4.7"],
    kpiCodes: ["chg_cab_approved", "chg_emergency_share", "chg_success_rate", "chg_rollback_plan", "chg_pir_done"],
    packages: true,
  },
  {
    code: "ITGF-PATCHES",
    name: lt("التحديثات ← إدارة التحديثات", "Patches → patch management"),
    recordType: "patch",
    filter: {},
    controlRefs: ["SAMA-ITGF:3.4.9"],
    kpiCodes: ["pat_within_target", "pat_mttp"],
    packages: true,
  },
  {
    code: "ITGF-CMDB",
    name: lt("قاعدة بيانات الإعدادات ← إدارة الأصول والإعدادات", "CMDB → asset and configuration management"),
    recordType: "ci",
    filter: {},
    controlRefs: ["SAMA-ITGF:3.3.1", "SAMA-ITGF:3.3.2"],
    kpiCodes: ["cmdb_owner", "cmdb_reconciled", "cmdb_services_mapped"],
    packages: true,
  },
  {
    code: "ITGF-SLA",
    name: lt("مهل الخدمة ← إدارة مستوى الخدمة", "SLAs → service level management"),
    recordType: "incident",
    filter: {},
    controlRefs: ["SAMA-ITGF:3.3.3"],
    kpiCodes: ["sla_met"],
    packages: true,
  },
  {
    code: "ITGF-REQUESTS",
    name: lt("طلبات الخدمة ← إدارة مستوى الخدمة", "Service requests → service level management"),
    recordType: "request",
    filter: {},
    controlRefs: ["SAMA-ITGF:3.3.3"],
    kpiCodes: [],
    packages: false,
  },
];

/** Copies the default rules and KPI definitions to a tenant that has none yet. */
export async function ensureBridge(tx: Tx, tenantId: string): Promise<void> {
  const [rules, kpis] = await Promise.all([tx.bridgeRule.count(), tx.kpiDefinition.count()]);
  if (!kpis) {
    await tx.kpiDefinition.createMany({
      data: KPI_CATALOGUE.map((k) => ({
        id: newId(),
        tenantId,
        code: k.code,
        name: k.name,
        unit: k.unit,
        direction: k.direction,
        target: k.target,
        warning: k.warning,
        calculator: k.code,
      })),
      skipDuplicates: true,
    });
  }
  if (!rules) {
    await tx.bridgeRule.createMany({
      data: DEFAULT_BRIDGE_RULES.map((r) => ({ id: newId(), tenantId, ...r })),
      skipDuplicates: true,
    });
  }
  if (!rules || !kpis) await linkKpisToControls(tx, tenantId);
}

/** KPI ↔ control links follow the rules: a rule's KPIs belong to its controls. */
async function linkKpisToControls(tx: Tx, tenantId: string): Promise<void> {
  const [rules, kpis] = await Promise.all([
    tx.bridgeRule.findMany({ where: { isActive: true } }),
    tx.kpiDefinition.findMany({ select: { id: true, code: true } }),
  ]);
  const kpiId = new Map(kpis.map((k) => [k.code, k.id]));
  const controls = await resolveControls(tx, rules.flatMap((r) => r.controlRefs));
  const links: Array<{ tenantId: string; kpiId: string; controlId: string }> = [];
  for (const rule of rules) {
    for (const ref of rule.controlRefs) {
      const controlId = controls.get(ref);
      if (!controlId) continue;
      for (const code of rule.kpiCodes) {
        const id = kpiId.get(code);
        if (id) links.push({ tenantId, kpiId: id, controlId });
      }
    }
  }
  await tx.kpiControl.deleteMany({});
  if (links.length) await tx.kpiControl.createMany({ data: links, skipDuplicates: true });
}

/** Maps "FRAMEWORK:CODE" refs to control ids (the framework's newest published version). */
export async function resolveControls(tx: Tx, refs: readonly string[]): Promise<Map<string, string>> {
  const parsed = [...new Set(refs)].map((ref) => ({ ref, p: parseControlRef(ref) })).filter((x) => x.p);
  if (!parsed.length) return new Map();
  const frameworks = await tx.framework.findMany({
    where: { code: { in: [...new Set(parsed.map((x) => x.p!.framework))] }, status: "published" },
    select: { id: true, code: true, importedAt: true },
    orderBy: { importedAt: "desc" },
  });
  const frameworkId = new Map<string, string>();
  for (const f of frameworks) if (!frameworkId.has(f.code)) frameworkId.set(f.code, f.id);
  const controls = await tx.control.findMany({
    where: { frameworkId: { in: [...frameworkId.values()] }, code: { in: parsed.map((x) => x.p!.control) } },
    select: { id: true, code: true, frameworkId: true },
  });
  const out = new Map<string, string>();
  for (const { ref, p } of parsed) {
    const fid = frameworkId.get(p!.framework);
    const c = controls.find((x) => x.frameworkId === fid && x.code === p!.control);
    if (c) out.set(ref, c.id);
  }
  return out;
}

/**
 * Brings a record's rule tags in line with the active rules: adds tags for rules it matches and
 * removes rule tags it no longer matches. Manual tags are left alone.
 */
export async function tagByRules(tx: Tx, tenantId: string, recordType: ItsmRecordType, recordId: string, facts: RecordFacts): Promise<void> {
  const rules = await tx.bridgeRule.findMany({ where: { recordType, isActive: true } });
  const matching = rules.filter((r) => {
    const filter = BridgeFilterSchema.safeParse(r.filter);
    return filter.success && matchesFilter(filter.data, facts);
  });
  const controls = await resolveControls(tx, matching.flatMap((r) => r.controlRefs));
  const wanted = new Map<string, string>();
  for (const r of matching) for (const ref of r.controlRefs) {
    const id = controls.get(ref);
    if (id && !wanted.has(id)) wanted.set(id, r.id);
  }
  const existing = await tx.itsmControlTag.findMany({ where: { recordType, recordId } });
  const stale = existing.filter((t) => t.origin === "rule" && !wanted.has(t.controlId)).map((t) => t.id);
  if (stale.length) await tx.itsmControlTag.deleteMany({ where: { id: { in: stale } } });
  const have = new Set(existing.map((t) => t.controlId));
  const add = [...wanted.entries()].filter(([controlId]) => !have.has(controlId));
  if (add.length)
    await tx.itsmControlTag.createMany({
      data: add.map(([controlId, ruleId]) => ({ id: newId(), tenantId, recordType, recordId, controlId, origin: "rule", ruleId })),
      skipDuplicates: true,
    });
}

export interface ControlTagView {
  controlId: string;
  code: string;
  frameworkCode: string;
  title: LocalizedText;
  origin: "rule" | "manual";
}

export async function tagsOf(tx: Tx, recordType: ItsmRecordType, recordId: string): Promise<ControlTagView[]> {
  const tags = await tx.itsmControlTag.findMany({
    where: { recordType, recordId },
    include: { control: { select: { code: true, title: true, framework: { select: { code: true } } } } },
  });
  return tags
    .map((t) => ({
      controlId: t.controlId,
      code: t.control.code,
      frameworkCode: t.control.framework.code,
      title: t.control.title as LocalizedText,
      origin: t.origin as "rule" | "manual",
    }))
    .sort((a, b) => a.code.localeCompare(b.code, "en", { numeric: true }));
}

const READ_PERMISSION: Record<ItsmRecordType, Parameters<typeof requirePermission>[1]> = {
  incident: "itsm.incident:read",
  problem: "itsm.problem:read",
  change: "itsm.change:read",
  request: "itsm.request:manage",
  patch: "itsm.change:read",
  release: "itsm.change:read",
  ci: "itsm.cmdb:read",
  kb_article: "itsm.kb:read",
};
const MANAGE_PERMISSION: Record<ItsmRecordType, Parameters<typeof requirePermission>[1]> = {
  incident: "itsm.incident:manage",
  problem: "itsm.problem:manage",
  change: "itsm.change:manage",
  request: "itsm.request:manage",
  patch: "itsm.change:manage",
  release: "itsm.change:manage",
  ci: "itsm.cmdb:manage",
  kb_article: "itsm.kb:manage",
};

/** Tags a record to a control by hand (or removes a manual tag). */
export async function setManualTag(
  ctx: RequestContext,
  input: { recordType: ItsmRecordType; recordId: string; controlId: string; tagged: boolean },
): Promise<void> {
  requirePermission(ctx, MANAGE_PERMISSION[input.recordType]);
  await withContext(ctx, async (tx) => {
    const control = await tx.control.findUnique({ where: { id: input.controlId }, select: { id: true } });
    if (!control) throw new NotFoundError("Control");
    const existing = await tx.itsmControlTag.findUnique({
      where: { recordType_recordId_controlId: { recordType: input.recordType, recordId: input.recordId, controlId: input.controlId } },
    });
    if (input.tagged) {
      if (existing) return;
      await tx.itsmControlTag.create({
        data: { id: newId(), tenantId: ctx.tenantId, recordType: input.recordType, recordId: input.recordId, controlId: input.controlId, origin: "manual" },
      });
    } else if (existing) {
      if (existing.origin === "rule") throw new ConflictError("This tag comes from a bridge rule; change the rule instead");
      await tx.itsmControlTag.delete({ where: { id: existing.id } });
    }
  });
}

export { READ_PERMISSION as ITSM_READ_PERMISSION };

// ---------------------------------------------------------------------------------------------
// Rule administration

export interface BridgeRuleView {
  id: string;
  code: string;
  name: LocalizedText;
  recordType: ItsmRecordType;
  filter: Record<string, unknown>;
  controlRefs: string[];
  unresolvedRefs: string[];
  kpiCodes: string[];
  packages: boolean;
  isActive: boolean;
  tagged: number;
}

export async function listBridgeRules(ctx: RequestContext): Promise<BridgeRuleView[]> {
  requirePermission(ctx, "kpi:read");
  return withContext(ctx, async (tx) => {
    await ensureBridge(tx, ctx.tenantId);
    const rules = await tx.bridgeRule.findMany({ orderBy: { code: "asc" } });
    const controls = await resolveControls(tx, rules.flatMap((r) => r.controlRefs));
    const counts = await tx.itsmControlTag.groupBy({ by: ["ruleId"], _count: { _all: true } });
    const tagged = new Map(counts.map((c) => [c.ruleId, c._count._all]));
    return rules.map((r) => ({
      id: r.id,
      code: r.code,
      name: r.name as LocalizedText,
      recordType: r.recordType,
      filter: r.filter as Record<string, unknown>,
      controlRefs: r.controlRefs,
      unresolvedRefs: r.controlRefs.filter((ref) => !controls.has(ref)),
      kpiCodes: r.kpiCodes,
      packages: r.packages,
      isActive: r.isActive,
      tagged: tagged.get(r.id) ?? 0,
    }));
  });
}

/** Creates or updates a rule. Existing tags are refreshed by `retagAll`, which the caller runs next. */
export async function saveBridgeRule(ctx: RequestContext, id: string | null, raw: BridgeRuleInput & { code?: string }): Promise<string> {
  requirePermission(ctx, "kpi:manage");
  const input = BridgeRuleInputSchema.parse(raw);
  return withContext(
    ctx,
    async (tx) => {
      const resolved = await resolveControls(tx, input.controlRefs);
      const missing = input.controlRefs.filter((r) => !resolved.has(r));
      if (missing.length) throw new ValidationError("Unknown controls", { field: "controlRefs", missing });
      let ruleId = id;
      if (id) {
        const rule = await tx.bridgeRule.findUnique({ where: { id } });
        if (!rule) throw new NotFoundError("Bridge rule");
        await tx.bridgeRule.update({ where: { id }, data: input });
      } else {
        const code = (raw.code ?? "").trim().toUpperCase();
        if (!/^[A-Z0-9][A-Z0-9-]{1,39}$/.test(code)) throw new ValidationError("A code is required", { field: "code" });
        ruleId = newId();
        await tx.bridgeRule.create({ data: { id: ruleId, tenantId: ctx.tenantId, code, ...input } });
      }
      await linkKpisToControls(tx, ctx.tenantId);
      return ruleId!;
    },
    { reason: "Compliance bridge rule changed" },
  );
}
