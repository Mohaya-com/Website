import { describe, expect, it } from "vitest";
import { MockProvider } from "../providers/mock";
import { renumberCitations } from "../providers/openai-compatible";
import { firstSentence } from "./types";
import {
  advisorAnswer,
  assessmentQuestions,
  bestPractice,
  classifyByRules,
  documentClassification,
  chunkTagging,
  evidenceCoach,
  inspectionFindings,
  inspectionPlan,
  levelSuggestion,
  longestSharedRun,
  roadmapGeneration,
  regulatoryImpact,
  ruleTags,
  sectionSummary,
  taskHelp,
  templateTailoring,
  type LevelSuggestionInput,
  type TagCandidate,
} from "./index";

const docs = [
  { id: "c1", title: "Notes › 3.3.8", text: "Incidents are logged, classified and resolved within agreed targets. More detail follows." },
  { id: "c2", title: "Notes › 3.4.9", text: "Patches are tested before deployment to production systems." },
];

const control = {
  frameworkCode: "SAMA-ITGF",
  frameworkName: "IT Governance Framework",
  code: "3.3.8",
  title: "IT Incident Management",
  domain: "3.3",
};
const criteria = [
  { code: "L3-FORMAL-CONTROLS", level: 3, text: "Formal controls are defined and implemented." },
  { code: "L3-KPIS", level: 3, text: "Key performance indicators are defined and measured." },
];

describe("prompt mocks validate against their own schemas", () => {
  const mock = new MockProvider();

  it("assessment questions", async () => {
    const input = { control, criteria, levels: [0, 1, 2, 3, 4, 5], documents: docs };
    const out = assessmentQuestions.schema.parse(assessmentQuestions.mock(input));
    expect(out.questions.length).toBeGreaterThanOrEqual(3);
    expect(new Set(out.questions.map((q) => q.key)).size).toBe(out.questions.length);
    expect(out.sourceChunkIds.every((id) => docs.some((d) => d.id === id))).toBe(true);
    expect(assessmentQuestions.user(input)).toContain("L3-KPIS");
  });

  it("roadmap", () => {
    const out = roadmapGeneration.schema.parse(
      roadmapGeneration.mock({
        frameworkName: "ITGF",
        goal: "Level 3 everywhere",
        months: 12,
        targetLevel: 3,
        documents: docs,
        controls: [
          { code: "3.3.8", title: "", domain: "3.3", currentLevel: 2, targetLevel: 3, gaps: [] },
          { code: "3.4.9", title: "", domain: "3.4", currentLevel: 1, targetLevel: 3, gaps: [] },
          { code: "3.1.1", title: "", domain: "3.1", currentLevel: 3, targetLevel: 3, gaps: [] },
        ],
      }),
    );
    const items = out.phases.flatMap((p) => p.items);
    const covered = new Set(items.flatMap((i) => i.controlCodes));
    expect(covered).toEqual(new Set(["3.3.8", "3.4.9"]));
    const keys = new Set(items.map((i) => i.key));
    expect(items.flatMap((i) => i.dependsOn).every((k) => keys.has(k))).toBe(true);
    expect(out.phases.at(-1)?.endMonth).toBe(12);
    expect(out.quickWins.map((q) => q.controlCodes[0])).toEqual(["3.3.8"]);
  });

  it("advisor answers cite retrieved documents, or none when nothing was retrieved", async () => {
    const grounded = await mock.generate({
      system: advisorAnswer.system,
      messages: advisorAnswer.messages({ locale: "en", question: "How are incidents handled?", history: [], documents: docs }),
      documents: docs,
      effort: advisorAnswer.effort,
      mock: () => advisorAnswer.mock({ locale: "en", question: "How are incidents handled?", history: [], documents: docs }),
    });
    expect(grounded.citations).toEqual([
      { index: 0, quote: "Incidents are logged, classified and resolved within agreed targets." },
      { index: 1, quote: "Patches are tested before deployment to production systems." },
    ]);
    expect(grounded.text).toContain("[1]");

    const general = advisorAnswer.mock({ locale: "en", question: "ما عاصمة فرنسا؟", history: [], documents: [] });
    expect(general.citations).toEqual([]);
    expect(general.text).toMatch(/قاعدة المعرفة/);
  });

  it("best practice", () => {
    const out = bestPractice.mock({ locale: "ar", control: "SAMA-ITGF 3.3.8", documents: docs });
    expect(out.citations).toHaveLength(2);
    expect(out.text).toContain("الأدلة");
  });
});

