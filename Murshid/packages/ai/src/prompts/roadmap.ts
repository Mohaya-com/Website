import { z } from "zod";
import type { SourceDocument } from "../types";
import {
  GeneratedTextSchema,
  REGULATORY_TEXT_RULE,
  UNTRUSTED_CONTENT_RULE,
  type GeneratedText,
  type StructuredPrompt,
} from "./types";

export const RoadmapDraftSchema = z.object({
  summary: GeneratedTextSchema.describe("Three to five sentences: the approach and the main risks"),
  phases: z
    .array(
      z.object({
        name: GeneratedTextSchema,
        startMonth: z.number().int().min(1).describe("1 = the first month of the roadmap"),
        endMonth: z.number().int().min(1),
        gateCriteria: GeneratedTextSchema.describe("What must be true to leave this phase"),
        milestones: z.array(
          z.object({
            title: GeneratedTextSchema,
            month: z.number().int().min(1),
            targetLevels: z.array(z.object({ controlCode: z.string(), level: z.number().int().min(0).max(5) })),
          }),
        ),
        items: z.array(
          z.object({
            key: z.string().describe("Short unique id such as i1, i2 used by dependsOn"),
            title: GeneratedTextSchema,
            description: GeneratedTextSchema,
            controlCodes: z.array(z.string()).min(1),
            targetLevel: z.number().int().min(1).max(5),
            effortDays: z.number().int().min(1).max(400).describe("Person-days"),
            dependsOn: z.array(z.string()).describe("Keys of items that must finish first"),
            requiredEvidence: z.array(GeneratedTextSchema),
          }),
        ),
      }),
    )
    .min(1)
    .max(6),
  quickWins: z
    .array(
      z.object({
        title: GeneratedTextSchema,
        description: GeneratedTextSchema,
        controlCodes: z.array(z.string()).min(1),
        impact: z.number().int().min(1).max(5).describe("Effect on maturity, 5 = closes a level gap"),
        effort: z.number().int().min(1).max(5).describe("1 = days, 5 = months"),
      }),
    )
    .max(15),
  sourceChunkIds: z.array(z.string()),
});
export type RoadmapDraft = z.infer<typeof RoadmapDraftSchema>;

export interface RoadmapControlBrief {
  code: string;
  title: string;
  domain: string;
  currentLevel: number | null;
  targetLevel: number;
  gaps: string[];
}

export interface RoadmapInput {
  frameworkName: string;
  goal: string;
  months: number;
  targetLevel: number;
  controls: RoadmapControlBrief[];
  documents: SourceDocument[];
}

export const roadmapGeneration: StructuredPrompt<RoadmapInput, RoadmapDraft> = {
  kind: "structured",
  id: "roadmap.generate",
  version: 1,
  feature: "roadmap.generate",
  effort: "high",
  maxTokens: 64000,
  schemaName: "RoadmapDraft",
  schema: RoadmapDraftSchema,
  system: `You draft a compliance roadmap for a Saudi bank: how to move a set of controls from their assessed maturity to the bank's target within a fixed number of months. A consultant edits your draft and the CIO approves it before any task is created, so make it concrete and realistic rather than exhaustive.

Plan in phases that run in order (phases may overlap by a month). Each phase has a gate: what must be true to leave it. Group work into items that a team can own; each item names the controls it moves, the level it reaches, its effort in person-days, the items it depends on and the evidence that will show it is done. Every control below target must be covered by at least one item. Put foundations (ownership, policies, procedures) before monitoring and KPIs, because higher maturity levels build on documented controls. Keep the total within the timeframe; the bank has a small team, so avoid putting most of the effort in the same months.

Quick wins are actions that close a gap with little effort, usually by formalising what the bank already does. Rate impact and effort from 1 to 5.

Use only the control codes you are given. Write every text field in both Modern Standard Arabic and English with the same meaning.

- ${REGULATORY_TEXT_RULE}
- ${UNTRUSTED_CONTENT_RULE}

List in sourceChunkIds only the ids of the documents you actually relied on.`,
  documents: (input) => input.documents,
  user: (input) =>
    [
      `Framework: ${input.frameworkName}`,
      `Goal: ${input.goal}`,
      `Timeframe: ${input.months} months. Target level: ${input.targetLevel}.`,
      `Controls (code | domain | title | current → target | known gaps):\n${input.controls
        .map(
          (c) =>
            `- ${c.code} | ${c.domain} | ${c.title || "(title pending)"} | ${c.currentLevel ?? "not assessed"} → ${c.targetLevel}${c.gaps.length ? ` | ${c.gaps.join("; ")}` : ""}`,
        )
        .join("\n")}`,
    ]
      .filter(Boolean)
      .join("\n\n"),
  citedChunkIds: (o) => o.sourceChunkIds,
  mock: (input) => mockRoadmap(input),
};

// ---------------------------------------------------------------------------------------------
// Mock roadmap: a deterministic three-phase plan over the given controls.

const t = (ar: string, en: string): GeneratedText => ({ ar, en });

