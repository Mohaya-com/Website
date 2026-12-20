import type { Tx } from "@murshid/db";
import { localDate, lt, pickText, taskRef, type LocalizedText } from "@murshid/shared";
import { z } from "zod";
import { liveControls } from "../assessment";
import { requirePermission, withContext, type RequestContext } from "../context";
import { NotFoundError, ValidationError } from "../errors";
import { isoDate } from "./dates";
import { applySlip, finishedBy, milestoneImpact, projectCompletion, type SimControl, type SimTask } from "./simulate";

/**
 * What-if simulator and cross-impact map (PLAN 5.6–5.7). Loads a copy of the tenant's state and
 * runs the pure simulation functions on it. Read-only: a scenario writes nothing.
 */

interface State {
  framework: { id: string; code: string; name: LocalizedText };
  controls: SimControl[];
  codes: Map<string, string>;
  domains: Map<string, { code: string; title: LocalizedText }>;
  tasks: Array<SimTask & { title: LocalizedText; ownerId: string | null; groupId: string | null }>;
  edges: Array<{ taskId: string; dependsOnId: string }>;
}

async function loadState(tx: Tx, ctx: RequestContext, frameworkId: string, asOf: Date): Promise<State> {
  const framework = await tx.framework.findUnique({
    where: { id: frameworkId },
    include: { maturityModel: { include: { levels: true, criteria: true } }, domains: true },
  });
  if (!framework) throw new NotFoundError("Framework");
  const live = await liveControls(tx, ctx.settings, frameworkId);
  const levels = new Map((framework.maturityModel?.levels ?? []).map((l) => [l.id, l.level]));
  const criteria = framework.maturityModel?.criteria ?? [];
  const ids = live.map((c) => c.controlId);
  const [links, tasks] = await Promise.all([
    tx.evidenceControl.findMany({
      where: { controlId: { in: ids }, criterionId: { not: null }, evidence: { status: "approved" } },
      select: { controlId: true, criterionId: true, evidence: { select: { validUntil: true } } },
    }),
    tx.task.findMany({
      where: { frameworkId },
      select: {
        id: true,
        number: true,
        title: true,
        controlId: true,
        requiredEvidence: true,
        status: true,
        startDate: true,
        dueDate: true,
        milestoneId: true,
        ownerId: true,
        groupId: true,
      },
    }),
  ]);
  const edges = await tx.taskDependency.findMany({ where: { taskId: { in: tasks.map((t) => t.id) } }, select: { taskId: true, dependsOnId: true } });
  const controls: SimControl[] = live.map((c) => ({
    controlId: c.controlId,
    code: c.code,
    domainId: c.domainId,
    assessed: c.assessedLevel,
    target: c.target,
    weight: ctx.settings.maturity.weights[`${c.frameworkCode}:${c.code}`] ?? 1,
    criteria: criteria.filter((k) => k.controlId == null || k.controlId === c.controlId).map((k) => ({ id: k.id, level: levels.get(k.levelId) ?? 0 })),
    met: links
      .filter((l) => l.controlId === c.controlId && (!l.evidence.validUntil || l.evidence.validUntil >= asOf))
      .map((l) => l.criterionId!),
  }));
  return {
    framework: { id: framework.id, code: framework.code, name: framework.name as LocalizedText },
    controls,
    codes: new Map(live.map((c) => [c.controlId, c.code])),
    domains: new Map(framework.domains.map((d) => [d.id, { code: d.code, title: d.title as LocalizedText }])),
    tasks: tasks.map((t) => ({
      id: t.id,
      number: t.number,
      title: t.title as LocalizedText,
      controlId: t.controlId,
      criterionIds: [...new Set(((t.requiredEvidence as Array<{ criterionIds?: string[] }>) ?? []).flatMap((r) => r.criterionIds ?? []))],
      status: t.status,
      startDate: t.startDate ? isoDate(t.startDate) : null,
      dueDate: t.dueDate ? isoDate(t.dueDate) : null,
      milestoneId: t.milestoneId,
      ownerId: t.ownerId,
      groupId: t.groupId,
    })),
    edges,
  };
}

const isOpen = (s: string) => s !== "done" && s !== "cancelled";

export interface SimulationOptions {
  frameworks: Array<{ id: string; code: string; name: LocalizedText }>;
  tasks: Array<{ id: string; ref: string; title: LocalizedText; controlCode: string | null; dueDate: string | null; criteria: number }>;
  teams: Array<{ id: string; code: string; name: LocalizedText; kind: "group" }>;
  departments: Array<{ id: string; name: LocalizedText; kind: "department" }>;
  deadline: string | null;
}