describe("level suggestion mock", () => {
  const base: LevelSuggestionInput = {
    control,
    levels: [0, 1, 2, 3, 4, 5],
    criteria,
    targetLevel: 3,
    documents: [],
    answers: [],
  };
  const a = (level: number, answer: string, criterionCode: string | null = null) => ({
    question: `q${level}${criterionCode ?? ""}`,
    level,
    criterionCode,
    answer,
    note: null,
  });

  it("is cumulative: a gap at level 2 caps the level at 1 even when level 3 is met", () => {
    const out = levelSuggestion.mock({
      ...base,
      answers: [a(1, "yes"), a(2, "no"), a(3, "yes", "L3-FORMAL-CONTROLS"), a(3, "yes", "L3-KPIS")],
    });
    expect(levelSuggestion.schema.parse(out).suggestedLevel).toBe(1);
  });

  it("treats partial as not met and lists the next level's gaps", () => {
    const out = levelSuggestion.mock({
      ...base,
      answers: [a(1, "yes"), a(2, "yes"), a(3, "yes", "L3-FORMAL-CONTROLS"), a(3, "partial", "L3-KPIS")],
    });
    expect(out.suggestedLevel).toBe(2);
    expect(out.criteria.find((c) => c.code === "L3-KPIS")?.result).toBe("partial");
    expect(out.gaps.map((g) => g.criterionCode)).toEqual(["L3-KPIS"]);
  });

  it("reaches level 3 when every criterion is met", () => {
    const out = levelSuggestion.mock({
      ...base,
      answers: [a(1, "نعم"), a(2, "yes"), a(3, "yes", "L3-FORMAL-CONTROLS"), a(3, "yes", "L3-KPIS")],
    });
    expect(out.suggestedLevel).toBe(3);
    expect(out.gaps).toEqual([]);
  });
});

describe("knowledge prompts", () => {
  const candidates: TagCandidate[] = [
    { key: "SAMA-ITGF:3.3.8", frameworkCode: "SAMA-ITGF", code: "3.3.8", title: "IT Incident Management" },
    { key: "SAMA-ITGF:3.3.1", frameworkCode: "SAMA-ITGF", code: "3.3.1", title: "" },
    { key: "SAMA-ITGF:3.4.9", frameworkCode: "SAMA-ITGF", code: "3.4.9", title: "Patch Management" },
  ];

  it("tags by clause number without confusing 3.3.1 with 3.3.10", () => {
    expect(ruleTags({ heading: "3.3.10 Something", sectionPath: [], text: "See 3.3.8.", candidates })).toEqual([
      "SAMA-ITGF:3.3.8",
    ]);
  });

  it("tags by control title words, in any case", () => {
    expect(
      ruleTags({ heading: null, sectionPath: [], text: "Our patch MANAGEMENT standard requires testing.", candidates }),
    ).toEqual(["SAMA-ITGF:3.4.9"]);
    expect(chunkTagging.mock({ heading: null, sectionPath: [], text: "Unrelated.", candidates })).toEqual({
      controlKeys: [],
    });
  });

  it("measures verbatim reuse in summaries", () => {
    const original = "The bank shall maintain an inventory of all information assets and review it at least annually.";
    expect(longestSharedRun("Keep an up-to-date asset list, reviewed every year.", original)).toBeLessThan(4);
    expect(longestSharedRun(`In short: ${original}`, original)).toBe(16);
    const mock = sectionSummary.mock({
      sourceTitle: "Licensed standard",
      heading: "Asset inventory",
      sectionPath: ["5", "5.1"],
      text: original,
      language: "en",
    });
    expect(longestSharedRun(mock.summary, original)).toBeLessThan(12);
  });
});

describe("renumberCitations (OpenAI-compatible providers)", () => {
  it("maps [n] markers to sequential citation numbers and drops unknown ones", () => {
    const out = renumberCitations("A [2]. B [1][2]. C [9].", 2);
    expect(out.citations.map((c) => c.index)).toEqual([1, 0]);
    expect(out.text).toBe("A [1]. B [2][1]. C.");
  });
});

describe("firstSentence (mock quotes)", () => {
  it("takes the first sentence when it is short enough", () => {
    expect(firstSentence("Incidents are logged in one tool. Then they are classified.")).toBe("Incidents are logged in one tool.");
  });

  it("cuts a long sentence at a word boundary and stays a verbatim substring", () => {
    const text = `${"كلمة ".repeat(60)}نهاية.`;
    const quote = firstSentence(text);
    expect(quote.length).toBeLessThanOrEqual(200);
    expect(text.startsWith(quote)).toBe(true);
    expect(quote.endsWith("كلمة")).toBe(true);
  });
});

