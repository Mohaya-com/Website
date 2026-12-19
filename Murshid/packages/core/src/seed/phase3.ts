import { withTenant } from "@murshid/db";
import { addDays, daysBetween, localDate, pickText, weekStart, type TaskStatus } from "@murshid/shared";
import { decideAssignment, recommendAssignment, snapshotWorkload } from "../assignment";
import type { RequestContext } from "../context";
import { AppError } from "../errors";
import { createEvidence, expireEvidence, recomputeEvidenceLevels, reviewEvidence, submitEvidence } from "../evidence";
import { logger } from "../logger";
import {
  acknowledgeEscalation,
  DEFAULT_ESCALATION_STEPS,
  saveEscalationRule,
  saveReminderPolicy,
  sweepEscalations,
  sweepReminders,
} from "../reminders";
import { addComment, createTask, generateTasksFromRoadmap, getTask, listTasks, transitionTask, type TaskRow } from "../tasks";
import { DEMO_BANK_PEOPLE } from "./data";
import { actAs } from "./phase2";
import { CONTROL_OWNERS } from "./phase2-data";
import {
  AUDIT_FINDINGS,
  BACKLOG_IDEAS,
  BLOCK_REASONS,
  COMMENTS,
  CONTROL_SKILLS,
  goodEvidenceText,
  OVERRIDE_REASONS,
  REJECT_REASONS,
  weakEvidenceText,
} from "./phase3-data";

/**
 * Phase 3 demo data for Demo Bank, run through the real services as the people who would do the
 * work: the PMO generates tasks from the approved roadmap and assigns them on the engine's
 * recommendations (overriding a few, with reasons); executors start work, upload evidence and
 * hand it in; reviewers reject some and approve the rest, which closes tasks and raises control
 * levels; the sweepers send reminders and escalations. Only history that the services stamp with
 * "now" (completion times, escalation times, past weeks' workload) is back-dated afterwards, so
 * the trend charts and on-time figures look like three months of use.
 */

export interface Phase3Summary {
  tasks: number;
  byStatus: Partial<Record<TaskStatus, number>>;
  evidence: Record<string, number>;
  escalations: number;
  overrides: number;
  demo: { task: string; control: string; executor: string; reviewer: string } | null;
}

const SEED_REASON = "seed: fictional demo data";

/** What the seed does with a task. */
type Target = "done" | "review" | "progress" | "blocked" | "assigned" | "open";

/**
 * Overdue work is mostly finished or still in flight; work that is not yet due goes by how far
 * through its window it is (late in the window: mostly done or in review; early: started or
 * just assigned); work that has not started is assigned if it starts soon, otherwise open.
 */
function targetFor(task: Pick<TaskRow, "startDate" | "dueDate">, today: string, i: number): Target {
  if (!task.dueDate) return i % 2 ? "assigned" : "open";
  const days = daysBetween(today, task.dueDate);
  if (days < -10) return i % 10 < 7 ? "done" : i % 10 < 9 ? "progress" : "assigned";
  if (days < 0) return (["review", "progress", "progress", "done", "review"] as const)[i % 5]!;
  const start = task.startDate ?? addDays(task.dueDate, -21);
  const elapsed = daysBetween(start, today) / Math.max(daysBetween(start, task.dueDate), 1);
  if (elapsed >= 0.6) return (["done", "done", "review", "progress", "done", "review", "done"] as const)[i % 7]!;
  if (elapsed >= 0.2) return (["progress", "progress", "review", "blocked", "assigned", "progress", "done"] as const)[i % 7]!;
  if (elapsed >= 0) return (["progress", "assigned", "progress", "assigned", "blocked"] as const)[i % 5]!;
  if (days < 60) return i % 2 ? "assigned" : "open";
  return "open";
}

/** The quarter a self-check reviews: the one before the quarter it is due in. */
function reviewedQuarter(due: string): { q: number; year: number } {
  const [year, month] = due.split("-").map(Number) as [number, number];
  const q = Math.floor((month - 1) / 3);
  return q === 0 ? { q: 4, year: year - 1 } : { q, year };
}

