import { withTenant, type Tx } from "@murshid/db";
import {
  addDays,
  daysBetween,
  evidenceRef,
  isoDate,
  localDate,
  localParts,
  parseTenantSettings,
  pickText,
  taskRef,
  weekStart,
  type Locale,
  type LocalizedText,
  type TaskStatus,
  type TenantSettings,
} from "@murshid/shared";
import { config } from "../config";
import { membershipNames, requirePermission, rolePermissions, withContext, type RequestContext } from "../context";
import { ValidationError } from "../errors";
import { deliverDirectEmail, renderLayout, type EmailContent } from "../notifications";

/**
 * The weekly digest and the executive summary (PLAN 3.8). Each person gets their week: what is
 * overdue, due soon, waiting for their review and about to expire. Holders of `report:export`
 * (CRO, CIO, PMO) also get the tenant's numbers. Sent once per week, on the first working day
 * at the notification hour, through the same delivery log as notifications.
 */

const OPEN: TaskStatus[] = ["backlog", "todo", "in_progress", "blocked", "in_review"];
const DUE_SOON_DAYS = 7;

export interface DigestTask {
  id: string;
  ref: string;
  title: LocalizedText;
  dueDate: string | null;
  /** Days overdue (positive) or days left (negative or zero), from the due date. */
  daysOverdue: number | null;
  status: TaskStatus;
  owner?: string | null;
}

export interface PersonalDigest {
  today: string;
  weekStart: string;
  overdue: DigestTask[];
  dueSoon: DigestTask[];
  toReview: DigestTask[];
  evidenceToReview: number;
  expiring: Array<{ id: string; ref: string; title: string; validUntil: string }>;
  escalations: number;
  doneLastWeek: number;
}

export function isEmptyDigest(d: PersonalDigest): boolean {
  return (
    !d.overdue.length && !d.dueSoon.length && !d.toReview.length && !d.evidenceToReview && !d.expiring.length && !d.escalations
  );
}

function line(t: { id: string; number: number; title: unknown; dueDate: Date | null; status: string }, today: string): DigestTask {
  const due = t.dueDate ? isoDate(t.dueDate) : null;
  return {
    id: t.id,
    ref: taskRef(t.number),
    title: t.title as LocalizedText,
    dueDate: due,
    daysOverdue: due ? daysBetween(due, today) : null,
    status: t.status as TaskStatus,
  };
}

const day = (date: string) => new Date(`${date}T00:00:00Z`);

export async function personalDigest(tx: Tx, membershipId: string, settings: TenantSettings, now: Date = new Date()): Promise<PersonalDigest> {
  const today = localDate(now, settings.timeZone);
  const select = { id: true, number: true, title: true, dueDate: true, status: true } as const;
  const [overdue, dueSoon, toReview, evidenceToReview, expiring, escalations, doneLastWeek] = await Promise.all([
    tx.task.findMany({
      where: { ownerId: membershipId, status: { in: OPEN }, dueDate: { lt: day(today) } },
      orderBy: { dueDate: "asc" },
      take: 20,
      select,
    }),
    tx.task.findMany({
      where: { ownerId: membershipId, status: { in: OPEN }, dueDate: { gte: day(today), lte: day(addDays(today, DUE_SOON_DAYS)) } },
      orderBy: { dueDate: "asc" },
      take: 20,
      select,
    }),
    tx.task.findMany({ where: { reviewerId: membershipId, status: "in_review" }, orderBy: { dueDate: "asc" }, take: 20, select }),
    tx.evidence.count({ where: { status: "submitted", tasks: { some: { task: { reviewerId: membershipId } } } } }),
    tx.evidence.findMany({
      where: {
        status: "approved",
        OR: [{ createdById: membershipId }, { submittedById: membershipId }],
        validUntil: { gte: day(today), lte: day(addDays(today, settings.tasks.evidenceExpiryWarningDays)) },
      },
      orderBy: { validUntil: "asc" },
      take: 20,
      select: { id: true, number: true, version: true, title: true, validUntil: true },
    }),
    tx.escalation.count({ where: { recipientIds: { has: membershipId }, acknowledgedAt: null, task: { status: { in: OPEN } } } }),
    tx.task.count({ where: { ownerId: membershipId, status: "done", completedAt: { gte: new Date(now.getTime() - 7 * 86_400_000) } } }),
  ]);
  // Evidence already renewed (a newer version waiting or approved) needs no reminder.
  const renewed = new Set(
    (
      await tx.evidence.findMany({
        where: { number: { in: expiring.map((e) => e.number) }, status: { in: ["submitted", "approved"] } },
        select: { number: true, version: true },
      })
    )
      .filter((v) => expiring.some((e) => e.number === v.number && v.version > e.version))
      .map((v) => v.number),
  );
  return {
    today,
    weekStart: weekStart(today),
    overdue: overdue.map((t) => line(t, today)),
    dueSoon: dueSoon.map((t) => line(t, today)),
    toReview: toReview.map((t) => line(t, today)),
    evidenceToReview,
    expiring: expiring
      .filter((e) => !renewed.has(e.number))
      .map((e) => ({ id: e.id, ref: evidenceRef(e.number), title: e.title, validUntil: isoDate(e.validUntil!) })),
    escalations,
    doneLastWeek,
  };
}