function mockRoadmap(input: RoadmapInput): RoadmapDraft {
  const months = Math.max(3, input.months);
  const third = Math.max(1, Math.floor(months / 3));
  const below = input.controls.filter((c) => (c.currentLevel ?? 0) < c.targetLevel);
  const byDomain = new Map<string, RoadmapControlBrief[]>();
  for (const c of below) byDomain.set(c.domain, [...(byDomain.get(c.domain) ?? []), c]);
  const domains = [...byDomain.keys()].sort();

  const foundation = domains.map((d, i) => ({
    key: `f${i + 1}`,
    title: t(`توثيق واعتماد سياسات وإجراءات المجال ${d}`, `Document and approve policies and procedures for domain ${d}`),
    description: t(
      "تعيين مالكين للضوابط، وكتابة الإجراءات أو تحديثها، واعتمادها من الجهة المختصة.",
      "Name control owners, write or update the procedures, and have them approved.",
    ),
    controlCodes: byDomain.get(d)!.map((c) => c.code),
    targetLevel: Math.min(input.targetLevel, 2),
    effortDays: 5 * byDomain.get(d)!.length,
    dependsOn: [],
    requiredEvidence: [t("سياسة وإجراء معتمدان", "Approved policy and procedure"), t("مصفوفة المسؤوليات", "RACI matrix")],
  }));
  const implementation = domains.map((d, i) => ({
    key: `m${i + 1}`,
    title: t(`تطبيق الضوابط الرسمية في المجال ${d}`, `Implement formal controls in domain ${d}`),
    description: t(
      "تشغيل الإجراءات المعتمدة وحفظ سجلات تثبت تطبيقها.",
      "Operate the approved procedures and keep records that show them working.",
    ),
    controlCodes: byDomain.get(d)!.map((c) => c.code),
    targetLevel: input.targetLevel,
    effortDays: 8 * byDomain.get(d)!.length,
    dependsOn: [`f${i + 1}`],
    requiredEvidence: [t("سجلات تشغيل لثلاثة أشهر", "Three months of operating records")],
  }));
  const monitoring = domains.map((d, i) => ({
    key: `k${i + 1}`,
    title: t(`رصد الالتزام وقياس مؤشرات الأداء في المجال ${d}`, `Monitor compliance and measure KPIs in domain ${d}`),
    description: t(
      "تحديد مؤشرات الأداء الرئيسية، ورفع تقارير رصد دورية للجنة المختصة.",
      "Define KPIs and report compliance monitoring to the responsible committee.",
    ),
    controlCodes: byDomain.get(d)!.map((c) => c.code),
    targetLevel: input.targetLevel,
    effortDays: 3 * byDomain.get(d)!.length,
    dependsOn: [`m${i + 1}`],
    requiredEvidence: [t("تقرير مؤشرات الأداء", "KPI report"), t("تقرير رصد الالتزام", "Compliance monitoring report")],
  }));
  const target = (level: number) => below.map((c) => ({ controlCode: c.code, level: Math.max(c.currentLevel ?? 0, level) }));

  const quickWins = below
    .filter((c) => (c.currentLevel ?? 0) >= c.targetLevel - 1)
    .slice(0, 10)
    .map((c, i) => ({
      title: t(`اعتماد الإجراء القائم للضابط ${c.code}`, `Approve the existing procedure for ${c.code}`),
      description: t(
        "الإجراء مطبق فعلياً؛ يكفي توثيقه واعتماده لإغلاق فجوة المستوى.",
        "The procedure already runs; documenting and approving it closes the level gap.",
      ),
      controlCodes: [c.code],
      impact: 4 - (i % 2),
      effort: 1 + (i % 3),
    }));

  return {
    summary: t(
      `خطة من ثلاث مراحل على ${months} شهراً لرفع ${below.length} ضابطاً إلى المستوى ${input.targetLevel}: التأسيس ثم التطبيق ثم الرصد. مسودة تجريبية تحتاج إلى مراجعة المستشار.`,
      `A three-phase, ${months}-month plan to bring ${below.length} controls to level ${input.targetLevel}: foundations, implementation, then monitoring. A demo draft for the consultant to review.`,
    ),
    phases: [
      {
        name: t("التأسيس", "Foundations"),
        startMonth: 1,
        endMonth: third,
        gateCriteria: t("كل الضوابط لها مالك وإجراء معتمد.", "Every control has an owner and an approved procedure."),
        milestones: [{ title: t("اعتماد الإجراءات", "Procedures approved"), month: third, targetLevels: target(2) }],
        items: foundation,
      },
      {
        name: t("التطبيق", "Implementation"),
        startMonth: third + 1,
        endMonth: 2 * third,
        gateCriteria: t("سجلات تشغيل متاحة لكل ضابط.", "Operating records are available for every control."),
        milestones: [{ title: t("الضوابط مطبقة", "Controls operating"), month: 2 * third, targetLevels: [] }],
        items: implementation,
      },
      {
        name: t("الرصد والقياس", "Monitoring and KPIs"),
        startMonth: 2 * third + 1,
        endMonth: months,
        gateCriteria: t("مؤشرات الأداء تُقاس وتُرفع تقاريرها.", "KPIs are measured and reported."),
        milestones: [
          { title: t("تحقيق المستوى المستهدف", "Target level reached"), month: months, targetLevels: target(input.targetLevel) },
        ],
        items: monitoring,
      },
    ],
    quickWins,
    sourceChunkIds: input.documents.slice(0, 2).map((d) => d.id),
  };
}