describe("evidence and task prompts", () => {
  const evidence = {
    title: "Incident procedure",
    kind: "file",
    fileName: "procedure.pdf",
    periodStart: "2026-01-01",
    periodEnd: "2026-12-31",
    validUntil: "2027-12-31",
    excerpt: "",
  };

  it("coaches readable evidence against its criteria", () => {
    const out = evidenceCoach.schema.parse(
      evidenceCoach.mock({
        control,
        requirement: { ar: "إجراء معتمد", en: "Approved procedure" },
        criteria,
        today: "2026-12-19",
        evidence: {
          ...evidence,
          excerpt: "Incident procedure, version 2.1, owner: IT Operations. Approved by the CIO on 3 March 2026. Formal controls are defined and implemented for every incident.",
        },
      }),
    );
    expect(out.verdict).toBe("likely_sufficient");
    expect(out.criteria.map((c) => [c.code, c.status])).toEqual([
      ["L3-FORMAL-CONTROLS", "covered"],
      // "defined" is shared, but nothing about indicators or measurement.
      ["L3-KPIS", "partial"],
    ]);
    expect(out.findings.every((f) => f.severity === "info")).toBe(true);
  });

  it("flags unreadable and unapproved evidence", () => {
    const blank = evidenceCoach.schema.parse(evidenceCoach.mock({ control, requirement: null, criteria, today: "2026-12-19", evidence }));
    expect(blank.verdict).toBe("insufficient");
    expect(blank.findings[0]!.severity).toBe("problem");
    const draft = evidenceCoach.schema.parse(
      evidenceCoach.mock({ control, requirement: null, criteria, today: "2026-12-19", evidence: { ...evidence, excerpt: "Draft notes from 2019 about incidents." } }),
    );
    expect(draft.verdict).toBe("needs_work");
    expect(draft.suggestions.length).toBeGreaterThan(0);
    expect(evidenceCoach.user({ control, requirement: null, criteria, today: "2026-12-19", evidence })).toContain("(no text could be extracted)");
  });

  it("task help cites only the documents it was given", () => {
    const input = {
      control,
      task: { ar: "توثيق الإجراء", en: "Document the procedure" },
      description: null,
      requiredEvidence: [{ ar: "إجراء معتمد", en: "Approved procedure" }],
      criteria,
      targetLevel: 3,
      question: null,
      documents: docs,
    };
    const out = taskHelp.schema.parse(taskHelp.mock(input));
    expect(out.sourceChunkIds).toEqual(["c1"]);
    expect(out.steps.length).toBeGreaterThanOrEqual(2);
    expect(out.example?.en).toContain("Incidents are logged");
    expect(taskHelp.schema.parse(taskHelp.mock({ ...input, documents: [] })).example).toBeNull();
  });
});