// ---------------------------------------------------------------------------------------------
// Executive summary

export interface ExecutiveSummary {
  today: string;
  frameworks: Array<{
    id: string;
    code: string;
    name: LocalizedText;
    level: number | null;
    target: number | null;
    atTarget: number | null;
    /** Change in level over the last seven days. */
    change: number | null;
  }>;
  tasks: { open: number; overdue: number; doneLastWeek: number; createdLastWeek: number; onTimeRate: number | null };
  evidence: { approvedLastWeek: number; rejectedLastWeek: number; awaitingReview: number; expiringSoon: number };
  escalations: { open: number; raisedLastWeek: number };
  topOverdue: DigestTask[];
  /** People above the tenant's overload threshold in the latest weekly snapshot. */
  overloaded: number;
}

export async function executiveSummaryData(tx: Tx, settings: TenantSettings, now: Date = new Date()): Promise<ExecutiveSummary> {
  const today = localDate(now, settings.timeZone);
  const weekAgo = new Date(now.getTime() - 7 * 86_400_000);
  const monthAgo = new Date(now.getTime() - 30 * 86_400_000);
  const [frameworkIds, open, overdue, doneLastWeek, createdLastWeek, doneMonth, approved, rejected, awaiting, expiringSoon, openEsc, raised, top, latestWeek] =
    await Promise.all([
      tx.controlStatus.findMany({ distinct: ["frameworkId"], select: { frameworkId: true } }),
      tx.task.count({ where: { status: { in: OPEN } } }),
      tx.task.count({ where: { status: { in: OPEN }, dueDate: { lt: day(today) } } }),
      tx.task.count({ where: { status: "done", completedAt: { gte: weekAgo } } }),
      tx.task.count({ where: { createdAt: { gte: weekAgo } } }),
      // Counted in SQL: a month of a large bank's completed tasks is thousands of rows.
      tx.$queryRaw<[{ done: number; on_time: number }]>`
        SELECT count(*)::int AS done,
               count(*) FILTER (WHERE (completed_at AT TIME ZONE 'UTC')::date <= due_date)::int AS on_time
          FROM app.task WHERE status = 'done' AND completed_at >= ${monthAgo} AND due_date IS NOT NULL`,
      tx.evidenceReview.count({ where: { verdict: "approve", createdAt: { gte: weekAgo } } }),
      tx.evidenceReview.count({ where: { verdict: "reject", createdAt: { gte: weekAgo } } }),
      tx.evidence.count({ where: { status: "submitted" } }),
      tx.evidence.count({
        where: { status: "approved", validUntil: { gte: day(today), lte: day(addDays(today, settings.tasks.evidenceExpiryWarningDays)) } },
      }),
      tx.escalation.count({ where: { acknowledgedAt: null, task: { status: { in: OPEN } } } }),
      tx.escalation.count({ where: { triggeredAt: { gte: weekAgo } } }),
      tx.task.findMany({
        where: { status: { in: OPEN }, dueDate: { lt: day(today) } },
        orderBy: [{ dueDate: "asc" }, { number: "asc" }],
        take: 5,
        select: { id: true, number: true, title: true, dueDate: true, status: true, ownerId: true },
      }),
      tx.workloadSnapshot.findFirst({ orderBy: { weekStart: "desc" }, select: { weekStart: true } }),
    ]);
  const ids = frameworkIds.map((f) => f.frameworkId);
  const frameworks = ids.length
    ? await tx.framework.findMany({ where: { id: { in: ids } }, select: { id: true, code: true, name: true }, orderBy: { code: "asc" } })
    : [];
  const levels = await Promise.all(
    frameworks.map(async (f) => {
      const [current, before] = await Promise.all([
        tx.maturitySnapshot.findFirst({ where: { scope: "framework", scopeId: f.id }, orderBy: { takenAt: "desc" } }),
        tx.maturitySnapshot.findFirst({ where: { scope: "framework", scopeId: f.id, takenAt: { lte: weekAgo } }, orderBy: { takenAt: "desc" } }),
      ]);
      const level = current?.level ?? null;
      return {
        id: f.id,
        code: f.code,
        name: f.name as LocalizedText,
        level,
        target: current?.target ?? null,
        atTarget: current?.atTarget ?? null,
        change: level != null && before?.level != null ? Math.round((level - before.level) * 100) / 100 : null,
      };
    }),
  );
  const [{ done: doneInMonth, on_time: onTime }] = doneMonth;
  const owners = await membershipNames(tx, top.map((t) => t.ownerId));
  const overloaded = latestWeek
    ? await tx.workloadSnapshot.count({ where: { weekStart: latestWeek.weekStart, loadIndex: { gt: settings.teamHealth.overloaded } } })
    : 0;
  return {
    today,
    frameworks: levels,
    tasks: {
      open,
      overdue,
      doneLastWeek,
      createdLastWeek,
      onTimeRate: doneInMonth ? Math.round((onTime / doneInMonth) * 100) / 100 : null,
    },
    evidence: { approvedLastWeek: approved, rejectedLastWeek: rejected, awaitingReview: awaiting, expiringSoon },
    escalations: { open: openEsc, raisedLastWeek: raised },
    topOverdue: top.map((t) => ({ ...line(t, today), owner: t.ownerId ? (owners.get(t.ownerId) ?? null) : null })),
    overloaded,
  };
}

