import { withTenant } from "@murshid/db";
import { addBusinessMinutes, addDays, localDate, priorityFor, weekdayOf, zonedInstant, type CalendarSpec, type ChangeOutcome } from "@murshid/shared";
import type { RequestContext } from "../context";
import { AppError } from "../errors";
import {
  addRelationship,
  applyReconciliation,
  computeKpis,
  createChange,
  createIncident,
  createPatch,
  createProblem,
  decideChange,
  decidePatchException,
  decideServiceRequest,
  declareMajorIncident,
  generateMonthlyPackages,
  linkIncidentToProblem,
  moveChange,
  moveIncident,
  moveProblem,
  moveRelease,
  moveRequest,
  postMajorUpdate,
  publishKnownError,
  publishMinutes,
  recordDeployment,
  requestPatchException,
  reviewChangeSecurity,
  runReconciliation,
  saveArticle,
  saveCatalogItem,
  saveChangeReview,
  saveCi,
  saveFreezeWindow,
  savePostIncidentReport,
  saveRelease,
  saveTemplate,
  scheduleMeeting,
  setChangeRelease,
  submitRequest,
  sweepSla,
  updateIncident,
  updateProblem,
} from "../itsm";
import { logger } from "../logger";
import { actAs } from "./phase2";
import {
  ALL_CIS,
  CATALOG,
  CI_LINKS,
  EMERGENCY_CHANGES,
  INCIDENT_TEMPLATES,
  KB_ARTICLES,
  NORMAL_CHANGES,
  PATCH_SEEDS,
  PLANS,
  PROBLEM_SEEDS,
  RELEASES,
  STANDARD_TEMPLATES,
  type ChangeSeed,
  type IncidentTemplate,
} from "./phase4-data";

/**
 * Phase 4 demo data for Demo Bank: a year of IT service management run through the real
 * services, as the people who would do the work, with each step back-dated to when it happened.
 * The service desk logs and resolves incidents against the CMDB; recurring ones become problems
 * and known errors; changes go through assessment, security review and the fortnightly CAB;
 * patches are deployed against their targets; staff use the catalog. The compliance bridge tags
 * every record to its ITGF controls as it goes, and the monthly KPIs and evidence packages are
 * computed from the result. The last few days are left open so the queues have work in them.
 */

export interface Phase4Summary {
  cis: number;
  incidents: number;
  majors: number;
  problems: number;
  changes: number;
  meetings: number;
  requests: number;
  patches: number;
  articles: number;
  kpiMonths: number;
  packages: number;
  demo: { openIncident: string | null; cabMeeting: string | null; pendingRequest: string | null };
}

const SEED_REASON = "seed: fictional demo data";
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const RESPONSE: Record<number, number> = { 1: 15, 2: 30, 3: 120, 4: 480 };
const RESOLUTION: Record<number, number> = { 1: 240, 2: 480, 3: 1440, 4: 2400 };

/** Groups whose members work incidents and requests, by handle. */
const RESOLVERS: Record<string, string[]> = {
  "AG-SD-L1": ["mona.alhajri", "ahmed.alfaifi", "sara.alotaibi", "hamad.alkhaldi", "joud.alshahrani"],
  "AG-NETWORK": ["yousef.alanazi", "bandar.alharthi"],
  "AG-SERVERS": ["nasser.albaqami", "mohammed.alyami", "abeer.alsadoun"],
  "AG-DBA": ["majid.alsahli", "lujain.alomran"],
  "AG-CORE-BANKING": ["faisal.alenezi", "dana.alhamad", "rakan.aljuhani"],
  "AG-SECOPS": ["ibrahim.alsulami", "wael.albalawi", "shahad.almalki"],
};
const DESK = RESOLVERS["AG-SD-L1"]!;
const CAB_VOTERS = ["saad.alghamdi", "sultan.alqurashi", "ibrahim.alsulami"];
const SECURITY_REVIEWERS = RESOLVERS["AG-SECOPS"]!;
/** Staff who call the service desk and use the catalog. */
const STAFF = [
  "lama.alsubaie",
  "turki.almutairi",
  "ghada.alsaeed",
  "mansour.alshehri",
  "rawan.almutlaq",
  "tariq.alzahrani",
  "areej.alqahtani",
  "salem.alhajji",
  "nada.alkhamis",
  "dana.alhamad",
  "bandar.alharthi",
  "abeer.alsadoun",
  "lujain.alomran",
  "majed.alomari",
  "reem.alzahrani",
];

/** A small deterministic generator, so every reset gives the same demo. */
function generator(seed: number) {
  let s = seed;
  const next = () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
  return {
    next,
    int: (min: number, max: number) => min + Math.floor(next() * (max - min + 1)),
    pick: <T>(xs: readonly T[]): T => xs[Math.floor(next() * xs.length)]!,
    weighted: <T extends { weight: number }>(xs: readonly T[]): T => {
      const total = xs.reduce((n, x) => n + x.weight, 0);
      let r = next() * total;
      for (const x of xs) if ((r -= x.weight) < 0) return x;
      return xs[xs.length - 1]!;
    },
  };
}

