import { taskHelp as taskHelpPrompt, type CriterionBrief, type GeneratedText, type TaskHelp } from "@murshid/ai/prompts";
import { canInSomeScope, parseRequiredEvidence, pickText, type LocalizedText } from "@murshid/shared";
import { runStructured } from "../ai";
import { withContext, type RequestContext } from "../context";
import { ForbiddenError, NotFoundError } from "../errors";
import { retrieve, toSourceDocuments } from "../knowledge";
import { criteriaFor, taskAccess } from "./service";

/**
 * In-task AI help (PLAN 3.8): how to do this task and what its evidence should show, grounded in
 * the knowledge base where it has something on the control. Advice only; every run is logged in
 * ai_interaction like any other model call.
 */

export interface TaskHelpResult {
  interactionId: string;
  help: TaskHelp;
  sources: Array<{ chunkId: string; title: LocalizedText; sectionPath: string }>;
  grounding: "knowledge_base" | "general";
}

export async function taskHelp(ctx: RequestContext, taskId: string, question?: string | null): Promise<TaskHelpResult> {
  if (!canInSomeScope(ctx.subject, "advisor:use")) throw new ForbiddenError("advisor:use");
  const asked = question?.trim().slice(0, 1000) || null;
  const prepared = await withContext(ctx, async (tx) => {
    const { task } = await taskAccess(tx, ctx, taskId);
    const control = task.controlId
      ? await tx.control.findUnique({
          where: { id: task.controlId },
          select: {
            code: true,
            title: true,
            domain: { select: { code: true, title: true } },
            framework: { select: { code: true, name: true } },
          },
        })
      : null;
    if (task.controlId && !control) throw new NotFoundError("Control");
    const criteriaIds = (task.controlId ? ((await criteriaFor(tx, [task.controlId])).get(task.controlId) ?? []) : [])
      .filter((c) => c.level > 0 && c.level <= (task.targetLevel ?? 0))
      .map((c) => c.id);
    const criteria = criteriaIds.length
      ? await tx.maturityCriterion.findMany({
          where: { id: { in: criteriaIds } },
          select: { code: true, text: true, level: { select: { level: true } } },
          orderBy: { sortOrder: "asc" },
        })
      : [];
    const title = task.title as LocalizedText;
    const key = control ? `${control.framework.code}:${control.code}` : null;
    const chunks = await retrieve(tx, {
      text: [control?.code, pickText(control?.title ?? null, "en"), title.en || title.ar, asked].filter(Boolean).join(" "),
      ...(key ? { boostControlKeys: [key] } : {}),
      limit: 6,
    });
    return { task, control, criteria, chunks };
  });

  const { task, control, criteria, chunks } = prepared;
  const text = (value: unknown): GeneratedText | null => {
    const t = value as LocalizedText | null;
    return t && (t.ar || t.en) ? { ar: t.ar || t.en, en: t.en || t.ar } : null;
  };
  const sent = new Set(chunks.map((c) => c.id));
  const run = await runStructured(
    ctx,
    taskHelpPrompt,
    {
      control: control
        ? {
            frameworkCode: control.framework.code,
            frameworkName: pickText(control.framework.name, "en"),
            code: control.code,
            title: pickText(control.title, "en"),
            domain: `${control.domain.code} ${pickText(control.domain.title, "en")}`.trim(),
          }
        : null,
      task: text(task.title)!,
      description: text(task.description),
      requiredEvidence: parseRequiredEvidence(task.requiredEvidence).map((r) => text(r.title)!),
      criteria: criteria.map((c): CriterionBrief => {
        const t = c.text as LocalizedText;
        return { code: c.code, level: c.level.level, text: t.en || t.ar, ...(t.ar ? { textAr: t.ar } : {}) };
      }),
      targetLevel: task.targetLevel,
      question: asked,
      documents: toSourceDocuments(chunks),
    },
    (o) => o.sourceChunkIds.filter((id) => !sent.has(id)).map((id) => `Unknown source: ${id}`),
  );
  const used = chunks.filter((c) => run.data.sourceChunkIds.includes(c.id));
  return {
    interactionId: run.interactionId,
    help: run.data,
    sources: used.map((c) => ({ chunkId: c.id, title: c.sourceTitle, sectionPath: c.sectionPath })),
    grounding: used.length ? "knowledge_base" : "general",
  };
}