export async function seedDemoBankPhase3(input: {
  tenantId: string;
  userIds: Map<string, string>;
  log: (message: string) => void;
}): Promise<Phase3Summary> {
  const { tenantId, userIds, log } = input;
  const contexts = new Map<string, RequestContext>();
  const as = async (handle: string) => {
    let ctx = contexts.get(handle);
    if (!ctx) {
      ctx = await actAs(tenantId, userIds.get(handle), handle);
      contexts.set(handle, ctx);
    }
    return ctx;
  };
  const nameOf = new Map(DEMO_BANK_PEOPLE.map((p) => [p.handle, p.name]));
  const personName = (handle: string | undefined) => (handle ? (nameOf.get(handle) ?? handle) : "—");
  const admin = await as("fahad.alqahtani");
  const pmo = await as("reem.alzahrani");
  const pmo2 = await as("majed.alomari");
  const now = new Date();
  const today = localDate(now, admin.settings.timeZone);
  const failures: string[] = [];
  /** Runs a step that the rules may refuse (a prerequisite still open, a reviewer out of scope). */
  const attempt = async <T>(label: string, fn: () => Promise<T>): Promise<T | null> => {
    try {
      return await fn();
    } catch (error) {
      if (!(error instanceof AppError)) throw error;
      failures.push(`${label}: ${error.message}`);
      return null;
    }
  };

  // ---------------------------------------------------------------------------------------------
  // Policies, control needs and people's availability

  log("  reminder policy, escalation rule, control skills…");
  await saveReminderPolicy(admin, { priority: null, offsetDays: [7, 3, 1, 0] });
  await saveReminderPolicy(admin, { priority: "critical", offsetDays: [14, 7, 3, 1, 0] });
  await saveEscalationRule(admin, { priority: null, steps: DEFAULT_ESCALATION_STEPS });
  await saveEscalationRule(admin, {
    priority: "critical",
    steps: [
      { daysOverdue: 1, recipients: ["owner", "reviewer", "manager"] },
      { daysOverdue: 3, recipients: ["role:pmo"] },
      { daysOverdue: 5, recipients: ["role:cio"] },
    ],
  });

  const skillsOf = new Map(DEMO_BANK_PEOPLE.map((p) => [p.handle, p.skills ?? {}]));
  const { members, controls, roadmapId } = await withTenant(
    { tenantId, actorType: "system" },
    async (tx) => {
      const memberships = await tx.tenantMembership.findMany({
        where: { userId: { in: [...userIds.values()] } },
        select: { id: true, userId: true },
      });
      const handleOfUser = new Map([...userIds.entries()].map(([h, u]) => [u, h]));
      const members = new Map(memberships.map((m) => [m.id, handleOfUser.get(m.userId)!]));
      const controls = await tx.control.findMany({
        where: { framework: { tenantId: null, code: "SAMA-ITGF", status: "published" }, parentId: null },
        select: { id: true, code: true },
      });
      // Demo Bank's own staffing judgement: a control needs its owner's main specialism, except
      // the three whose official titles are confirmed, which get the matching skill.
      for (const c of controls) {
        const owner = CONTROL_OWNERS[c.code];
        const top = Object.entries(owner ? (skillsOf.get(owner) ?? {}) : {}).sort((a, b) => b[1] - a[1])[0];
        const needs = CONTROL_SKILLS[c.code] ?? { skills: top ? [{ key: top[0], level: 3 }] : [] };
        await tx.controlStatus.updateMany({
          where: { controlId: c.id },
          data: { requiredSkills: needs.skills, certifications: needs.certifications ?? [] },
        });
      }
      const byHandle = new Map([...members.entries()].map(([id, h]) => [h, id]));
      // One engineer is on leave for the next fortnight; one works part-time on the programme.
      await tx.userProfile.update({
        where: { membershipId: byHandle.get("bandar.alharthi")! },
        data: { availability: [{ from: addDays(today, 2), to: addDays(today, 16), reason: "leave" }] },
      });
      await tx.userProfile.update({ where: { membershipId: byHandle.get("mohammed.alyami")! }, data: { capacityHoursPerWeek: 20 } });
      const roadmap = await tx.roadmap.findFirstOrThrow({ where: { status: "approved" }, orderBy: { approvedAt: "desc" } });
      return { members, controls, roadmapId: roadmap.id };
    },
    { reason: SEED_REASON },
  );
  const controlByCode = new Map(controls.map((c) => [c.code, c.id]));
  const handleOf = (membershipId: string | null | undefined) => (membershipId ? members.get(membershipId) : undefined);

  // ---------------------------------------------------------------------------------------------
  // Tasks: the approved roadmap, quarterly self-checks and audit findings

  log("  generating tasks from the approved roadmap…");
  const generated = await generateTasksFromRoadmap(pmo, roadmapId);

  log("  quarterly self-checks and audit findings…");
  const ownedCodes = Object.keys(CONTROL_OWNERS).filter((code) => controlByCode.has(code));
  // Every control this quarter; the operational domains (3.3, 3.4) also last quarter.
  const selfChecks = [
    ...ownedCodes.filter((code) => /^3\.[34]\./.test(code)).map((code, i) => ({ code, due: addDays(today, -150 + i * 3) })),
    ...ownedCodes.map((code, i) => ({ code, due: addDays(today, -70 + i * 3) })),
  ];
  for (const [i, { code, due }] of selfChecks.entries()) {
    const { q, year } = reviewedQuarter(due);
    await createTask(i % 2 ? pmo2 : pmo, {
      title: { ar: `المراجعة الذاتية للربع ${q} من ${year}: الضابط ${code}`, en: `Q${q} ${year} self-check: control ${code}` },
      description: {
        ar: "مراجعة تشغيل الضابط خلال الربع وتوثيق الاستثناءات.",
        en: "Review how the control operated during the quarter and record any exceptions.",
      },
      controlId: controlByCode.get(code)!,
      priority: "medium",
      startDate: addDays(due, -14),
      dueDate: due,
      estimateHours: 6,
      requiredEvidence: [{ ar: "سجل المراجعة الذاتية الموقّع", en: "Signed self-check record" }],
    });
  }
  for (const finding of AUDIT_FINDINGS) {
    const due = addDays(today, finding.due);
    await createTask(pmo, {
      title: finding.title,
      description: finding.description,
      controlId: finding.control ? (controlByCode.get(finding.control) ?? null) : null,
      priority: finding.priority,
      startDate: addDays(due, -21),
      dueDate: due,
      estimateHours: 16,
      requiredEvidence: finding.evidence,
    });
  }

  const all = (await listTasks(pmo, { limit: 1000 })).sort(
    (a, b) => (a.dueDate ?? "9999").localeCompare(b.dueDate ?? "9999") || a.number - b.number,
  );

  // Evidence moves a control's level only through maturity criteria (ITGF has working-text
  // criteria at level 3 only), so the demo task is the earliest roadmap task that targets a level
  // with criteria, for a control assessed below it, in a governance domain (where the Head of IT
  // Governance can approve evidence). Its prerequisites are finished; the control's other
  // criteria-bearing work is not, so approving the demo evidence visibly raises the level.
  const { criterionText, criteriaLevels, assessed } = await withTenant({ tenantId, actorType: "system" }, async (tx) => {
    const rows = await tx.maturityCriterion.findMany({ select: { id: true, text: true, level: { select: { level: true } } } });
    const statuses = await tx.controlStatus.findMany({ select: { controlId: true, assessedLevel: true } });
    return {
      criterionText: new Map(rows.map((r) => [r.id, r.text])),
      criteriaLevels: new Set(rows.map((r) => r.level.level)),
      assessed: new Map(statuses.map((r) => [r.controlId, r.assessedLevel ?? 0])),
    };
  });
  const generatedIds = new Set(generated.taskIds);
  const provesLevel = (t: TaskRow) => t.targetLevel != null && [...criteriaLevels].some((l) => l > 0 && l <= t.targetLevel!);
  const demoTask = all.find(
    (t) =>
      generatedIds.has(t.id) &&
      t.control != null &&
      /^3\.[12]\./.test(t.control.code) &&
      provesLevel(t) &&
      (assessed.get(t.control.id) ?? 0) < t.targetLevel!,
  );
  const demoControlId = demoTask?.control?.id ?? null;
  const demoPrerequisites = new Set(demoTask?.dependsOnIds ?? []);

  // ---------------------------------------------------------------------------------------------
  // Working the tasks

  log(`  working ${all.length} tasks (assignment, evidence, reviews)…`);
  let overrides = 0;

  const assign = async (task: TaskRow, i: number, chooser: RequestContext) => {
    const rec = await recommendAssignment(chooser, task.id, now);
    let chosen = rec.top[0];
    if (!chosen) return null;
    let reason: string | undefined;
    if (i % 9 === 4 && rec.top[1] && rec.canOverride) {
      chosen = rec.top[1];
      reason = OVERRIDE_REASONS[overrides % OVERRIDE_REASONS.length];
      overrides++;
    }
    const decided = await attempt(`${task.ref} executor`, () =>
      decideAssignment(chooser, task.id, { kind: "executor", chosenId: chosen!.membershipId, reason }, now),
    );
    if (!decided) return null;
    const after = await recommendAssignment(chooser, task.id, now);
    const reviewer = after.reviewers[0];
    if (reviewer) {
      await attempt(`${task.ref} reviewer`, () => decideAssignment(chooser, task.id, { kind: "reviewer", chosenId: reviewer.membershipId }, now));
    }
    return { ownerId: chosen.membershipId, reviewerId: reviewer?.membershipId ?? null };
  };

  const move = (ctx: RequestContext, task: TaskRow, to: TaskStatus, reason?: string) =>
    attempt(`${task.ref} → ${to}`, () => transitionTask(ctx, task.id, { to, ...(reason ? { reason } : {}) }));

  /** Uploads the task's missing evidence; returns record ids by required key. */
  const upload = async (
    ctx: RequestContext,
    task: TaskRow,
    options: { weakFirst?: boolean; validUntil?: string; submit: boolean; ownerName: string; reviewerName: string },
  ) => {
    const detail = await getTask(ctx, task.id);
    const periodEnd = addDays(detail.dueDate && detail.dueDate < today ? detail.dueDate : today, -1);
    const periodStart = addDays(periodEnd, -89);
    const ids = new Map<string, string>();
    for (const [n, item] of detail.requiredEvidence.filter((r) => !r.satisfied).entries()) {
      const title = pickText(item.title, "en") || pickText(item.title, "ar");
      const weak = options.weakFirst && n === 0;
      const text = weak
        ? weakEvidenceText(title)
        : goodEvidenceText({
            title,
            item: pickText(detail.title, "en"),
            owner: options.ownerName,
            approver: options.reviewerName,
            periodStart,
            periodEnd,
            criteria: item.criterionIds.map((id) => pickText(criterionText.get(id), "en")).filter(Boolean),
          });
      const id = await createEvidence(
        ctx,
        {
          taskId: task.id,
          requiredKey: item.key,
          title,
          kind: "file",
          periodStart,
          periodEnd,
          validUntil: options.validUntil ?? addDays(periodEnd, 365),
        },
        { fileName: `${task.ref}-${item.key}.md`, bytes: new TextEncoder().encode(text) },
      );
      if (options.submit) await submitEvidence(ctx, id);
      ids.set(item.key, id);
    }
    return ids;
  };

  let doneCount = 0;
  const expiredIds: string[] = [];
  for (const [i, task] of all.entries()) {
    if (task.id === demoTask?.id) continue;
    let target = targetFor(task, today, i);
    if (demoPrerequisites.has(task.id)) target = "done";
    else if (demoControlId && task.control?.id === demoControlId && provesLevel(task) && target !== "open") target = "assigned";
    if (target === "open") continue;

    const chooser = i % 3 === 2 ? pmo2 : pmo;
    const people = await assign(task, i, chooser);
    if (!people) continue;
    const ownerHandle = handleOf(people.ownerId);
    const reviewerHandle = handleOf(people.reviewerId);
    if (!ownerHandle || target === "assigned") continue;
    const owner = await as(ownerHandle);

    if (!(await move(owner, task, "in_progress"))) continue;
    if (i % 3 === 0) {
      await addComment(owner, task.id, { body: COMMENTS[i % COMMENTS.length]!, mentions: [] });
      if (i % 2 === 0)
        await addComment(chooser, task.id, { body: COMMENTS[(i + 3) % COMMENTS.length]!, mentions: [people.ownerId] });
    }
    if (target === "blocked") {
      await move(owner, task, "blocked", BLOCK_REASONS[i % BLOCK_REASONS.length]);
      continue;
    }
    if (target === "progress") {
      // Some work in flight already has a draft with the coach's report.
      if (i % 2 === 0) await attempt(`${task.ref} draft`, () => upload(owner, task, { submit: false, ownerName: personName(ownerHandle), reviewerName: personName(reviewerHandle) }));
      continue;
    }
    if (!reviewerHandle) continue;
    const reviewer = await as(reviewerHandle);
    const rejectFirst = i % 5 === 1;
    const expiring = target === "done" && i % 11 === 3;
    const expired = target === "done" && i % 37 === 7;
    // Evidence that has since expired is approved while still valid and expired afterwards.
    const validUntil = expired ? today : expiring ? addDays(today, 4 + (i % 8)) : undefined;
    const ids = await attempt(`${task.ref} evidence`, () =>
      upload(owner, task, {
        weakFirst: rejectFirst,
        validUntil,
        submit: true,
        ownerName: personName(ownerHandle),
        reviewerName: personName(reviewerHandle),
      }),
    );
    if (!ids) continue;
    if (!(await move(owner, task, "in_review"))) continue;

    if (rejectFirst) {
      const [key, weakId] = [...ids.entries()][0]!;
      await attempt(`${task.ref} reject`, () =>
        reviewEvidence(reviewer, weakId, { verdict: "reject", reason: REJECT_REASONS[i % REJECT_REASONS.length] }),
      );
      // The reviewer's rejection sends the task back; the executor uploads a better version.
      const detail = await getTask(owner, task.id);
      const item = detail.requiredEvidence.find((r) => r.key === key)!;
      const title = pickText(item.title, "en") || pickText(item.title, "ar");
      const periodEnd = addDays(detail.dueDate && detail.dueDate < today ? detail.dueDate : today, -1);
      const fixed = await createEvidence(
        owner,
        { previousId: weakId, title, kind: "file", periodStart: addDays(periodEnd, -89), periodEnd, validUntil: addDays(periodEnd, 365) },
        {
          fileName: `${task.ref}-${key}-v2.md`,
          bytes: new TextEncoder().encode(
            goodEvidenceText({
              title,
              item: pickText(detail.title, "en"),
              owner: personName(ownerHandle),
              approver: personName(reviewerHandle),
              periodStart: addDays(periodEnd, -89),
              periodEnd,
              criteria: item.criterionIds.map((id) => pickText(criterionText.get(id), "en")).filter(Boolean),
            }),
          ),
        },
      );
      await submitEvidence(owner, fixed);
      ids.set(key, fixed);
      if (detail.status !== "in_review") await move(owner, task, "in_review");
    }
    if (target === "review") continue;
    for (const id of ids.values()) await attempt(`${task.ref} approve`, () => reviewEvidence(reviewer, id, { verdict: "approve" }));
    if (expired) expiredIds.push(...ids.values());
    doneCount++;
  }

  // Ideas waiting in the backlog, and one finding closed as a duplicate.
  for (const idea of BACKLOG_IDEAS) await createTask(pmo2, { ...idea, status: "backlog", priority: "low" });
  const duplicate = all.find((t) => t.status === "todo" && !t.owner && pickText(t.title, "en") === pickText(AUDIT_FINDINGS.at(-1)!.title, "en"));
  if (duplicate)
    await move(pmo, duplicate, "cancelled", "Covered by the backup and recovery item already on the roadmap; closed to avoid duplicate work.");

  // ---------------------------------------------------------------------------------------------
  // The demo task: the executor has started; evidence, review and the level change are the demo.

  let demo: Phase3Summary["demo"] = null;
  if (demoTask) {
    const executor = "lama.alsubaie";
    const reviewerHandle = "fahad.alqahtani";
    const byHandle = new Map([...members.entries()].map(([id, h]) => [h, id]));
    const rec = await recommendAssignment(pmo, demoTask.id, now);
    const executorId = byHandle.get(executor)!;
    await decideAssignment(
      pmo,
      demoTask.id,
      {
        kind: "executor",
        chosenId: executorId,
        reason: rec.top[0]?.membershipId === executorId ? undefined : "لمى تملك سياق السياسات في هذا المجال وتعمل على الوثائق المرتبطة.",
      },
      now,
    );
    const reviewers = (await recommendAssignment(pmo, demoTask.id, now)).reviewers;
    const reviewerId = byHandle.get(reviewerHandle)!;
    await decideAssignment(pmo, demoTask.id, {
      kind: "reviewer",
      chosenId: reviewerId,
      reason: reviewers[0]?.membershipId === reviewerId ? undefined : "مدير حوكمة التقنية مالك المجال ويراجع أدلة الحوكمة.",
    });
    const lama = await as(executor);
    await move(lama, demoTask, "in_progress");
    await addComment(pmo, demoTask.id, {
      body: "لمى، هذه المهمة ضمن مرحلة الأساسيات. ارفعي الأدلة المطلوبة وسيراجعها فهد.",
      mentions: [executorId, reviewerId],
    });
    demo = { task: demoTask.ref, control: demoTask.control!.code, executor, reviewer: reviewerHandle };
  }

  // ---------------------------------------------------------------------------------------------
  // Sweepers, then back-dated history

  log("  reminders, escalations, evidence expiry, workload…");
  if (expiredIds.length) {
    await withTenant(
      { tenantId, actorType: "system" },
      async (tx) => {
        const lapsed = new Date(`${addDays(today, -2)}T00:00:00Z`);
        await tx.evidence.updateMany({
          where: { id: { in: expiredIds } },
          data: { status: "expired", validUntil: lapsed, expiredAt: new Date(lapsed.getTime() + 86_400_000) },
        });
        const links = await tx.evidenceControl.findMany({ where: { evidenceId: { in: expiredIds } }, select: { controlId: true } });
        await recomputeEvidenceLevels(tx, admin, [...new Set(links.map((l) => l.controlId))], now);
      },
      { reason: SEED_REASON, role: "owner" },
    );
  }
  await sweepReminders(tenantId, now);
  const escalations = await sweepEscalations(tenantId, now);
  await expireEvidence(tenantId, now);
  await snapshotWorkload(tenantId, now);
  // The busiest engineer has just been seconded half-time to another project: with the same
  // open work and less capacity they are over the line now, as they have been for weeks (the
  // history below), so team health flags them and suggests moving work to people with room.
  const busiest = await withTenant(
    { tenantId, actorType: "system" },
    async (tx) => {
      const week = new Date(`${weekStart(today)}T00:00:00Z`);
      const top = await tx.workloadSnapshot.findFirst({ where: { weekStart: week }, orderBy: { openHours: "desc" } });
      if (!top) return null;
      const horizon = admin.settings.assignment.horizonWeeks;
      const capacity = Math.max(8, Math.round(top.openHours / (horizon * 1.4)));
      await tx.userProfile.update({ where: { membershipId: top.membershipId }, data: { capacityHoursPerWeek: capacity } });
      return top.membershipId;
    },
    { reason: SEED_REASON },
  );
  await snapshotWorkload(tenantId, now);

  await withTenant(
    { tenantId, actorType: "system" },
    async (tx) => {
      // Completion times: overdue work finished around its due date (a few days early, one in six
      // late); work due later finished in the last fortnight, after it started.
      const done = await tx.task.findMany({
        where: { status: "done" },
        select: { id: true, number: true, startDate: true, dueDate: true },
      });
      const day = 86_400_000;
      for (const t of done) {
        if (!t.dueDate) continue;
        const shift = t.number % 6 === 0 ? 1 + (t.number % 4) : -(t.number % 5);
        let at = t.dueDate.getTime() + shift * day + 11 * 3_600_000;
        if (at >= now.getTime()) at = now.getTime() - (1 + (t.number % 12)) * day;
        if (t.startDate && at < t.startDate.getTime()) at = t.startDate.getTime() + day;
        await tx.task.update({ where: { id: t.id }, data: { completedAt: new Date(Math.min(at, now.getTime())) } });
      }
      // Escalation steps fire on the day they fall due, not all at seed time.
      const fired = await tx.escalation.findMany({ select: { id: true, dueDate: true, daysOverdue: true } });
      for (const e of fired) {
        const at = new Date(e.dueDate.getTime() + e.daysOverdue * 86_400_000 + 8 * 3_600_000);
        await tx.escalation.update({ where: { id: e.id }, data: { triggeredAt: at < now ? at : now } });
      }
      // Past weeks' workload, so team health has a trend: a little lighter each week back,
      // except for whoever is busiest now, who has been over the line for a month.
      const current = await tx.workloadSnapshot.findMany({ where: { weekStart: new Date(`${weekStart(today)}T00:00:00Z`) } });
      for (const row of current) {
        for (let w = 1; w <= 6; w++) {
          const week = new Date(`${addDays(weekStart(today), -7 * w)}T00:00:00Z`);
          const factor = row.membershipId === busiest ? 1 : Math.max(0.35, 1 - w * 0.09 - ((row.loadIndex * 10 + w) % 3) * 0.05);
          const loadIndex = row.membershipId === busiest ? 1.2 + ((w * 7) % 4) * 0.05 : row.loadIndex * factor;
          await tx.workloadSnapshot.upsert({
            where: { membershipId_weekStart: { membershipId: row.membershipId, weekStart: week } },
            create: {
              tenantId,
              membershipId: row.membershipId,
              weekStart: week,
              loadIndex,
              openHours: row.openHours * factor,
              overdueCount: Math.max(0, row.overdueCount - w),
            },
            update: {},
          });
        }
      }
    },
    // Escalations are append-only for the app role; back-dating history is the seed's job.
    { reason: SEED_REASON, timeoutMs: 120_000, role: "owner" },
  );

  // Some escalations have been seen by the people they went to.
  const open = await withTenant({ tenantId, actorType: "system" }, (tx) =>
    tx.escalation.findMany({ where: { stepIndex: 0 }, select: { id: true, recipientIds: true }, take: 12 }),
  );
  for (const [i, e] of open.entries()) {
    const handle = i % 2 ? undefined : handleOf(e.recipientIds[0]);
    if (handle) await attempt("acknowledge", async () => acknowledgeEscalation(await as(handle), e.id));
  }

  // The seeded notifications are history: they stay in everyone's notification centre, but the
  // worker should not email them all when it starts, so Mailpit shows only what the demo does.
  await withTenant(
    { tenantId, actorType: "system" },
    (tx) => tx.outboxEvent.updateMany({ where: { tenantId, processedAt: null }, data: { processedAt: now } }),
    { reason: SEED_REASON, role: "owner" },
  );

  const counts = await withTenant({ tenantId, actorType: "system" }, async (tx) => ({
    tasks: await tx.task.groupBy({ by: ["status"], _count: { _all: true } }),
    evidence: await tx.evidence.groupBy({ by: ["status"], _count: { _all: true } }),
  }));
  if (failures.length && process.env.SEED_DEBUG) for (const f of failures) log(`    refused: ${f}`);
  else if (failures.length) logger().debug({ failures }, "phase 3 seed steps the rules refused");
  log(`  ${doneCount} tasks closed; ${failures.length} steps refused by the rules (expected: open prerequisites, scopes).`);
  return {
    tasks: counts.tasks.reduce((n, r) => n + r._count._all, 0),
    byStatus: Object.fromEntries(counts.tasks.map((r) => [r.status, r._count._all])),
    evidence: Object.fromEntries(counts.evidence.map((r) => [r.status, r._count._all])),
    escalations,
    overrides,
    demo,
  };
}
