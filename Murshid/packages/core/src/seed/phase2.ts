import { withTenant } from "@murshid/db";
import { newId } from "@murshid/shared";
import {
  confirmLevel,
  createAssessment,
  generateQuestions,
  getAssessment,
  getControlAssessment,
  saveAnswers,
  setControlOwnership,
  suggestLevel,
} from "../assessment";
import { resolveContext, type RequestContext } from "../context";
import { confirmDocumentTags, createSource, ingestDocument } from "../knowledge";
import { createGoal, decideRoadmap, generateRoadmap, submitRoadmap } from "../planning";
import {
  ANSWER_NOTES,
  ASSESSMENT_PLAN,
  CHANGED_RATIONALE,
  CONTROL_OWNERS,
  GOALS,
  NOTES_AR,
  NOTES_EN,
  NOTES_SOURCE,
  RATIONALE,
} from "./phase2-data";

/**
 * Phase 2 demo data for Demo Bank. It runs through the real services as the people who would
 * do the work (the admin loads the knowledge base, the consultant assesses, the PMO drafts the
 * roadmap, the consultant and the CIO approve), so the audit log, AI interactions, approvals
 * and segregation-of-duties checks look exactly as they would after a real session. The tenant
 * must use the mock AI provider.
 */

export interface Phase2Summary {
  documents: number;
  confirmed: number;
  suggested: number;
  open: number;
  roadmaps: Array<{ goal: string; status: string }>;
}

async function actAs(tenantId: string, userId: string | undefined, handle: string): Promise<RequestContext> {
  if (!userId) throw new Error(`Seed person ${handle} is missing`);
  const ctx = await resolveContext({ userId, tenantId, requestId: newId() });
  if (!ctx) throw new Error(`${handle} has no active membership in the tenant`);
  return ctx;
}

function firstOfNextMonth(from: Date): Date {
  return new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth() + 1, 1));
}

const isoDate = (d: Date) => d.toISOString().slice(0, 10);

/**
 * Answers that make the mock suggestion land on `level`: yes up to that level, and no (yes/no
 * questions) or a rotation of partial, yes and no (the level 3 criteria) above it. The mock level
 * is the highest level whose answers, and every lower level's, are all yes; the rotation over the
 * four level 3 criteria always includes a no, so it never completes level 3 by accident.
 */
function answersFor(
  questions: Array<{ key: string; level: number; answerType: string }>,
  level: number,
  code: string,
  offset: number,
) {
  return questions.map((q, i) => {
    let answer = "no";
    if (q.answerType === "text") answer = "سجلات التشغيل متاحة عند الطلب.";
    else if (q.level <= level) answer = "yes";
    else if (q.answerType === "yes_partial_no") answer = ["partial", "yes", "no"][(i + offset) % 3]!;
    return { key: q.key, answer, note: ANSWER_NOTES[code]?.[q.key] ?? null };
  });
}

