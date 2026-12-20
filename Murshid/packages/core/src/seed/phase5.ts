import { withTenant } from "@murshid/db";
import { addDays, localDate, newId } from "@murshid/shared";
import type { RequestContext } from "../context";
import { AppError } from "../errors";
import { getInspection, inspectionOptions, respondToItem, scoreInspection, startInspection } from "../inspection";
import { logger } from "../logger";
import { analyseUpdate, decideImpact, getUpdate, registerUpdate } from "../regulatory";
import { computeRollup, writeRollup, type RollupRow } from "../reporting";
import { createDocument, decideDocument, getDocument, listTemplates, publishDocument, submitDocument, tailorDocument } from "../templates";
import { actAs } from "./phase2";

/**
 * Phase 5 demo data for Demo Bank, made through the real services:
 * - a patch management policy built from the template library, tailored by the (mock) AI,
 *   approved by the CIO and published, so the studio has a document with a full history;
 * - a scored mock inspection of domain 3.2 (domain 3.3 is left for the live demo);
 * - a fictional regulatory update, analysed and partly decided, plainly marked as invented;
 * - the assessment and the roadmap's approval moved back to before the work they planned, and
 *   weekly maturity snapshots since, for the planned-against-actual chart;
 * - 30 days of daily rollups for the dashboard trends.
 *
 * The live demo (docs/DEMO.md) then tailors the incident management procedure, inspects 3.3 and
 * registers a second circular, so none of those exist yet.
 */

export interface Phase5Summary {
  documents: number;
  inspections: number;
  regulatory: number;
  rollupDays: number;
}

const SEED_REASON = "seed: fictional demo data";
const DAY = 86_400_000;
const OPEN = new Set(["backlog", "todo", "in_progress", "blocked", "in_review"]);