export async function simulationOptions(ctx: RequestContext, frameworkId?: string): Promise<SimulationOptions> {
  requirePermission(ctx, "report:read");
  return withContext(ctx, async (tx) => {
    const frameworks = await tx.framework.findMany({ where: { isStub: false }, orderBy: { code: "asc" }, select: { id: true, code: true, name: true } });
    const fw = frameworkId ? frameworks.find((f) => f.id === frameworkId) : frameworks[0];
    const state = fw ? await loadState(tx, ctx, fw.id, new Date()) : null;
    const [teams, departments, deadline] = await Promise.all([
      tx.group.findMany({ where: { kind: "team" }, orderBy: { code: "asc" }, select: { id: true, code: true, name: true } }),
      tx.department.findMany({ orderBy: { code: "asc" }, select: { id: true, name: true } }),
      fw ? planDeadline(tx, fw.id) : Promise.resolve(null),
    ]);
    return {
      frameworks: frameworks.map((f) => ({ id: f.id, code: f.code, name: f.name as LocalizedText })),
      tasks: (state?.tasks ?? [])
        .filter((t) => isOpen(t.status))
        .sort((a, b) => (a.dueDate ?? "9999").localeCompare(b.dueDate ?? "9999") || a.number - b.number)
        .map((t) => ({
          id: t.id,
          ref: taskRef(t.number),
          title: t.title,
          controlCode: t.controlId ? (state!.codes.get(t.controlId) ?? null) : null,
          dueDate: t.dueDate,
          criteria: t.criterionIds.length,
        })),
      teams: teams.map((g) => ({ id: g.id, code: g.code, name: g.name as LocalizedText, kind: "group" as const })),
      departments: departments.map((d) => ({ id: d.id, name: d.name as LocalizedText, kind: "department" as const })),
      deadline: deadline?.deadline ?? null,
    };
  });
}

/** The deadline and milestones of the framework's approved or active roadmap. */
async function planDeadline(tx: Tx, frameworkId: string) {
  const roadmap = await tx.roadmap.findFirst({
    where: { status: { in: ["active", "approved"] }, goal: { frameworkIds: { has: frameworkId } } },
    orderBy: [{ status: "asc" }, { version: "desc" }],
    include: { goal: true, phases: { include: { milestones: true } } },
  });
  if (!roadmap) return null;
  return {
    deadline: isoDate(roadmap.goal.deadline),
    milestones: roadmap.phases.flatMap((p) => p.milestones).map((m) => ({ id: m.id, dueDate: isoDate(m.dueDate), title: m.title as LocalizedText })),
  };
}

export interface LevelRow {
  id: string;
  label: string;
  title?: LocalizedText;
  before: number | null;
  after: number | null;
}

export interface CompletionResult {
  frameworkCode: string;
  tasks: number;
  controls: Array<LevelRow & { target: number }>;
  domains: LevelRow[];
  framework: { before: number | null; after: number | null; atTargetBefore: number | null; atTargetAfter: number | null };
  /** Tasks that name no criteria, so completing them moves no level by itself. */
  withoutCriteria: number;
}

export const CompletionScenarioSchema = z.object({
  frameworkId: z.uuid(),
  taskIds: z.array(z.uuid()).min(1).max(500),
});

/** "If we complete these tasks, what is our maturity?" */
export async function simulateCompletion(ctx: RequestContext, raw: z.input<typeof CompletionScenarioSchema>, asOf: Date = new Date()): Promise<CompletionResult> {
  requirePermission(ctx, "report:read");
  const input = CompletionScenarioSchema.parse(raw);
  const state = await withContext(ctx, (tx) => loadState(tx, ctx, input.frameworkId, asOf));
  const chosen = state.tasks.filter((t) => input.taskIds.includes(t.id) && isOpen(t.status));
  if (!chosen.length) throw new ValidationError("Choose at least one open task of this framework");
  const p = projectCompletion(state.controls, chosen, { mode: ctx.settings.maturity.evidenceChanges, method: ctx.settings.maturity.aggregation });
  return {
    frameworkCode: state.framework.code,
    tasks: chosen.length,
    controls: p.controls.map((c) => ({ id: c.id, label: c.code, target: c.target, before: c.before, after: c.after })),
    domains: p.domains.map((d) => ({ id: d.id, label: state.domains.get(d.id)?.code ?? "", title: state.domains.get(d.id)?.title, before: d.before, after: d.after })),
    framework: { before: p.framework.before, after: p.framework.after, atTargetBefore: p.framework.atTargetBefore, atTargetAfter: p.framework.atTargetAfter },
    withoutCriteria: chosen.filter((t) => !t.criterionIds.length).length,
  };
}