export async function seedDemoBankPhase2(input: {
  tenantId: string;
  userIds: Map<string, string>;
  consultantUserId: string;
  log: (message: string) => void;
}): Promise<Phase2Summary> {
  const { tenantId, userIds, log } = input;
  const admin = await actAs(tenantId, userIds.get("fahad.alqahtani"), "fahad.alqahtani");
  const consultant = await actAs(tenantId, input.consultantUserId, "layla.consultant");
  const pmo = await actAs(tenantId, userIds.get("reem.alzahrani"), "reem.alzahrani");
  const cio = await actAs(tenantId, userIds.get("abdullah.alharbi"), "abdullah.alharbi");

  log("  knowledge base: Murshid practice notes…");
  const sourceId = await createSource(admin, {
    code: NOTES_SOURCE.code,
    title: NOTES_SOURCE.title,
    publisher: NOTES_SOURCE.publisher,
    licence: "internal",
    frameworkCodes: ["SAMA-ITGF"],
    note: NOTES_SOURCE.note,
  });
  const file = (text: string, fileName: string) => ({
    fileName,
    mimeType: "text/markdown",
    bytes: new TextEncoder().encode(text),
  });
  const en = await ingestDocument(admin, {
    sourceId,
    title: "Murshid practice notes: ITGF (English)",
    ...file(NOTES_EN, "practice-notes-en.md"),
  });
  const ar = await ingestDocument(admin, {
    sourceId,
    title: "ملاحظات مرشد العملية: إطار الحوكمة (عربي)",
    ...file(NOTES_AR, "practice-notes-ar.md"),
  });
  if (en.status !== "ready" || ar.status !== "ready")
    throw new Error(`Ingesting the practice notes failed: ${en.error ?? ar.error}`);
  // The English notes' tags are confirmed; the Arabic ones stay suggested for the admin to review.
  await confirmDocumentTags(admin, en.documentId);

  const { frameworkId, members } = await withTenant(
    { tenantId, actorType: "system" },
    async (tx) => {
      const framework = await tx.framework.findFirstOrThrow({
        where: { tenantId: null, code: "SAMA-ITGF", status: "published" },
        orderBy: { createdAt: "desc" },
      });
      const memberships = await tx.tenantMembership.findMany({
        where: { tenantId, userId: { in: [...userIds.values()] } },
        select: { id: true, userId: true, departmentId: true },
      });
      const byUser = new Map(memberships.map((m) => [m.userId, m]));
      const members = new Map(
        [...userIds.entries()].flatMap(([handle, userId]) => {
          const m = byUser.get(userId);
          return m ? [[handle, m] as const] : [];
        }),
      );
      return { frameworkId: framework.id, members };
    },
  );

  log("  baseline assessment (35 controls)…");
  const year = new Date().getUTCFullYear();
  const assessmentId = await createAssessment(consultant, {
    frameworkId,
    title: { ar: `التقييم الأساسي لإطار حوكمة تقنية المعلومات ${year}`, en: `${year} ITGF baseline assessment` },
    periodStart: `${year}-01-01`,
    periodEnd: `${year}-12-31`,
    leadAssessorId: consultant.membershipId,
  });
  const assessment = await getAssessment(consultant, assessmentId);

  const counts = { confirmed: 0, suggested: 0, open: 0 };
  for (const [index, row] of assessment.controls.entries()) {
    const ownerHandle = CONTROL_OWNERS[row.code];
    const owner = ownerHandle ? members.get(ownerHandle) : undefined;
    if (owner) await setControlOwnership(consultant, row.controlId, { ownerId: owner.id, departmentId: owner.departmentId });

    const plan = ASSESSMENT_PLAN[row.code] ?? { answers: 1 };
    await generateQuestions(consultant, row.id);
    if (plan.stop === "open") {
      counts.open++;
      continue;
    }
    const detail = await getControlAssessment(consultant, row.id);
    await saveAnswers(consultant, row.id, answersFor(detail.questions, plan.answers, row.code, index));
    const suggested = await suggestLevel(consultant, row.id);
    if (suggested !== plan.answers)
      throw new Error(`Seed answers for ${row.code} gave level ${suggested}, expected ${plan.answers}`);
    if (plan.stop === "suggested") {
      counts.suggested++;
      continue;
    }
    const level = plan.confirm ?? plan.answers;
    const withAi = await getControlAssessment(consultant, row.id);
    await confirmLevel(consultant, row.id, {
      level,
      rationale: level === plan.answers ? RATIONALE[level]! : CHANGED_RATIONALE,
      gaps: withAi.ai.gaps.map((g) => g.ar || g.en),
      criteria: withAi.criteria.map((c) => ({ criterionId: c.id, result: c.aiResult ?? "not_met" })),
    });
    counts.confirmed++;
  }

  const roadmaps: Phase2Summary["roadmaps"] = [];
  const start = firstOfNextMonth(new Date());
  for (const g of GOALS) {
    log(`  roadmap: ${g.statement.en}…`);
    const deadline = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + g.months, 0));
    const goalId = await createGoal(pmo, {
      frameworkIds: [frameworkId],
      statement: g.statement,
      targetLevel: g.targetLevel,
      deadline: isoDate(deadline),
    });
    const roadmapId = await generateRoadmap(pmo, goalId, { startDate: isoDate(start) });
    const requestId = await submitRoadmap(pmo, roadmapId);
    await decideRoadmap(consultant, requestId, {
      verdict: "approve",
      reason: "راجعت المراحل والمكاسب السريعة؛ الخطة واقعية وتغطي كل الضوابط دون المستوى المستهدف.",
    });
    if (g.outcome === "approved") {
      await decideRoadmap(cio, requestId, { verdict: "approve", reason: "معتمدة. تبدأ المرحلة الأولى الشهر القادم." });
      roadmaps.push({ goal: g.key, status: "approved" });
    } else roadmaps.push({ goal: g.key, status: "awaiting CIO approval" });
  }

  return { documents: 2, ...counts, roadmaps };
}