/** For the dashboard. */
export async function executiveSummary(ctx: RequestContext, now: Date = new Date()): Promise<ExecutiveSummary> {
  requirePermission(ctx, "report:read");
  return withContext(ctx, (tx) => executiveSummaryData(tx, ctx.settings, now));
}

/** The signed-in person's week, for the dashboard and "my tasks". */
export async function myDigest(ctx: RequestContext, now: Date = new Date()): Promise<PersonalDigest> {
  if (!ctx.membershipId) throw new ValidationError("Only tenant members have a digest");
  const membershipId = ctx.membershipId;
  return withContext(ctx, (tx) => personalDigest(tx, membershipId, ctx.settings, now));
}

// ---------------------------------------------------------------------------------------------
// Email

const TEXT = {
  ar: {
    subject: (d: string) => `ملخصك الأسبوعي في كيوبترا (${d})`,
    heading: "ملخصك الأسبوعي",
    intro: (done: number) => (done ? `أنجزت ${done} من المهام خلال الأسبوع الماضي.` : "إليك ما يحتاج إلى انتباهك هذا الأسبوع."),
    overdue: "مهام متأخرة",
    dueSoon: "مستحقة خلال سبعة أيام",
    toReview: "مهام بانتظار مراجعتك",
    evidence: (n: number) => `${n} من الأدلة بانتظار مراجعتك.`,
    expiring: "أدلة تنتهي صلاحيتها قريبًا",
    escalations: (n: number) => `${n} من التصعيدات المفتوحة موجهة إليك.`,
    late: (n: number) => `متأخرة ${n} يومًا`,
    due: (d: string) => `الاستحقاق ${d}`,
    validUntil: (d: string) => `صالح حتى ${d}`,
    nothing: "لا شيء يحتاج إلى انتباهك هذا الأسبوع.",
    open: "فتح مهامي",
    exec: "ملخص تنفيذي",
    level: (code: string, l: string, t: string, c: string) => `${code}: المستوى ${l} من ${t}${c}`,
    change: (c: number) => (c > 0 ? ` (ارتفع ${c})` : c < 0 ? ` (انخفض ${-c})` : " (دون تغيير)"),
    tasks: (s: ExecutiveSummary["tasks"]) =>
      `المهام: ${s.open} مفتوحة، ${s.overdue} متأخرة، ${s.doneLastWeek} أُنجزت هذا الأسبوع${s.onTimeRate != null ? `، والإنجاز في الموعد ${Math.round(s.onTimeRate * 100)}٪ خلال ٣٠ يومًا` : ""}.`,
    evidenceStats: (s: ExecutiveSummary["evidence"]) =>
      `الأدلة: ${s.approvedLastWeek} اعتُمدت و${s.rejectedLastWeek} رُفضت هذا الأسبوع، ${s.awaitingReview} بانتظار المراجعة، ${s.expiringSoon} تنتهي قريبًا.`,
    escalationStats: (s: ExecutiveSummary["escalations"], overloaded: number) =>
      `التصعيدات: ${s.open} مفتوحة (${s.raisedLastWeek} جديدة). أشخاص فوق طاقتهم: ${overloaded}.`,
    topOverdue: "أكثر المهام تأخرًا",
  },
  en: {
    subject: (d: string) => `Your weekly QuPetra digest (${d})`,
    heading: "Your week",
    intro: (done: number) => (done ? `You completed ${done} task${done === 1 ? "" : "s"} last week.` : "Here is what needs your attention this week."),
    overdue: "Overdue tasks",
    dueSoon: "Due in the next seven days",
    toReview: "Tasks waiting for your review",
    evidence: (n: number) => `${n} evidence record${n === 1 ? "" : "s"} waiting for your review.`,
    expiring: "Evidence expiring soon",
    escalations: (n: number) => `${n} open escalation${n === 1 ? "" : "s"} addressed to you.`,
    late: (n: number) => `${n} day${n === 1 ? "" : "s"} late`,
    due: (d: string) => `due ${d}`,
    validUntil: (d: string) => `valid until ${d}`,
    nothing: "Nothing needs your attention this week.",
    open: "Open my tasks",
    exec: "Executive summary",
    level: (code: string, l: string, t: string, c: string) => `${code}: level ${l} of ${t}${c}`,
    change: (c: number) => (c > 0 ? ` (up ${c})` : c < 0 ? ` (down ${-c})` : " (no change)"),
    tasks: (s: ExecutiveSummary["tasks"]) =>
      `Tasks: ${s.open} open, ${s.overdue} overdue, ${s.doneLastWeek} done this week${s.onTimeRate != null ? `; ${Math.round(s.onTimeRate * 100)}% on time over 30 days` : ""}.`,
    evidenceStats: (s: ExecutiveSummary["evidence"]) =>
      `Evidence: ${s.approvedLastWeek} approved and ${s.rejectedLastWeek} rejected this week, ${s.awaitingReview} awaiting review, ${s.expiringSoon} expiring soon.`,
    escalationStats: (s: ExecutiveSummary["escalations"], overloaded: number) =>
      `Escalations: ${s.open} open (${s.raisedLastWeek} new). People over capacity: ${overloaded}.`,
    topOverdue: "Most overdue",
  },
} as const;