export const SlipScenarioSchema = z.object({
  frameworkId: z.uuid(),
  team: z.object({ kind: z.enum(["group", "department"]), id: z.uuid() }),
  months: z.number().int().min(1).max(24),
});

export interface SlipResult {
  frameworkCode: string;
  teamName: LocalizedText;
  months: number;
  teamTasks: number;
  shifted: Array<{ id: string; ref: string; title: LocalizedText; oldDue: string; newDue: string; shiftDays: number; cause: "slipped" | "dependency" }>;
  pushedByDependency: number;
  milestones: Array<{ id: string; title: LocalizedText; dueDate: string; before: string | null; after: string | null; newlyLate: boolean }>;
  deadline: string | null;
  finishBefore: string | null;
  finishAfter: string | null;
  meetsDeadlineBefore: boolean | null;
  meetsDeadlineAfter: boolean | null;
  lateTasksBefore: number;
  lateTasksAfter: number;
  /** Framework maturity if every task due by the deadline is done, before and after the slip. */
  maturityAtDeadline: { before: number | null; after: number | null } | null;
}

/** "If team X slips N months, do we hit the deadline?" */
export async function simulateSlip(ctx: RequestContext, raw: z.input<typeof SlipScenarioSchema>, asOf: Date = new Date()): Promise<SlipResult> {
  requirePermission(ctx, "report:read");
  const input = SlipScenarioSchema.parse(raw);
  const { state, members, teamName, plan } = await withContext(ctx, async (tx) => {
    const state = await loadState(tx, ctx, input.frameworkId, asOf);
    let members: string[];
    let teamName: LocalizedText;
    if (input.team.kind === "group") {
      const group = await tx.group.findUnique({ where: { id: input.team.id }, include: { members: { select: { membershipId: true } } } });
      if (!group) throw new NotFoundError("Group");
      members = group.members.map((m) => m.membershipId);
      teamName = group.name as LocalizedText;
    } else {
      const dept = await tx.department.findUnique({ where: { id: input.team.id } });
      if (!dept) throw new NotFoundError("Department");
      members = (await tx.tenantMembership.findMany({ where: { departmentId: dept.id }, select: { id: true } })).map((m) => m.id);
      teamName = dept.name as LocalizedText;
    }
    return { state, members, teamName, plan: await planDeadline(tx, input.frameworkId) };
  });
  const memberSet = new Set(members);
  const team = new Set(
    state.tasks
      .filter((t) => isOpen(t.status) && ((input.team.kind === "group" && t.groupId === input.team.id) || (t.ownerId && memberSet.has(t.ownerId))))
      .map((t) => t.id),
  );
  const shifted = applySlip(state.tasks, state.edges, team, input.months, localDate(asOf, ctx.settings.timeZone));
  const open = state.tasks.filter((t) => isOpen(t.status) && t.dueDate);
  const latest = (pick: (t: SimTask) => string) => (open.length ? open.map(pick).sort().at(-1)! : null);
  const finishBefore = latest((t) => t.dueDate!);
  const finishAfter = latest((t) => shifted.get(t.id)?.newDue ?? t.dueDate!);
  const deadline = plan?.deadline ?? null;
  const byId = new Map(state.tasks.map((t) => [t.id, t]));
  const options = { mode: ctx.settings.maturity.evidenceChanges, method: ctx.settings.maturity.aggregation };
  const late = (d: string) => deadline != null && d > deadline;
  const titles = new Map((plan?.milestones ?? []).map((m) => [m.id, m.title]));
  return {
    frameworkCode: state.framework.code,
    teamName,
    months: input.months,
    teamTasks: team.size,
    shifted: [...shifted.values()]
      .sort((a, b) => b.shiftDays - a.shiftDays || a.number - b.number)
      .map((s) => ({ id: s.id, ref: taskRef(s.number), title: byId.get(s.id)!.title, oldDue: s.oldDue, newDue: s.newDue, shiftDays: s.shiftDays, cause: s.cause })),
    pushedByDependency: [...shifted.values()].filter((s) => s.cause === "dependency").length,
    milestones: milestoneImpact(plan?.milestones ?? [], state.tasks, shifted).map((m) => ({ ...m, title: titles.get(m.id) ?? lt("", "") })),
    deadline,
    finishBefore,
    finishAfter,
    meetsDeadlineBefore: deadline && finishBefore ? !late(finishBefore) : null,
    meetsDeadlineAfter: deadline && finishAfter ? !late(finishAfter) : null,
    lateTasksBefore: open.filter((t) => late(t.dueDate!)).length,
    lateTasksAfter: open.filter((t) => late(shifted.get(t.id)?.newDue ?? t.dueDate!)).length,
    maturityAtDeadline: deadline
      ? {
          before: projectCompletion(state.controls, finishedBy(state.tasks, deadline), options).framework.after,
          after: projectCompletion(state.controls, finishedBy(state.tasks, deadline, shifted), options).framework.after,
        }
      : null,
  };
}