export async function seedDemoBankPhase5(input: {
  tenantId: string;
  userIds: Map<string, string>;
  log: (message: string) => void;
}): Promise<Phase5Summary> {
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

  const pmo = await as("reem.alzahrani");
  const cio = await as("abdullah.alharbi");
  const cco = await as("khalid.aldosari");
  let documents = 0;
  let inspections = 0;
  let regulatory = 0;

  // 1. A published policy from the template library.
  const templates = await listTemplates(pmo);
  const patch = templates.find((t) => t.key === "patch-management-policy");
  if (patch) {
    const id = await attempt("create document", () => createDocument(pmo, { templateId: patch.id }));
    if (id) {
      documents++;
      await attempt("tailor document", () => tailorDocument(pmo, id));
      const doc = await getDocument(pmo, id);
      if (!doc.missing.length) {
        const requestId = await attempt("submit document", () => submitDocument(pmo, id));
        if (requestId) {
          const decided = await attempt("approve document", () =>
            decideDocument(cio, requestId, { verdict: "approve", reason: "راجعتُ المهل والأدوار، وهي متسقة مع سياسة التحديثات المعمول بها." }),
          );
          if (decided?.status === "approved") await attempt("publish document", () => publishDocument(pmo, id));
        }
      } else failures.push(`document still missing ${doc.missing.join(", ")}`);
    }
  }

  // 2. A scored mock inspection of domain 3.2.
  const scopes = await inspectionOptions(pmo);
  const itgf = scopes.find((f) => f.code === "SAMA-ITGF") ?? scopes[0];
  const domain = itgf?.domains.find((d) => d.code === "3.2");
  if (itgf && domain) {
    const id = await attempt("start inspection", () => startInspection(pmo, { frameworkId: itgf.id, domainId: domain.id }));
    if (id) {
      inspections++;
      const detail = await getInspection(pmo, id);
      for (const [i, item] of detail.itemsList.entries()) {
        const candidates = detail.candidates[item.controlId] ?? [];
        // Leave every third item unanswered so the result shows gaps.
        if (i % 3 === 2) continue;
        const response =
          item.kind === "question"
            ? "تُراجع لجنة توجيه تقنية المعلومات هذا الضابط كل ربع سنة، وتُوثَّق القرارات في محاضر معتمدة يحتفظ بها مكتب الحوكمة. آخر مراجعة أُجريت في الربع الماضي، وأُسندت الإجراءات المتبقية إلى مالكيها بمواعيد محددة."
            : "الدليل مرفق من سجل الأدلة المعتمدة.";
        await attempt(`respond ${item.controlCode}`, () => respondToItem(pmo, item.id, { response, evidenceIds: candidates.slice(0, 1).map((e) => e.id) }));
      }
      await attempt("score inspection", () => scoreInspection(pmo, id));
    }
  }

  // 3. A fictional regulatory update, analysed, with its proposals partly decided.
  const fw = itgf?.id ?? null;
  const updateId = await attempt("register update", () =>
    registerUpdate(cco, {
      issuer: "جهة رقابية افتراضية (للعرض فقط)",
      referenceNumber: "DEMO-2026-07",
      title: {
        ar: "تعميم افتراضي: تشديد اختبار استعادة النسخ الاحتياطية",
        en: "Fictional circular: stricter backup restoration testing",
      },
      summary: {
        ar: "تعميم مُختلق لأغراض العرض فقط، وليس صادراً عن أي جهة رقابية. يفترض أن على البنوك اختبار استعادة النسخ الاحتياطية للأنظمة الحرجة كل ربع سنة بدلاً من كل سنة، وتوثيق نتائج كل اختبار ورفعها إلى لجنة توجيه تقنية المعلومات.",
        en: "Invented for demonstration only; no regulator issued it. It supposes that banks must test restoring backups of critical systems every quarter instead of yearly, record each test's results and report them to the IT Steering Committee.",
      },
      issuedOn: localDate(new Date(Date.now() - 20 * DAY), pmo.settings.timeZone),
      effectiveOn: localDate(new Date(Date.now() + 90 * DAY), pmo.settings.timeZone),
      frameworkId: fw,
      textStatus: "working",
    }),
  );
  if (updateId) {
    regulatory++;
    await attempt("analyse update", () => analyseUpdate(cco, updateId));
    const update = await getUpdate(cco, updateId);
    const first = update.impactList[0];
    if (first) await attempt("accept impact", () => decideImpact(cco, first.id, { decision: "accepted" }));
  }

  // 4. The timeline. The seed runs the whole story today, but the roadmap's tasks start in July:
  // the assessment and the roadmap's approval happened before that work began. Move them back so
  // the planned-against-actual chart spans the plan (seed only, as the owner, with a reason).
  const tz = pmo.settings.timeZone;
  const now = new Date();
  const today = localDate(now, tz);
  const first = await withTenant({ tenantId, actorType: "system" }, (tx) => tx.task.aggregate({ _min: { startDate: true } }));
  const storyStart = first._min.startDate ? first._min.startDate.toISOString().slice(0, 10) : addDays(today, -90);
  // Approved three days before the first task starts, at 10:00 Riyadh; assessed a week before.
  const approvedAt = new Date(`${addDays(storyStart, -3)}T07:00:00Z`);
  const assessedBy = new Date(approvedAt.getTime() - 7 * DAY);
  await withTenant(
    { tenantId, actorType: "system" },
    async (tx) => {
      const last = await tx.maturitySnapshot.aggregate({ where: { tenantId, source: "assessment" }, _max: { takenAt: true } });
      if (last._max.takenAt && last._max.takenAt > assessedBy) {
        const shift = (last._max.takenAt.getTime() - assessedBy.getTime()) / 1000;
        await tx.$executeRaw`UPDATE app.maturity_snapshot SET taken_at = taken_at - make_interval(secs => ${shift}) WHERE tenant_id = ${tenantId}::uuid AND source = 'assessment'`;
        await tx.$executeRaw`UPDATE app.control_status SET changed_at = changed_at - make_interval(secs => ${shift}) WHERE tenant_id = ${tenantId}::uuid AND changed_at IS NOT NULL`;
      }
      for (const roadmap of await tx.roadmap.findMany({ where: { tenantId, approvedAt: { not: null } }, select: { id: true } })) {
        await tx.roadmap.update({ where: { id: roadmap.id }, data: { approvedAt } });
        const requests = await tx.approvalRequest.findMany({ where: { tenantId, subjectType: "roadmap", subjectId: roadmap.id }, select: { id: true } });
        for (const r of requests) {
          await tx.approvalRequest.update({ where: { id: r.id }, data: { createdAt: new Date(approvedAt.getTime() - 2 * DAY), decidedAt: approvedAt } });
          await tx.approvalDecision.updateMany({ where: { requestId: r.id }, data: { createdAt: approvedAt } });
        }
      }
      // No control's level has changed since the assessment, so each week's closing snapshot holds
      // the assessed level; the worker writes these nightly from now on.
      const closing = await tx.maturitySnapshot.findMany({ where: { tenantId, scope: "framework", source: "assessment" }, orderBy: { takenAt: "asc" } });
      const byFramework = new Map(closing.map((s) => [s.frameworkId, s]));
      const rows = [];
      for (let d = addDays(storyStart, -3); d < today; d = addDays(d, 7)) {
        for (const s of byFramework.values()) {
          rows.push({ id: newId(), tenantId, frameworkId: s.frameworkId, scope: s.scope, scopeId: s.scopeId, level: s.level, target: s.target, atTarget: s.atTarget, source: "nightly" as const, takenAt: new Date(`${d}T20:55:00Z`) });
        }
      }
      await tx.maturitySnapshot.createMany({ data: rows });
    },
    // The owner role bypasses row-level security, so every query here names the tenant.
    { reason: SEED_REASON, role: "owner" },
  );

  // 5. Daily rollups: today from the live counters, the 29 days before reconstructed from task
  // dates (seed only: past days can't be recovered from current state in production). Seeded
  // tasks were created today, but in the story they exist from the roadmap's start.
  const rollupDays = await withTenant(
    { tenantId, actorType: "system" },
    async (tx) => {
      await writeRollup(tx, tenantId, today, await computeRollup(tx, tz, now), now);
      const tasks = await tx.task.findMany({ select: { status: true, createdAt: true, startDate: true, completedAt: true, dueDate: true } });
      let written = 1;
      for (let back = 29; back >= 1; back--) {
        const d = addDays(today, -back);
        let open = 0;
        let overdue = 0;
        let done = 0;
        for (const t of tasks) {
          if (t.status === "cancelled") continue;
          const createdToday = localDate(t.createdAt, tz);
          const created = createdToday < storyStart ? createdToday : storyStart;
          const completed = t.completedAt ? localDate(t.completedAt, tz) : null;
          if (completed === d) done++;
          const wasOpen = created <= d && (completed === null ? OPEN.has(t.status) : completed > d);
          if (!wasOpen) continue;
          open++;
          if (t.dueDate && t.dueDate.toISOString().slice(0, 10) < d) overdue++;
        }
        const rows: RollupRow[] = [
          { metric: "tasks.open", dimension: "tenant", dimensionId: "-", value: open },
          { metric: "tasks.overdue", dimension: "tenant", dimensionId: "-", value: overdue },
          { metric: "tasks.done", dimension: "tenant", dimensionId: "-", value: done },
        ];
        await writeRollup(tx, tenantId, d, rows, now);
        written++;
      }
      return written;
    },
    { reason: SEED_REASON, timeoutMs: 120_000 },
  );

  if (failures.length && process.env.SEED_DEBUG) for (const f of failures) log(`    refused: ${f}`);
  else if (failures.length) logger().debug({ failures }, "phase 5 seed steps the rules refused");
  log(`  ${documents} document, ${inspections} inspection, ${regulatory} regulatory update, ${rollupDays} days of rollups; ${failures.length} steps refused by the rules.`);
  return { documents, inspections, regulatory, rollupDays };
}