/** Renders the digest (and the executive summary, when given) in the reader's language. */
export function renderDigestEmail(d: PersonalDigest, exec: ExecutiveSummary | null, locale: Locale, appUrl: string): EmailContent {
  const x = TEXT[locale];
  const taskItem = (t: DigestTask) => ({
    text: `${t.ref} ${pickText(t.title, locale)}`,
    href: `${appUrl}/tasks/${t.id}`,
    meta: [
      t.daysOverdue != null && t.daysOverdue > 0 ? x.late(t.daysOverdue) : t.dueDate ? x.due(t.dueDate) : "",
      t.owner ?? "",
    ]
      .filter(Boolean)
      .join(" · "),
  });
  const sections: Array<{ heading: string; items: ReturnType<typeof taskItem>[] }> = [];
  if (d.overdue.length) sections.push({ heading: x.overdue, items: d.overdue.map(taskItem) });
  if (d.dueSoon.length) sections.push({ heading: x.dueSoon, items: d.dueSoon.map(taskItem) });
  if (d.toReview.length) sections.push({ heading: x.toReview, items: d.toReview.map(taskItem) });
  if (d.expiring.length) {
    sections.push({
      heading: x.expiring,
      items: d.expiring.map((e) => ({ text: `${e.ref} ${e.title}`, href: `${appUrl}/evidence/${e.id}`, meta: x.validUntil(e.validUntil) })),
    });
  }
  if (exec?.topOverdue.length) sections.push({ heading: x.topOverdue, items: exec.topOverdue.map(taskItem) });

  const paragraphs = [
    x.intro(d.doneLastWeek),
    d.evidenceToReview ? x.evidence(d.evidenceToReview) : "",
    d.escalations ? x.escalations(d.escalations) : "",
    isEmptyDigest(d) ? x.nothing : "",
    ...(exec
      ? [
          `${x.exec}:`,
          ...exec.frameworks.map((f) =>
            x.level(f.code, f.level?.toFixed(1) ?? "-", f.target?.toFixed(1) ?? "-", f.change != null ? x.change(f.change) : ""),
          ),
          x.tasks(exec.tasks),
          x.evidenceStats(exec.evidence),
          x.escalationStats(exec.escalations, exec.overloaded),
        ]
      : []),
  ];
  // The layout takes one list: sections become headed groups of items.
  const items = sections.flatMap((s) => [{ text: `${s.heading}:` }, ...s.items]);
  const { html, text } = renderLayout({
    locale,
    heading: x.heading,
    paragraphs,
    items,
    action: { label: x.open, href: `${appUrl}/tasks?view=mine` },
    appUrl,
  });
  return { subject: x.subject(d.weekStart), html, text };
}