// ---------------------------------------------------------------------------------------------
// Cross-impact map (PLAN 5.7)

export interface CrossImpactTask {
  id: string;
  ref: string;
  title: LocalizedText;
  frameworkCode: string;
  controlCode: string;
  /** Frameworks the task serves, its own first. */
  frameworks: string[];
  refs: Array<{ ref: string; relation: string; resolved: boolean }>;
  dueDate: string | null;
}

export interface CrossImpact {
  frameworks: Array<{ code: string; name: LocalizedText; isStub: boolean }>;
  mappings: number;
  matrix: Array<{ from: string; to: string; count: number }>;
  tasks: CrossImpactTask[];
}

/** Ranks open tasks by how many frameworks they serve through control mappings. */
export async function crossImpact(ctx: RequestContext, limit = 50): Promise<CrossImpact> {
  requirePermission(ctx, "report:read");
  return withContext(ctx, async (tx) => {
    const [frameworks, mappings, tasks] = await Promise.all([
      tx.framework.findMany({ orderBy: { code: "asc" }, select: { code: true, name: true, isStub: true } }),
      tx.controlMapping.findMany({
        select: {
          fromControlId: true,
          toControlId: true,
          toRef: true,
          relation: true,
          fromControl: { select: { code: true, framework: { select: { code: true } } } },
        },
      }),
      tx.task.findMany({
        where: { controlId: { not: null }, status: { notIn: ["done", "cancelled"] } },
        select: { id: true, number: true, title: true, dueDate: true, controlId: true, control: { select: { code: true, framework: { select: { code: true } } } } },
      }),
    ]);
    const matrix = new Map<string, number>();
    for (const m of mappings) {
      const key = `${m.fromControl.framework.code}→${m.toRef.split(":")[0]}`;
      matrix.set(key, (matrix.get(key) ?? 0) + 1);
    }
    const rows: CrossImpactTask[] = tasks.map((t) => {
      const own = t.control!.framework.code;
      const refs = [
        ...mappings.filter((m) => m.fromControlId === t.controlId).map((m) => ({ ref: m.toRef, relation: m.relation, resolved: !!m.toControlId })),
        ...mappings
          .filter((m) => m.toControlId === t.controlId)
          .map((m) => ({ ref: `${m.fromControl.framework.code}:${m.fromControl.code}`, relation: m.relation, resolved: true })),
      ];
      const others = [...new Set(refs.map((r) => r.ref.split(":")[0]!).filter((c) => c !== own))].sort();
      return {
        id: t.id,
        ref: taskRef(t.number),
        title: t.title as LocalizedText,
        frameworkCode: own,
        controlCode: t.control!.code,
        frameworks: [own, ...others],
        refs,
        dueDate: t.dueDate ? isoDate(t.dueDate) : null,
      };
    });
    rows.sort((a, b) => b.frameworks.length - a.frameworks.length || b.refs.length - a.refs.length || (a.dueDate ?? "9999").localeCompare(b.dueDate ?? "9999"));
    return {
      frameworks: frameworks.map((f) => ({ code: f.code, name: f.name as LocalizedText, isStub: f.isStub })),
      mappings: mappings.length,
      matrix: [...matrix.entries()].map(([k, count]) => {
        const [from, to] = k.split("→") as [string, string];
        return { from, to, count };
      }),
      tasks: rows.filter((r) => r.frameworks.length > 1).slice(0, limit),
    };
  });
}

export function domainLabel(title: LocalizedText | undefined, code: string, lang: "ar" | "en"): string {
  return title ? `${code} ${pickText(title, lang)}`.trim() : code;
}