describe("studio prompts (Phase 5)", () => {
  const t = (ar: string, en: string) => ({ ar, en });

  it("tailoring fills every labelled placeholder and keeps the regulatory text rule", () => {
    const input = {
      template: { title: "IT incident management procedure", kind: "procedure", sections: [{ key: "scope", heading: "Scope" }, { key: "roles", heading: "Roles" }] },
      placeholders: [
        { name: "organisation_name", label: "Organisation" },
        { name: "service_desk", label: "Service desk" },
        { name: "p1_response", label: "P1 response" },
        { name: "effective_date", label: "Effective date" },
        { name: "made_up", label: "Unknown" },
      ],
      organisation: {
        name: t("البنك التجريبي", "Demo Bank"),
        members: 42,
        departments: ["IT Operations"],
        groups: [{ code: "AG-SD-L1", name: t("مكتب الخدمة", "Service desk L1") }],
        p1Targets: { response: "15 minutes", resolution: "4 hours" },
      },
      effectiveDate: "2027-04-01",
      documents: [],
    };
    const out = templateTailoring.schema.parse(templateTailoring.mock(input));
    const values = Object.fromEntries(out.values.map((v) => [v.name, v.value]));
    expect(values.organisation_name).toEqual(t("البنك التجريبي", "Demo Bank"));
    expect(values.service_desk?.en).toContain("Service desk L1");
    expect(values.p1_response?.en).toBe("15 minutes");
    // Arabic text gets the date in words; a hyphenated date would read back to front there.
    expect(values.effective_date).toEqual(t("1 أبريل 2027", "2027-04-01"));
    expect(values.made_up).toBeUndefined();
    expect(out.summary.en).toContain("made_up");
    expect(templateTailoring.system).toContain("not regulatory text");
  });

  it("the inspector asks only about the controls it was given", () => {
    const controls = [
      { code: "3.3.8", title: "IT Incident Management", level: 2, target: 3, criteria: [{ key: "L3-KPIS", text: "KPIs", met: false }], openTasks: 1 },
      { code: "3.3.9", title: "", level: null, target: 3, criteria: [], openTasks: 0 },
    ];
    const plan = inspectionPlan.schema.parse(inspectionPlan.mock({ frameworkName: "ITGF", scope: "3.3", controls, documents: [] }));
    expect(new Set(plan.items.map((i) => i.controlCode))).toEqual(new Set(["3.3.8", "3.3.9"]));
    expect(plan.items.find((i) => i.kind === "evidence_request")?.criterionKey).toBe("L3-KPIS");
    expect(plan.opening.en).toContain("does not represent SAMA");
    const findings = inspectionFindings.schema.parse(
      inspectionFindings.mock({
        scope: "3.3",
        readiness: 0.42,
        rating: "not_ready",
        gaps: [{ ref: "G1", controlCode: "3.3.8", severity: "high", issue: "No evidence", criterionKey: "L3-KPIS" }],
      }),
    );
    expect(findings.gaps.map((g) => g.ref)).toEqual(["G1"]);
    expect(findings.summary.en).toContain("42%");
  });

  it("regulatory impact proposes only given controls that match the update's topic", () => {
    const out = regulatoryImpact.schema.parse(
      regulatoryImpact.mock({
        update: { issuer: "SAMA", reference: "DEMO-1", title: t("تعميم تجريبي", "Demo circular on patching"), summary: t("ملخص", "Critical patches must be deployed faster."), effectiveOn: "2027-06-30" },
        controls: [
          { ref: "SAMA-ITGF:3.3.8", code: "3.3.8", title: "IT Incident Management", domain: "IT Operations Management" },
          { ref: "SAMA-ITGF:3.4.9", code: "3.4.9", title: "Patch Management", domain: "System Change Management" },
        ],
        documents: [],
      }),
    );
    expect(out.impacts.map((i) => i.controlRef)).toEqual(["SAMA-ITGF:3.4.9"]);
    expect(out.impacts[0]!.tasks.length).toBeGreaterThan(0);

    // A topic whose controls have no confirmed title falls back to its domain; a passing mention
    // of a committee doesn't make a backup circular a governance one.
    const backup = regulatoryImpact.schema.parse(
      regulatoryImpact.mock({
        update: { issuer: "Fictional", reference: null, title: t("تعميم افتراضي", "Backup restoration testing"), summary: t("ملخص", "Test restoring backups quarterly and report to the IT Steering Committee."), effectiveOn: null },
        controls: [
          { ref: "SAMA-ITGF:3.1.1", code: "3.1.1", title: "", domain: "Information Technology Governance and Leadership" },
          { ref: "SAMA-ITGF:3.3.1", code: "3.3.1", title: "", domain: "IT Operations Management" },
        ],
        documents: [],
      }),
    );
    expect(backup.impacts.map((i) => i.controlRef)).toEqual(["SAMA-ITGF:3.3.1"]);
    expect(regulatoryImpact.system).toContain("Use only the control references you are given");
  });
});

describe("setup document classification", () => {
  const controls = [
    { code: "3.3.1", title: "", titleAr: "", domain: "3.3" },
    { code: "3.3.8", title: "IT Incident Management", titleAr: "", domain: "3.3" },
    { code: "3.3.10", title: "", titleAr: "", domain: "3.3" },
    { code: "3.4.9", title: "Patch Management", titleAr: "", domain: "3.4" },
  ];
  const documentTypes = [
    { key: "policy", en: "Policy", ar: "سياسة" },
    { key: "procedure", en: "Procedure", ar: "إجراء" },
    { key: "approval-record", en: "Approval record", ar: "محضر اعتماد" },
  ];

  it("reads the control code and type from the file name", () => {
    const out = classifyByRules({ fileName: "ITGF_3-3-10 Procedure v2.pdf", excerpt: "", controls, documentTypes });
    expect(out).toMatchObject({ controlCode: "3.3.10", documentType: "procedure", confidence: "high" });
  });

  it("falls back to the text and the control titles", () => {
    const out = classifyByRules({
      fileName: "scan-0042.pdf",
      excerpt: "This policy sets how incidents are logged. The policy is reviewed yearly.",
      controls,
      documentTypes,
    });
    expect(out).toMatchObject({ controlCode: "3.3.8", documentType: "policy", confidence: "medium" });
  });

  it("answers null when nothing points anywhere, and stays within the given types", () => {
    const out = classifyByRules({ fileName: "notes.txt", excerpt: "KPI dashboard for the quarter.", controls, documentTypes });
    expect(out.controlCode).toBeNull();
    expect(out.documentType).toBeNull();
    expect(out.confidence).toBe("low");
    expect(out.reason.ar).toBeTruthy();
  });

  it("matches the mock provider", async () => {
    const input = { fileName: "سياسة 3.4.9.docx", excerpt: "", controls, documentTypes };
    const run = await new MockProvider().generateStructured({
      system: documentClassification.system,
      user: documentClassification.user(input),
      documents: [],
      schema: documentClassification.schema,
      schemaName: documentClassification.schemaName,
      effort: "low",
      mock: () => documentClassification.mock(input),
    });
    expect(run.data).toMatchObject({ controlCode: "3.4.9", documentType: "policy" });
  });
});