// ---------------------------------------------------------------------------------------------
// Sending

export interface DigestRun {
  sent: number;
  skipped: number;
  failed: number;
}

/** Whether the weekly digest is due: the first working day, at or after the notification hour. */
export function digestDue(settings: TenantSettings, now: Date): boolean {
  const local = localParts(now, settings.timeZone);
  const firstDay = [...settings.workweek].sort((a, b) => a - b)[0] ?? 0;
  return local.weekday === firstDay && local.hour >= settings.tasks.notifyHour;
}

/**
 * Sends this week's digests for one tenant (worker, hourly). Each person gets it at most once a
 * week; people with nothing to report and no executive summary get nothing.
 */
export async function sendWeeklyDigests(tenantId: string, now: Date = new Date(), options: { force?: boolean } = {}): Promise<DigestRun> {
  const run: DigestRun = { sent: 0, skipped: 0, failed: 0 };
  const plan = await withTenant({ tenantId, actorType: "system" }, async (tx) => {
    const tenant = await tx.tenant.findUnique({ where: { id: tenantId }, select: { settings: true } });
    const settings = parseTenantSettings(tenant?.settings);
    if (!options.force && !digestDue(settings, now)) return null;
    const members = await tx.tenantMembership.findMany({
      where: { status: "active" },
      select: {
        id: true,
        roleAssignments: { select: { role: { select: { key: true, isSystem: true, permissions: true } } } },
      },
    });
    const optedOut = new Set(
      (await tx.notificationSetting.findMany({ where: { weeklyDigest: false }, select: { membershipId: true } })).map((r) => r.membershipId),
    );
    const wanted = members.filter((m) => !optedOut.has(m.id));
    const execIds = new Set(
      wanted.filter((m) => m.roleAssignments.some((a) => rolePermissions(a.role).includes("report:export"))).map((m) => m.id),
    );
    const exec = execIds.size ? await executiveSummaryData(tx, settings, now) : null;
    const digests = [];
    for (const m of wanted) {
      const digest = await personalDigest(tx, m.id, settings, now);
      const summary = execIds.has(m.id) ? exec : null;
      if (isEmptyDigest(digest) && !summary) continue;
      digests.push({ membershipId: m.id, digest, summary });
    }
    return { digests };
  });
  if (!plan) return run;
  const appUrl = config().APP_URL;
  for (const { membershipId, digest, summary } of plan.digests) {
    const result = await deliverDirectEmail(tenantId, {
      membershipId,
      kind: "digest.weekly",
      idempotencyKey: `digest:${membershipId}:${digest.weekStart}`,
      render: (r) => renderDigestEmail(digest, summary, r.locale, appUrl),
    });
    if (result === "sent") run.sent += 1;
    else if (result === "failed") run.failed += 1;
    else run.skipped += 1;
  }
  return run;
}

/** Sends the signed-in person their digest now (a preview; doesn't count as the week's digest). */
export async function sendMyDigest(ctx: RequestContext, now: Date = new Date()): Promise<"sent" | "already_sent" | "skipped" | "failed"> {
  if (!ctx.membershipId) throw new ValidationError("Only tenant members have a digest");
  const membershipId = ctx.membershipId;
  const { digest, summary } = await withContext(ctx, async (tx) => ({
    digest: await personalDigest(tx, membershipId, ctx.settings, now),
    summary: ctx.subject.assignments.some((a) => a.permissions.includes("report:export"))
      ? await executiveSummaryData(tx, ctx.settings, now)
      : null,
  }));
  const appUrl = config().APP_URL;
  return deliverDirectEmail(ctx.tenantId, {
    membershipId,
    kind: "digest.preview",
    // One preview per minute at most.
    idempotencyKey: `digest-preview:${membershipId}:${now.toISOString().slice(0, 16)}`,
    render: (r) => renderDigestEmail(digest, summary, r.locale, appUrl),
  });
}