export async function seedDemoBankPhase4(input: {
  tenantId: string;
  userIds: Map<string, string>;
  log: (message: string) => void;
}): Promise<Phase4Summary> {
  const { tenantId, userIds, log } = input;
  const rand = generator(20_261_220);
  const contexts = new Map<string, RequestContext>();
  const as = async (handle: string) => {
    let ctx = contexts.get(handle);
    if (!ctx) {
      ctx = await actAs(tenantId, userIds.get(handle), handle);
      contexts.set(handle, ctx);
    }
    return ctx;
  };
  const member = async (handle: string) => (await as(handle)).membershipId!;
  const failures: string[] = [];
  const attempt = async <T>(label: string, fn: () => Promise<T>): Promise<T | null> => {
    try {
      return await fn();
    } catch (error) {
      if (!(error instanceof AppError)) throw error;
      failures.push(`${label}: ${error.message}`);
      return null;
    }
  };

  const admin = await as("fahad.alqahtani");
  const changeManager = await as("omar.alshehri");
  const problemManager = await as("hind.alrashid");
  const tz = admin.settings.timeZone;
  const cal: CalendarSpec = { timeZone: tz, workweek: [0, 1, 2, 3, 4], dayStart: 480, dayEnd: 960, holidays: [] };
  const now = new Date();
  const today = localDate(now, tz);
  const historyStart = new Date();
  const local = (date: string, minutes: number) => zonedInstant(date, minutes, tz);
  const workday = (date: string) => {
    let d = date;
    while (!cal.workweek.includes(weekdayOf(d))) d = addDays(d, -1);
    return d;
  };
  /** The calendar month `m` months before this one, as YYYY-MM. */
  const monthsAgo = (m: number) => {
    const [y, mo] = today.split("-").map(Number) as [number, number];
    return new Date(Date.UTC(y, mo - 1 - m, 15)).toISOString().slice(0, 7);
  };
  const past = (t: Date) => t.getTime() < now.getTime() - 5 * MINUTE;
  const later = (t: Date, minutes: number, priority = 4) =>
    priority === 1 ? new Date(t.getTime() + minutes * MINUTE) : addBusinessMinutes(t, minutes, cal);

  const deskLead = await as("mona.alhajri");
  /** Links an incident to a problem; the link's activity is re-dated to the incident's day at the end. */
  const linkIncident = (incidentId: string, problemId: string) => linkIncidentToProblem(deskLead, incidentId, problemId);
  const groups = await withTenant({ tenantId, actorType: "system" }, (tx) => tx.group.findMany({ select: { id: true, code: true } }));
  const groupId = (code: string) => {
    const g = groups.find((x) => x.code === code);
    if (!g) throw new Error(`Seed group ${code} is missing`);
    return g.id;
  };

  // ---------------------------------------------------------------------------------------------
  // CMDB

  log("  configuration items and dependencies…");
  const ci = new Map<string, string>();
  for (const c of ALL_CIS) {
    const row = await saveCi(changeManager, null, {
      name: c.name,
      ciClass: c.ciClass,
      environment: c.environment ?? "production",
      criticality: c.criticality ?? "medium",
      ownerId: c.owner ? await member(c.owner) : null,
      supportGroupId: c.group ? groupId(c.group) : null,
      securityRelevant: c.securityRelevant ?? false,
      attributes: c.attributes ?? {},
      description: c.description ?? null,
    });
    ci.set(c.name, row.id);
  }
  for (const [from, to, type] of CI_LINKS) await attempt(`link ${from} → ${to}`, () => addRelationship(changeManager, { fromId: ci.get(from)!, toId: ci.get(to)!, type }));
  const ciId = (name: string) => {
    const id = ci.get(name);
    if (!id) throw new Error(`Seed CI ${name} is missing`);
    return id;
  };
  const withPrefix = (prefixes: string[]) => ALL_CIS.filter((c) => prefixes.some((p) => c.name.startsWith(p))).map((c) => c.name);

  // The monthly discovery export: most infrastructure matches; two items drifted. A few hosts are
  // not discovered at all (they show as stale in CMDB health).
  const undiscovered = new Set(["srv-print-01", "srv-dev-01", "wan-rtr-02", "nas-01", "srv-test-ib-01"]);
  const discoverable = ALL_CIS.filter((c) => ["server", "database", "network_device", "storage", "security_device"].includes(c.ciClass) && !undiscovered.has(c.name));
  const row = (c: (typeof ALL_CIS)[number], override: Partial<Record<"ip" | "os", string>> = {}) =>
    [c.name, c.ciClass, c.environment ?? "production", override.ip ?? c.attributes?.ip ?? "", override.os ?? c.attributes?.os ?? ""].join(",");
  const header = "name,ci_class,environment,ip,os";
  const firstRun = await attempt("reconciliation", () =>
    runReconciliation(changeManager, {
      source: "discovery",
      fileName: "discovery-export.csv",
      csv: [header, ...discoverable.map((c) => row(c, c.name === "srv-esb-02" ? { ip: "10.10.4.42" } : c.name === "srv-hr-01" ? { os: "Windows Server 2022" } : {}))].join("\n"),
    }),
  );
  if (firstRun) await attempt("apply reconciliation", () => applyReconciliation(changeManager, firstRun.id, new Date(now.getTime() - 9 * DAY)));
  // This week's export is waiting for review: one host drifted and an unknown host appeared.
  await attempt("reconciliation", () =>
    runReconciliation(changeManager, {
      source: "discovery",
      fileName: "discovery-export-this-week.csv",
      csv: [header, ...discoverable.map((c) => row(c, c.name === "srv-trs-01" ? { os: "Windows Server 2019" } : {})), "srv-legacy-07,server,production,10.10.9.77,Windows Server 2012"].join("\n"),
    }),
  );

  // ---------------------------------------------------------------------------------------------
  // Knowledge, templates, releases, catalog

  log("  knowledge articles, change templates, releases, catalog…");
  let articles = 0;
  for (const [i, a] of KB_ARTICLES.entries()) {
    await saveArticle(
      await as(DESK[i % DESK.length]!),
      null,
      { title: a.title, body: a.body, language: a.language, category: a.category, status: a.status, reviewDate: addDays(today, a.reviewInDays) },
      new Date(now.getTime() - (300 - i * 25) * DAY),
    );
    articles++;
  }
  const templates = new Map<string, string>();
  for (const t of STANDARD_TEMPLATES) templates.set(t.code, await saveTemplate(changeManager, null, { ...t, riskLevel: "low" }));

  const faisal = await member("faisal.alenezi");
  const releases = new Map<string, string>();
  const releaseDates: Record<string, number> = { "ib-1": -240, "ib-2": -60, "mb-6": 20, cbs: 120 };
  for (const r of RELEASES)
    releases.set(r.key, (await saveRelease(changeManager, null, { name: r.name, version: r.version, plannedDate: addDays(today, releaseDates[r.key]!), ownerId: faisal })).id);

  const catalog = new Map<string, string>();
  for (const [i, item] of CATALOG.entries())
    catalog.set(
      item.code,
      (
        await saveCatalogItem(admin, null, {
          code: item.code,
          name: item.name,
          description: item.description,
          category: item.category,
          form: item.form,
          approvalSteps: item.approvalSteps,
          fulfilmentGroupId: groupId(item.group),
          expectedDays: item.expectedDays,
          position: i * 10,
        })
      ).id,
    );

  // ---------------------------------------------------------------------------------------------
  // Incidents, a year of them, with the problems behind the recurring ones

  log("  a year of incidents, majors and problems (this takes a minute)…");
  const incidentsByKey = new Map<string, string[]>();
  const problems = new Map<string, { id: string; created: Date; resolveBy: Date | null }>();
  let incidentCount = 0;
  let lastOpenIncident: string | null = null;

  const wall = (t: Date, minutes: number) => new Date(t.getTime() + minutes * MINUTE);
  const resolveTimes = (priority: number, t0: Date, breach: boolean) => {
    // The desk picks most incidents up within minutes, around the clock for monitoring alerts.
    const respond = priority <= 2 ? rand.int(3, 20) : rand.next() < 0.95 ? rand.int(5, 45) : rand.int(60, 150);
    const responded = wall(t0, breach && priority <= 2 && rand.next() < 0.4 ? RESPONSE[priority]! + rand.int(5, 20) : respond);
    // Most are fixed the same day; some wait on a part or a vendor; a few miss their deadline.
    const resolved = breach
      ? later(t0, Math.round(RESOLUTION[priority]! * (priority <= 2 ? 1.1 + rand.next() * 0.5 : 1.05 + rand.next() * 0.25)), priority)
      : priority <= 2
        ? wall(t0, rand.int(45, priority === 1 ? 200 : 360))
        : rand.next() < 0.95
          ? wall(t0, rand.int(25, 300))
          : later(t0, Math.round(RESOLUTION[priority]! * (0.15 + rand.next() * 0.2)), priority);
    return { responded: responded > resolved ? new Date(resolved.getTime() - 5 * MINUTE) : responded, resolved };
  };

  const runIncident = async (
    tpl: IncidentTemplate,
    t0: Date,
    opts: { open?: boolean; breach?: boolean; title?: string; impact?: 1 | 2 | 3; urgency?: 1 | 2 | 3; causedBy?: string } = {},
  ): Promise<string | null> => {
    const desk = await as(rand.pick(DESK));
    const assigneeHandle = rand.pick(RESOLVERS[tpl.group] ?? DESK);
    const caller = tpl.channel === "monitoring" ? null : await member(rand.pick(STAFF));
    const impact = opts.impact ?? tpl.impact;
    const urgency = opts.urgency ?? tpl.urgency;
    const priority = priorityFor(impact, urgency, admin.settings.itsm.priorityMatrix);
    const assigneeId = await member(assigneeHandle);
    const created = await attempt(`incident ${tpl.key}`, () =>
      createIncident(
        desk,
        {
          title: opts.title ?? tpl.title,
          description: tpl.description,
          category: tpl.category,
          impact,
          urgency,
          channel: tpl.channel,
          callerId: caller,
          serviceId: tpl.service ? ciId(tpl.service) : null,
          ciIds: tpl.cis.map(ciId),
          groupId: groupId(tpl.group),
          assigneeId,
        },
        t0,
      ),
    );
    if (!created) return null;
    incidentCount++;
    const id = created.id;
    const resolver = await as(assigneeHandle);
    if (opts.causedBy) await attempt("caused by", () => updateIncident(desk, id, { causedByChangeId: opts.causedBy }, t0));
    const times = resolveTimes(priority, t0, opts.breach ?? false);
    const waiting = opts.open ? rand.next() : 1;
    if (!past(times.responded) || waiting < 0.2) {
      lastOpenIncident = id;
      return id;
    }
    await attempt("respond", () => moveIncident(resolver, id, { to: "in_progress" }, times.responded));
    if (waiting < 0.35) {
      const hold = wall(times.responded, rand.int(15, 60));
      if (past(hold)) await attempt("hold", () => moveIncident(resolver, id, { to: "on_hold", reason: "بانتظار قطعة بديلة من المورّد" }, hold));
      return id;
    }
    if (rand.next() < 0.08 && priority >= 3) {
      const hold = new Date(times.responded.getTime() + 20 * MINUTE);
      const back = later(hold, rand.int(60, 300), priority);
      if (past(back) && back < times.resolved) {
        await attempt("hold", () => moveIncident(resolver, id, { to: "on_hold", reason: "بانتظار رد المستخدم أو مزوّد الخدمة" }, hold));
        await attempt("resume", () => moveIncident(resolver, id, { to: "in_progress" }, back));
      }
    }
    if (opts.open || !past(times.resolved)) {
      lastOpenIncident = id;
      return id;
    }
    await attempt("resolve", () => moveIncident(resolver, id, { to: "resolved", resolutionCode: tpl.resolution.code, resolutionNotes: tpl.resolution.notes }, times.resolved));
    const close = new Date(times.resolved.getTime() + 3 * DAY);
    if (past(close)) await attempt("close", () => moveIncident(desk, id, { to: "closed" }, close));
    return id;
  };

  // Months with a rough patch: more breaches (the end-of-year peak, and a staffing gap in the spring).
  const roughMonths = new Set([addDays(today, -270).slice(0, 7), addDays(today, -30).slice(0, 7)]);
  // The last three working days before today (and today itself) are busier, and most of their
  // incidents are still being worked, so the queues have something in them whenever the seed runs.
  const recentWorkdays = new Set<string>([today]);
  for (let d = 1; recentWorkdays.size < 4 && d < 14; d++) {
    const date = addDays(today, -d);
    if (cal.workweek.includes(weekdayOf(date))) recentWorkdays.add(date);
  }
  for (let d = 364; d >= 0; d--) {
    const date = addDays(today, -d);
    const weekend = !cal.workweek.includes(weekdayOf(date));
    const recent = recentWorkdays.has(date);
    const count = weekend ? (rand.next() < 0.35 ? 1 : 0) : recent ? rand.int(3, 5) : rand.int(0, 2);
    for (let n = 0; n < count; n++) {
      const pool = INCIDENT_TEMPLATES.filter((tpl) => {
        if (weekend && tpl.channel !== "monitoring") return false;
        const problem = tpl.problem ? problems.get(tpl.problem) : undefined;
        return !problem?.resolveBy || problem.resolveBy.getTime() > local(date, 0).getTime();
      });
      if (!pool.length) continue;
      const tpl = rand.weighted(pool);
      const t0 = local(date, weekend ? rand.int(600, 1200) : rand.int(480, 870));
      if (!past(new Date(t0.getTime() + 30 * MINUTE))) continue;
      const breach = rand.next() < (roughMonths.has(date.slice(0, 7)) ? 0.1 : 0.03);
      // The last few days' incidents are still being worked.
      const open = recent ? rand.next() < 0.7 : d <= 10 && rand.next() < 0.12;
      const id = await runIncident(tpl, t0, { breach, open });
      if (!id || !tpl.problem) continue;
      const seen = incidentsByKey.get(tpl.problem) ?? [];
      seen.push(id);
      incidentsByKey.set(tpl.problem, seen);
      const problem = problems.get(tpl.problem);
      if (problem) {
        await attempt("link to problem", () => linkIncident(id, problem.id));
      } else if (seen.length === 3) {
        const p = PROBLEM_SEEDS[tpl.problem]!;
        const created = new Date(t0.getTime() + 2 * HOUR);
        const made = await attempt(`problem ${tpl.problem}`, async () =>
          createProblem(problemManager, { title: p.title, description: p.description, priority: 2, groupId: groupId(p.group), incidentIds: seen }, created),
        );
        if (made) {
          const resolveBy = p.target === "resolved" || p.target === "closed" ? new Date(created.getTime() + 45 * DAY) : null;
          problems.set(tpl.problem, { id: made.id, created, resolveBy });
        }
      }
    }
  }


  // Problem lifecycle: investigation, known error and its article, then resolution where the fix landed.
  log("  problems, known errors and their articles…");
  const hind = await member("hind.alrashid");
  for (const [key, p] of problems) {
    const seed = PROBLEM_SEEDS[key]!;
    const step = (days: number) => new Date(p.created.getTime() + days * DAY);
    if (!past(step(1))) continue;
    await attempt("investigate", () => moveProblem(problemManager, p.id, { to: "investigating" }, step(1)));
    if (seed.target === "investigating") {
      await attempt("rca", () =>
        updateProblem(problemManager, p.id, { rca: { method: "five_whys", whys: ["تنقطع الجلسة بعد تجديد المفاتيح الليلي", "لا يعيد المحوّل الاتصال تلقائيًا", "إعداد إعادة المحاولة معطّل منذ الترقية الأخيرة"] } }, step(3)),
      );
      continue;
    }
    if (seed.workaround && past(step(6))) {
      await attempt("known error", () => moveProblem(problemManager, p.id, { to: "known_error", workaround: seed.workaround }, step(6)));
      const ke = await withTenant({ tenantId, actorType: "system" }, (tx) => tx.knownError.findFirst({ where: { problemId: p.id }, select: { id: true } }));
      if (ke && past(step(7))) {
        const published = await attempt("publish known error", () => publishKnownError(problemManager, ke.id, step(7)));
        if (published) articles++;
      }
    }
    if ((seed.target === "resolved" || seed.target === "closed") && seed.rootCause && past(step(45))) {
      await attempt("resolve problem", () => moveProblem(problemManager, p.id, { to: "resolved", rootCause: seed.rootCause }, step(45)));
      if (seed.target === "closed" && past(step(52))) await attempt("close problem", () => moveProblem(problemManager, p.id, { to: "closed" }, step(52)));
    }
  }
  // A trend the problem manager spotted but has not started on yet.
  const lockouts = (await withTenant({ tenantId, actorType: "system" }, (tx) =>
    tx.incident.findMany({ where: { title: INCIDENT_TEMPLATES[0]!.title, openedAt: { gte: new Date(now.getTime() - 30 * DAY) } }, select: { id: true }, take: 6 }),
  )).map((r) => r.id);
  await attempt("trend problem", () =>
    createProblem(
      problemManager,
      {
        title: "ارتفاع حالات قفل الحسابات بعد تغيير سياسة كلمات المرور",
        description: "زادت بلاغات القفل في الشهر الأخير؛ يُشتبه بأن البريد على الجوال يعيد المحاولة بكلمة المرور القديمة.",
        priority: 3,
        groupId: groupId("AG-SD-L1"),
        assigneeId: hind,
        incidentIds: lockouts,
      },
      new Date(now.getTime() - 2 * DAY),
    ),
  );

  // Major incidents: three with their post-incident reports, and yesterday's, whose report is still due.
  log("  major incidents…");
  const majors = [
    {
      days: 290,
      title: "توقف المدفوعات بالبطاقات في جميع نقاط البيع",
      tpl: "card-decline",
      openProblem: true,
      pir: {
        summary: "توقف تفويض عمليات البطاقات ٥٢ دقيقة بعد تحديث البرنامج الثابت لوحدة أمن العتاد.",
        impact: "رُفضت عمليات البطاقات في نقاط البيع والصرّافات طوال مدة الانقطاع.",
        rootCause: "لم تُزامَن مفاتيح التشفير بين وحدتي أمن العتاد بعد التحديث، فرفض المحوّل الاتصال بالوحدة الثانية.",
        lessons: "اختبار التبديل بين الوحدتين جزء إلزامي من أي تحديث للبرنامج الثابت.",
      },
    },
    {
      days: 150,
      title: "تعذّر الدخول إلى الخدمات المصرفية عبر الإنترنت وتطبيق الجوال",
      tpl: "ib-slow",
      openProblem: false,
      pir: {
        summary: "رفضت طبقة الواجهات البرمجية الاتصالات ٧٥ دقيقة بسبب شهادة داخلية منتهية.",
        impact: "لم يتمكن العملاء من الدخول إلى القناتين الرقميتين.",
        rootCause: "انتهت شهادة الاتصال بين طبقة الواجهات ومنصة الهوية دون تنبيه مسبق.",
        lessons: "مراقبة انتهاء الشهادات قبل ٤٥ يومًا (انظر المشكلة المرتبطة).",
      },
    },
    {
      days: 45,
      title: "بطء حاد في النظام المصرفي الأساسي في الفروع",
      tpl: "teller",
      openProblem: true,
      pir: {
        summary: "تباطأت المعاملات في الفروع ساعتين بعد تحويل وحدة التحكم في التخزين.",
        impact: "تأخرت خدمة العملاء في الفروع وتضاعف زمن المعاملة.",
        rootCause: "قيد التحقيق: تحويل وحدة التحكم في التخزين الرئيسي تزامن مع ذروة نهاية الشهر.",
        lessons: "",
      },
    },
  ];
  let majorCount = 0;
  const sd = deskLead;
  const runMajor = async (days: number, title: string, tpl: IncidentTemplate, withPir: (typeof majors)[number] | null) => {
    const t0 = local(workday(addDays(today, -days)), 600);
    const desk = await as("ahmed.alfaifi");
    const lead = RESOLVERS[tpl.group]![0]!;
    const created = await attempt("major", () =>
      createIncident(
        desk,
        {
          title,
          description: tpl.description,
          category: tpl.category,
          impact: 1,
          urgency: 1,
          channel: "monitoring",
          serviceId: tpl.service ? ciId(tpl.service) : null,
          ciIds: tpl.cis.map(ciId),
          groupId: groupId(tpl.group),
          assigneeId: null,
        },
        t0,
      ),
    );
    if (!created) return;
    majorCount++;
    incidentCount++;
    const id = created.id;
    const resolver = await as(lead);
    await attempt("declare", () => declareMajorIncident(sd, id, { reason: "أثر واسع على العملاء في قناة حرجة", managerId: sd.membershipId }, new Date(t0.getTime() + 5 * MINUTE)));
    await attempt("respond", () => moveIncident(resolver, id, { to: "in_progress" }, new Date(t0.getTime() + 9 * MINUTE)));
    await attempt("update", () => postMajorUpdate(sd, id, "فريق الاستجابة يعمل على العزل، والتحديث التالي خلال ٣٠ دقيقة."));
    const resolved = new Date(t0.getTime() + rand.int(50, 130) * MINUTE);
    await attempt("resolve", () => moveIncident(resolver, id, { to: "resolved", resolutionCode: "fixed", resolutionNotes: "استُعيدت الخدمة وتأكدت المراقبة من استقرارها." }, resolved));
    if (!withPir) return id;
    const report = new Date(resolved.getTime() + 2 * DAY);
    const pir = await attempt("pir", () =>
      savePostIncidentReport(
        sd,
        id,
        {
          ...withPir.pir,
          timeline: [
            { at: "10:00", text: "تنبيه المراقبة وفتح الحادثة" },
            { at: "10:05", text: "إعلان حادثة كبرى وإبلاغ الإدارة" },
            { at: localDate(resolved, tz) === localDate(t0, tz) ? resolved.toISOString().slice(11, 16) + " UTC" : "اليوم التالي", text: "استعادة الخدمة" },
          ],
          actions: [{ text: "مراجعة إجراء التغيير المرتبط وإضافة اختبار التبديل", ownerId: resolver.membershipId, due: addDays(localDate(report, tz), 30) }],
        },
        { openProblem: withPir.openProblem },
        report,
      ),
    );
    if (withPir.days === 150 && problems.get("cert")) await attempt("link to problem", () => linkIncident(id, problems.get("cert")!.id));
    if (pir?.problemId && withPir.days === 290) {
      await attempt("major problem", () => moveProblem(problemManager, pir.problemId!, { to: "investigating" }, new Date(report.getTime() + DAY)));
      await attempt("major problem", () => moveProblem(problemManager, pir.problemId!, { to: "resolved", rootCause: withPir.pir.rootCause }, new Date(report.getTime() + 20 * DAY)));
      await attempt("major problem", () => moveProblem(problemManager, pir.problemId!, { to: "closed" }, new Date(report.getTime() + 25 * DAY)));
    } else if (pir?.problemId) {
      await attempt("major problem", () => moveProblem(problemManager, pir.problemId!, { to: "investigating" }, new Date(report.getTime() + DAY)));
    }
    const close = new Date(report.getTime() + DAY);
    if (past(close)) await attempt("close major", () => moveIncident(desk, id, { to: "closed" }, close));
    return id;
  };
  for (const m of majors) await runMajor(m.days, m.title, INCIDENT_TEMPLATES.find((t) => t.key === m.tpl)!, m);
  await runMajor(1, "انقطاع المدفوعات الفورية الصادرة", {
    ...INCIDENT_TEMPLATES.find((t) => t.key === "card-decline")!,
    description: "ترفض بوابة المدفوعات الفورية التحويلات الصادرة برمز مهلة.",
    service: "المدفوعات الفورية",
    cis: ["Instant Payments Gateway", "srv-ips-01", "srv-ips-02"],
  }, null);

  // ---------------------------------------------------------------------------------------------
  // Changes and the CAB

  log("  changes and CAB meetings…");
  const cabGroup = groupId("CAB");
  let changeCount = 0;
  let meetingCount = 0;
  const seenTitles = new Map<string, number>();
  const titled = (t: string) => {
    const n = (seenTitles.get(t) ?? 0) + 1;
    seenTitles.set(t, n);
    return n === 1 ? t : `${t} — المرحلة ${["", "", "الثانية", "الثالثة", "الرابعة", "الخامسة"][n] ?? n}`;
  };
  const changeIdsByTitle = new Map<string, string[]>();
  const LOW = { scope: "several_cis", outage: "within_window", complexity: "moderate", testing: "tested_like_production", rollback: "tested", experience: "done_before", security: "none" };
  const riskFor = (c: ChangeSeed, i: number) => ({
    ...LOW,
    ...(c.service ? { scope: "critical_service" } : {}),
    ...(c.category === "security" ? { security: "security_controls" } : c.category === "network" ? { security: "configuration" } : {}),
    ...(i % 5 === 0 ? { experience: "first_time" } : {}),
  });
  const requesterFor = (c: ChangeSeed) => (RESOLVERS[c.group] ?? []).filter((h) => !CAB_VOTERS.includes(h));
  const implement = async (id: string, implementer: RequestContext, start: Date, end: Date, outcome: ChangeOutcome, type: "standard" | "normal" | "emergency") => {
    if (!past(start)) return;
    await attempt("implement", () => moveChange(implementer, id, { to: "implementing" }, start));
    if (!past(end)) return;
    if (outcome === "failed" || outcome === "rolled_back")
      await attempt("fail", () => moveChange(implementer, id, { to: outcome, reason: "فشل التحقق بعد التطبيق وأُعيد النظام إلى وضعه السابق" }, end));
    await attempt("review", () => moveChange(implementer, id, { to: "review", outcome }, new Date(end.getTime() + 10 * MINUTE)));
    const pirAt = new Date(end.getTime() + (type === "emergency" ? 1 : rand.int(1, 3)) * DAY);
    if (!past(pirAt)) return;
    const caused = outcome === "successful" ? 0 : 1;
    await attempt("change pir", () =>
      saveChangeReview(
        changeManager,
        id,
        { objectivesMet: caused === 0, incidentsCaused: caused, notes: caused ? "فشل التغيير وتسبب في حادثة؛ أُضيف اختبار في بيئة مطابقة قبل إعادة المحاولة." : "نُفّذ ضمن النافذة دون أثر على الخدمة." },
        pirAt,
      ),
    );
    await attempt("close change", () => moveChange(changeManager, id, { to: "closed" }, pirAt));
  };

  // Standard changes: a couple a month, pre-approved from the templates.
  const standardTargets: Record<string, string[]> = {
    "STD-RESTART": ["srv-ib-02", "srv-esb-01", "srv-api-01", "srv-mail-01", "srv-etl-02"],
    "STD-DISK": ["srv-etl-01", "db-dwh-01", "srv-hr-01", "srv-file-01"],
    "STD-CERT": ["Channels API", "Integration Bus", "lb-01", "srv-api-02"],
  };
  for (let d = 360; d >= -10; d -= rand.int(10, 18)) {
    const code = rand.pick(STANDARD_TEMPLATES).code;
    const target = rand.pick(standardTargets[code]!);
    const tpl = STANDARD_TEMPLATES.find((t) => t.code === code)!;
    const requesterHandle = rand.pick(code === "STD-DISK" ? RESOLVERS["AG-DBA"]! : RESOLVERS["AG-SERVERS"]!);
    const requester = await as(requesterHandle);
    const createdAt = local(workday(addDays(today, -d - 3)), 600);
    if (!past(createdAt)) continue;
    const start = local(addDays(today, -d), 22 * 60);
    const end = new Date(start.getTime() + HOUR);
    const made = await attempt("standard change", () =>
      createChange(requester, { title: `${tpl.name.ar}: ${target}`, type: "standard", category: tpl.category as ChangeSeed["category"], templateId: templates.get(code)!, ciIds: [ciId(target)], plannedStart: start, plannedEnd: end, implementerId: requester.membershipId }, createdAt),
    );
    if (!made) continue;
    changeCount++;
    await attempt("schedule standard", () => moveChange(requester, made.id, { to: "scheduled" }, new Date(createdAt.getTime() + 30 * MINUTE)));
    await implement(made.id, requester, start, end, "successful", "standard");
  }

  // Normal changes: assessed, security-reviewed where needed, decided at the fortnightly CAB.
  let normalIndex = 0;
  let nextMeetingId: string | null = null;
  const failures2 = new Set([7, 19, 31]);
  const firstTuesday = (() => {
    let d = addDays(today, -364);
    while (weekdayOf(d) !== 2) d = addDays(d, 1);
    return d;
  })();
  for (let m = firstTuesday; m <= addDays(today, 14); m = addDays(m, 14)) {
    const meetingAt = local(m, 600);
    const upcoming = !past(meetingAt);
    // Only the next meeting has an agenda yet: two changes for the board and one still waiting
    // for assessment, all raised in the last few days.
    if (upcoming && nextMeetingId) break;
    const count = upcoming ? 3 : rand.next() < 0.5 ? 2 : 1;
    const step = (days: number, minutes = 600) => (upcoming ? new Date(now.getTime() - (days - 4) * DAY) : local(workday(addDays(m, -days)), minutes));
    const agenda: Array<{ id: string; seed: ChangeSeed; requester: RequestContext; implementer: RequestContext; start: Date; end: Date; index: number }> = [];
    for (let k = 0; k < count; k++) {
      const index = normalIndex++;
      const seed = NORMAL_CHANGES[index % NORMAL_CHANGES.length]!;
      const people = requesterFor(seed);
      const requesterHandle = people[index % people.length]!;
      const requester = await as(requesterHandle);
      const implementer = await as(people[(index + 1) % people.length]!);
      const createdAt = upcoming ? new Date(now.getTime() - (5 * DAY - k * HOUR)) : local(workday(addDays(m, -9)), 540 + k * 60);
      if (!past(createdAt)) continue;
      // What the last meeting approved is scheduled for the coming days.
      const lastHeld = !upcoming && addDays(m, 14) > today;
      const start = local(upcoming ? addDays(m, rand.int(2, 5)) : lastHeld ? addDays(today, 1 + k * 3) : addDays(m, rand.int(3, 9)), 23 * 60);
      const end = new Date(start.getTime() + 2 * HOUR);
      const title = titled(seed.title);
      const made = await attempt("normal change", () =>
        createChange(
          requester,
          {
            title,
            description: seed.description,
            type: "normal",
            category: seed.category,
            justification: "مطلوب ضمن خطة التشغيل المعتمدة.",
            impactAssessment: seed.service ? "الخدمة متأثرة خلال النافذة فقط، مع إشعار مسبق للعملاء." : "لا أثر متوقع على العملاء.",
            riskAnswers: riskFor(seed, index),
            ...PLANS,
            plannedStart: start,
            plannedEnd: end,
            serviceId: seed.service ? ciId(seed.service) : null,
            ciIds: seed.cis.map(ciId),
            groupId: groupId(seed.group),
            implementerId: implementer.membershipId,
          },
          createdAt,
        ),
      );
      if (!made) continue;
      changeCount++;
      changeIdsByTitle.set(seed.title, [...(changeIdsByTitle.get(seed.title) ?? []), made.id]);
      await attempt("submit", () => moveChange(requester, made.id, { to: "submitted" }, step(8)));
      if (!past(step(7)) || (upcoming && k === 2)) continue;
      await attempt("assess", () => moveChange(changeManager, made.id, { to: "assessment" }, step(7)));
      const needsReview = await withTenant({ tenantId, actorType: "system" }, (tx) => tx.changeRequest.findUnique({ where: { id: made.id }, select: { securityReviewRequired: true } }));
      if (needsReview?.securityReviewRequired && past(step(6))) {
        const reviewer = await as(SECURITY_REVIEWERS.find((h) => h !== requesterHandle && !CAB_VOTERS.includes(h))!);
        await attempt("security review", () => reviewChangeSecurity(reviewer, made.id, { decision: "approve", notes: "الضوابط الأمنية محفوظة والسجلات مفعّلة؛ لا ملاحظات." }, step(6)));
      }
      if (!past(step(5))) continue;
      await attempt("to cab", () => moveChange(changeManager, made.id, { to: "cab_review" }, step(5)));
      agenda.push({ id: made.id, seed, requester, implementer, start, end, index });
    }
    if (!agenda.length && !upcoming) continue;
    const meeting = await attempt("cab meeting", () =>
      scheduleMeeting(
        changeManager,
        { groupId: cabGroup, scheduledAt: meetingAt, durationMinutes: 60, location: "قاعة الاجتماعات — الدور الخامس", chairId: changeManager.membershipId, changeIds: agenda.map((a) => a.id) },
        upcoming ? new Date(now.getTime() - 12 * HOUR) : local(workday(addDays(m, -4)), 720),
      ),
    );
    if (!meeting) continue;
    meetingCount++;
    if (upcoming) {
      nextMeetingId = meeting.id;
      continue;
    }
    for (const a of agenda) {
      const reject = a.index % 17 === 11;
      const voters = CAB_VOTERS.filter((h) => h !== "ibrahim.alsulami" || a.seed.group !== "AG-SECOPS");
      for (const [v, handle] of voters.entries()) {
        const status = await attempt("vote", async () =>
          decideChange(
            await as(handle),
            a.id,
            reject && v === 0
              ? { decision: "reject", reason: "خطة التراجع غير مختبرة على بيئة مطابقة؛ يُعاد عرضه بعد الاختبار.", meetingId: meeting.id }
              : { decision: "approve", meetingId: meeting.id },
            new Date(meetingAt.getTime() + (20 + v * 5) * MINUTE),
          ),
        );
        if (status !== "cab_review") break;
      }
    }
    await attempt("minutes", async () =>
      publishMinutes(
        changeManager,
        meeting.id,
        {
          attendees: [changeManager.membershipId!, ...(await Promise.all([...CAB_VOTERS, "hind.alrashid"].map(member)))],
          minutes: `ناقش المجلس ${agenda.length === 1 ? "طلب تغيير واحدًا" : `${agenda.length} طلبات تغيير`} وراجع جدول التغييرات للأسبوعين القادمين ونتائج التغييرات المنفذة منذ الاجتماع السابق.`,
        },
        new Date(meetingAt.getTime() + 90 * MINUTE),
      ),
    );
    for (const a of agenda) {
      const state = await withTenant({ tenantId, actorType: "system" }, (tx) => tx.changeRequest.findUnique({ where: { id: a.id }, select: { status: true } }));
      if (state?.status !== "approved") continue;
      const scheduleAt = new Date(meetingAt.getTime() + 3 * HOUR);
      if (!past(scheduleAt)) continue;
      const scheduled = await attempt("schedule", () => moveChange(changeManager, a.id, { to: "scheduled" }, scheduleAt));
      if (!scheduled) continue;
      const outcome: ChangeOutcome = failures2.has(a.index) ? (a.index === 19 ? "rolled_back" : "failed") : "successful";
      await implement(a.id, a.implementer, a.start, a.end, outcome, "normal");
      if (outcome !== "successful" && past(a.end)) {
        const tpl = INCIDENT_TEMPLATES.find((t) => t.group === a.seed.group) ?? INCIDENT_TEMPLATES[0]!;
        await runIncident(tpl, new Date(a.end.getTime() + 8 * HOUR), { causedBy: a.id, title: `تعطل بعد تنفيذ التغيير: ${a.seed.title}` });
      }
    }
  }

  // Emergency changes, approved by the emergency CAB and reviewed afterwards.
  for (const [i, seed] of EMERGENCY_CHANGES.entries()) {
    const days = [300, 210, 120, 75, 20][i]!;
    const people = requesterFor(seed);
    const requester = await as(people[0]!);
    const t = local(workday(addDays(today, -days)), 14 * 60);
    const made = await attempt("emergency change", () =>
      createChange(
        requester,
        {
          title: seed.title,
          description: seed.description,
          type: "emergency",
          category: seed.category,
          justification: "أثر قائم على العملاء أو خطر أمني لا يحتمل الانتظار لاجتماع المجلس.",
          riskAnswers: riskFor(seed, i),
          ...PLANS,
          plannedStart: new Date(t.getTime() + HOUR),
          plannedEnd: new Date(t.getTime() + 3 * HOUR),
          serviceId: seed.service ? ciId(seed.service) : null,
          ciIds: seed.cis.map(ciId),
          groupId: groupId(seed.group),
          implementerId: requester.membershipId,
        },
        t,
      ),
    );
    if (!made) continue;
    changeCount++;
    await attempt("submit", () => moveChange(requester, made.id, { to: "submitted" }, new Date(t.getTime() + 10 * MINUTE)));
    await attempt("ecab", () => moveChange(changeManager, made.id, { to: "cab_review" }, new Date(t.getTime() + 20 * MINUTE)));
    await attempt("ecab vote", async () => decideChange(await as("saad.alghamdi"), made.id, { decision: "approve" }, new Date(t.getTime() + 40 * MINUTE)));
    await implement(made.id, requester, new Date(t.getTime() + HOUR), new Date(t.getTime() + 3 * HOUR), "successful", "emergency");
  }

  // Work still in the pipeline: a draft for the core banking upgrade.
  const draft = await attempt("draft change", async () =>
    createChange(
      await as("faisal.alenezi"),
      {
        title: "ترقية النظام المصرفي الأساسي إلى الإصدار الرئيسي التالي",
        description: "مسودة لخطة الترقية؛ تُستكمل خطة الاختبار مع فريق الجودة.",
        type: "normal",
        category: "application",
        riskAnswers: { scope: "critical_service", outage: "customer_facing", complexity: "complex", testing: "partly_tested", rollback: "documented_untested", experience: "first_time", security: "configuration" },
        implementationPlan: PLANS.implementationPlan,
        serviceId: ciId("الخدمات المصرفية الأساسية"),
        ciIds: ["CBS Core", "srv-cbs-01", "srv-cbs-02", "db-cbs-01"].map(ciId),
        groupId: groupId("AG-CORE-BANKING"),
      },
      new Date(now.getTime() - 3 * DAY),
    ),
  );
  if (draft) changeCount++;

  // Releases: the two internet banking releases are out; mobile 6.0 is being built.
  log("  releases, freeze windows…");
  const ib = changeIdsByTitle.get(NORMAL_CHANGES[0]!.title) ?? [];
  for (const [key, changeId] of [["ib-1", ib[0]], ["ib-2", ib[1]]] as const) {
    if (!changeId) continue;
    await attempt("release link", () => setChangeRelease(changeManager, changeId, releases.get(key)!));
    await attempt("release start", () => moveRelease(changeManager, releases.get(key)!, { to: "in_progress" }, new Date(now.getTime() - (key === "ib-1" ? 250 : 70) * DAY)));
    await attempt("release deploy", () => moveRelease(changeManager, releases.get(key)!, { to: "deployed" }, new Date(now.getTime() - (key === "ib-1" ? 238 : 58) * DAY)));
  }
  for (const changeId of (changeIdsByTitle.get(NORMAL_CHANGES[8]!.title) ?? []).slice(-1))
    await attempt("release link", () => setChangeRelease(changeManager, changeId, releases.get("mb-6")!));
  await attempt("release start", () => moveRelease(changeManager, releases.get("mb-6")!, { to: "in_progress" }, new Date(now.getTime() - 10 * DAY)));
  if (draft) await attempt("release link", () => setChangeRelease(changeManager, draft.id, releases.get("cbs")!));

  // Freeze windows are set after the history, so they hold only the changes still to come.
  await saveFreezeWindow(changeManager, null, {
    name: { ar: "تجميد نهاية الفترة المالية", en: "Financial period-end freeze" },
    startsAt: local(addDays(today, 8), 0),
    endsAt: local(addDays(today, 18), 0),
    serviceIds: ["الخدمات المصرفية الأساسية", "المدفوعات بالبطاقات", "المدفوعات الفورية"].map(ciId),
    reason: "إقفال نهاية الفترة المالية والتقارير التنظيمية.",
    allowEmergency: true,
  });
  await saveFreezeWindow(changeManager, null, {
    name: { ar: "تجميد اختبار التعافي من الكوارث", en: "Disaster recovery test freeze" },
    startsAt: local(addDays(today, -100), 0),
    endsAt: local(addDays(today, -97), 0),
    ciClasses: ["server", "database", "storage"],
    reason: "الاختبار السنوي للتحول إلى موقع التعافي.",
    allowEmergency: false,
  });

  // ---------------------------------------------------------------------------------------------
  // Service requests

  log("  service requests…");
  let requestCount = 0;
  let pendingRequest: string | null = null;
  const approvalOf = (requestId: string) =>
    withTenant({ tenantId, actorType: "system" }, (tx) =>
      tx.approvalRequest.findFirst({ where: { subjectId: requestId, status: "pending" }, select: { id: true }, orderBy: { createdAt: "desc" } }),
    );
  const approverFor: Record<string, string> = { cio: "abdullah.alharbi", risk: "noura.alshammari", change: "omar.alshehri" };
  let recentRequests = 0;
  for (let d = 360; d >= 0; d--) {
    const date = addDays(today, -d);
    if (!cal.workweek.includes(weekdayOf(date))) continue;
    // The last week's requests are spread across the queue: awaiting approval, waiting to be
    // picked up, being worked, done.
    const recent = d <= 7;
    const count = recent ? 2 : rand.next() < 0.42 ? 1 : 0;
    for (let n = 0; n < count; n++) {
      const item = rand.weighted(CATALOG);
      const requesterHandle = rand.pick(STAFF.filter((h) => !(RESOLVERS[item.group] ?? []).includes(h)));
      const requester = await as(requesterHandle);
      const t0 = local(date, rand.int(510, 840));
      if (!past(t0)) continue;
      const stopAt = recent ? (["approval", "queue", "work", "done"] as const)[recentRequests++ % 4]! : "done";
      const answers = item.answers[requestCount % item.answers.length]!;
      const made = await attempt(`request ${item.code}`, () => submitRequest(requester, { itemId: catalog.get(item.code)!, answers }, t0));
      if (!made) continue;
      requestCount++;
      let t = t0;
      let rejected = false;
      let pending = false;
      for (const s of item.approvalSteps) {
        t = later(t, rand.int(30, 600));
        if (!past(t) || stopAt === "approval") {
          pending = true;
          pendingRequest = made.id;
          break;
        }
        const approval = await approvalOf(made.id);
        if (!approval) break;
        rejected = !recent && requestCount % 13 === 0;
        await attempt("request decision", async () =>
          decideServiceRequest(
            await as(approverFor[s.key]!),
            approval.id,
            rejected ? { verdict: "reject", reason: "يُكتفى بالصلاحية الحالية؛ يُرجى التنسيق مع المدير المباشر." } : { verdict: "approve" },
            t,
          ),
        );
        if (rejected) break;
      }
      if (rejected || pending || stopAt === "queue" || stopAt === "approval") continue;
      const fulfiller = await as(rand.pick(RESOLVERS[item.group]!));
      const start = later(t, rand.int(20, 240));
      if (!past(start)) continue;
      await attempt("fulfil", () => moveRequest(fulfiller, made.id, { to: "in_fulfilment" }, start));
      if (stopAt === "work") continue;
      const done = later(start, Math.round(item.expectedDays * 480 * (rand.next() < 0.9 ? 0.2 + rand.next() * 0.6 : 1.2)));
      if (!past(done)) continue;
      await attempt("fulfilled", () => moveRequest(fulfiller, made.id, { to: "fulfilled", notes: "نُفّذ الطلب وأُبلغ صاحبه." }, done));
      const close = new Date(done.getTime() + 3 * DAY);
      if (past(close)) await attempt("close request", () => moveRequest(fulfiller, made.id, { to: "closed" }, close));
    }
  }

  // ---------------------------------------------------------------------------------------------
  // Patches

  log("  patches and deployments…");
  let patchCount = 0;
  const patchOwner: Record<string, string> = { "OSV-SA": "nasser.albaqami", WSU: "nasser.albaqami", "DBV-CPU": "majid.alsahli", "NET-ADV": "yousef.alanazi", "FW-PSIRT": "ibrahim.alsulami", "LB-SA": "yousef.alanazi", "HSM-FW": "ibrahim.alsulami", PGV: "majid.alsahli" };
  const targetDays: Record<string, number> = { critical: 14, high: 30, medium: 60, low: 90 };
  for (let m = 11; m >= 0; m--) {
    const month = monthsAgo(m);
    // The monthly Windows update, and one other advisory in turn.
    const others = PATCH_SEEDS.filter((_, i) => i !== 1);
    const seeds = [PATCH_SEEDS[1]!, others[(11 - m) % others.length]!];
    for (const [k, p] of seeds.entries()) {
      let released = `${month}-0${2 + k * 5}`;
      if (released > today) released = addDays(today, -1);
      const createdAt = local(workday(addDays(released, 1)), 600);
      if (!past(createdAt)) continue;
      const prefix = p.reference.split("-{")[0]!;
      const ownerHandle = patchOwner[prefix] ?? "nasser.albaqami";
      const owner = await as(ownerHandle);
      const reference = p.reference.replace("{y}", month.slice(0, 4)).replace("{n}", String(100 + (11 - m) * 7 + k).padStart(3, "0"));
      const targets = withPrefix(p.targets);
      const made = await attempt(`patch ${reference}`, () =>
        createPatch(owner, { reference, title: p.title, vendor: p.vendor, product: p.product, severity: p.severity, releasedAt: released, ownerId: owner.membershipId, ciIds: targets.map(ciId) }, createdAt),
      );
      if (!made) continue;
      patchCount++;
      const window = targetDays[p.severity]!;
      // The latest patches are still rolling out. One patch two months ago slipped past its target
      // and is still open; a couple earlier in the year finished a few days late.
      const overdue = m === 2 && k === 1;
      const finishedLate = (m === 9 || m === 5) && k === 1;
      const exception = m === 1 && k === 1 && p.severity !== "low";
      if (exception) {
        await attempt("exception", () => requestPatchException(owner, made.id, { reason: "التحديث يتعارض مع برنامج تشغيل وحدة أمن العتاد؛ المورّد يعمل على إصدار متوافق.", expiresAt: addDays(today, 40) }, new Date(createdAt.getTime() + 3 * DAY)));
        await attempt("exception decision", async () => decidePatchException(await as("saad.alghamdi"), made.id, { approve: true }, new Date(createdAt.getTime() + 4 * DAY)));
        continue;
      }
      for (const [j, name] of targets.entries()) {
        const last = j === targets.length - 1;
        const share = overdue ? (j < targets.length / 2 ? 0.8 : 3) : finishedLate && last ? 1.15 + rand.next() * 0.2 : 0.15 + rand.next() * 0.75;
        const at = new Date(createdAt.getTime() + Math.round(window * share * DAY));
        if (!past(at)) continue;
        const status = name.startsWith("srv-dev") || name.startsWith("srv-test") ? "not_applicable" : "deployed";
        await attempt("deploy", () => recordDeployment(owner, made.id, ciId(name), { status, notes: status === "not_applicable" ? "بيئة غير إنتاجية تُحدّث مع الصورة الأساسية." : null }, at));
      }
    }
  }

  // ---------------------------------------------------------------------------------------------
  // Clocks, back-dated links, notifications, KPIs and evidence packages

  log("  SLA clocks, KPIs and evidence packages…");
  await withTenant(
    { tenantId, actorType: "system" },
    async (tx) => {
      // Problem links made while seeding carry the incident's own date.
      await tx.$executeRaw`
        UPDATE app.itsm_activity a SET created_at = i.opened_at + interval '2 hours'
          FROM app.incident i
         WHERE a.record_type = 'incident' AND a.record_id = i.id AND a.kind = 'update'
           AND a.data->>'field' = 'problem' AND a.created_at >= ${historyStart}`;
      // A year of history, all stamped today, would bury everyone's notification centre and the
      // email queue. Drop it; the SLA sweep below raises what still needs attention.
      await tx.notification.deleteMany({ where: { createdAt: { gte: historyStart }, OR: [{ type: { startsWith: "itsm." } }, { type: { startsWith: "approval." } }] } });
      await tx.notificationDelivery.deleteMany({ where: { createdAt: { gte: historyStart } } });
      await tx.outboxEvent.updateMany({ where: { tenantId, processedAt: null }, data: { processedAt: now } });
    },
    { reason: SEED_REASON, role: "owner", timeoutMs: 120_000 },
  );

  await sweepSla(tenantId, now);
  await withTenant(
    { tenantId, actorType: "system" },
    (tx) => tx.outboxEvent.updateMany({ where: { tenantId, processedAt: null }, data: { processedAt: now } }),
    { reason: SEED_REASON, role: "owner" },
  );

  let kpiMonths = 0;
  for (let m = 11; m >= 0; m--) {
    const month = monthsAgo(m);
    const values = await computeKpis(tenantId, month, now);
    if (values.length) kpiMonths++;
  }
  let packages = 0;
  for (const m of [3, 2, 1]) {
    const month = monthsAgo(m);
    const results = await attempt(`packages ${month}`, () => generateMonthlyPackages(tenantId, month, now));
    packages += results?.filter((r) => r.status === "created").length ?? 0;
  }

  if (failures.length && process.env.SEED_DEBUG) for (const f of failures) log(`    refused: ${f}`);
  else if (failures.length) logger().debug({ failures }, "phase 4 seed steps the rules refused");
  log(`  ${incidentCount} incidents, ${changeCount} changes, ${requestCount} requests, ${patchCount} patches; ${failures.length} steps refused by the rules.`);
  return {
    cis: ci.size,
    incidents: incidentCount,
    majors: majorCount,
    problems: problems.size + 1 + 2,
    changes: changeCount,
    meetings: meetingCount,
    requests: requestCount,
    patches: patchCount,
    articles,
    kpiMonths,
    packages,
    demo: { openIncident: lastOpenIncident, cabMeeting: nextMeetingId, pendingRequest },
  };
}
