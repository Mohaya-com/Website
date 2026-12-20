import { readWorkbook, workbookDirections } from "@murshid/integrations";
import { describe, expect, it } from "vitest";
import type { BoardDashboard } from "./dashboard";
import { boardReportModel, type BoardReportData } from "./board-report";
import { reportHtml, reportWorkbook } from "./model";
import { samaReportModel, type SamaReportData } from "./sama-report";

const agg = (level: number | null, target = 3, atTarget = 0.5, assessed = 2, total = 2) => ({ level, target, atTarget, assessed, total });
const lt = (ar: string, en: string) => ({ ar, en });

const sama: SamaReportData = {
  asOf: "2027-03-15",
  generatedAt: "2027-03-15T09:30:00.000Z",
  preparedBy: "Noura Al-Example",
  tenant: lt("البنك التجريبي", "Demo Bank"),
  framework: { id: "00000000-0000-4000-8000-000000000001", code: "SAMA-ITGF", version: "1.0", name: lt("إطار حوكمة تقنية المعلومات", "IT Governance Framework") },
  overall: agg(2.1),
  plan: { roadmapId: "r", start: "2026-12-20", deadline: "2027-08-31", planned: [], actual: [], plannedToday: 2.3, status: "behind" },
  domains: [
    { code: "3.3", title: lt("", "IT Operations Management"), titleStatus: "pending", aggregate: agg(2) },
    { code: "3.4", title: lt("", ""), titleStatus: "pending", aggregate: agg(null, 3, 0, 0, 3) },
  ],
  controls: [
    {
      code: "3.3.8",
      domainCode: "3.3",
      title: lt("", "IT Incident Management"),
      titleStatus: "working",
      level: 2,
      assessedLevel: 2,
      evidenceBackedLevel: 1,
      target: 3,
      gap: 1,
      owner: "Fahad Example",
      department: lt("إدارة العمليات", "Operations"),
      evidenceApproved: 3,
      evidenceAwaiting: 1,
      openTasks: 4,
      overdueTasks: 1,
    },
    {
      code: "3.4.1",
      domainCode: "3.4",
      title: lt("", ""),
      titleStatus: "pending",
      level: null,
      assessedLevel: null,
      evidenceBackedLevel: null,
      target: 3,
      gap: null,
      owner: null,
      department: null,
      evidenceApproved: 0,
      evidenceAwaiting: 0,
      openTasks: 0,
      overdueTasks: 0,
    },
  ],
  overdue: Array.from({ length: 45 }, (_, i) => ({ ref: `T-${String(i + 1).padStart(4, "0")}`, title: lt("مهمة", "Task"), controlCode: "3.3.8", owner: null, dueDate: "2027-03-01", daysLate: 14 })),
  evidence: { approved: 3, awaiting: 1, expiringSoon: 0 },
  inspection: { ref: "INS-0001", readiness: 0.62, rating: "partially_ready", scoredAt: "2027-03-10" },
  sla: { stopped: 40, met: 37, breached: 3, compliance: 92.5, openBreached: 1 },
  kpis: [{ code: "inc_p1_resolution", name: lt("حل حوادث الأولوية الأولى", "P1 resolution"), unit: "percent", target: 95, value: 92.5, status: "warning", controls: ["3.3.8"] }],
};

describe("SAMA report model", () => {
  it("has the same sections in Arabic and English", () => {
    const ar = samaReportModel(sama, "ar");
    const en = samaReportModel(sama, "en");
    const keys = ["summary", "domains", "controls", "overdue", "evidence", "itsm"];
    expect(ar.sections.map((s) => s.key)).toEqual(keys);
    expect(en.sections.map((s) => s.key)).toEqual(keys);
    for (const [i, s] of ar.sections.entries()) expect(s.table?.columns.length).toBe(en.sections[i]!.table?.columns.length);
    expect(ar.sections[2]!.table!.columns.map((c) => c.header).slice(0, 3)).toEqual(["الرمز", "الضابط", "حالة العنوان"]);
    expect(en.sections[2]!.table!.columns.map((c) => c.header).slice(0, 3)).toEqual(["Code", "Control", "Title status"]);
  });

  it("never passes a pending title off as text, and says titles aren't official", () => {
    const ar = samaReportModel(sama, "ar");
    const rows = ar.sections[2]!.table!.rows;
    expect(rows[0]).toMatchObject({ code: "3.3.8", title: "IT Incident Management", titleStatus: "صياغة عمل", gap: 1 });
    expect(rows[1]).toMatchObject({ code: "3.4.1", title: "(العنوان الرسمي لم يُعتمد بعد)", titleStatus: "بانتظار النص الرسمي", level: null });
    expect(ar.notes.join(" ")).toContain("ليست نصًا رسميًا");
    expect(samaReportModel(sama, "en").notes.join(" ")).toContain("not official text");
  });

  it("summarises maturity, plan and the latest inspection", () => {
    const facts = Object.fromEntries(samaReportModel(sama, "en").sections[0]!.facts!);
    expect(facts).toMatchObject({
      "Current maturity": "2.1",
      Target: "3",
      "Controls at target": "50%",
      "Controls assessed": "2 / 2",
      "Planned for today": "2.3",
      "Plan status": "Behind plan",
      "Latest mock inspection": "INS-0001 · 62% · Partially ready",
    });
  });

  it("builds a right-to-left Arabic workbook with every row, and a left-to-right English one", async () => {
    const created = new Date("2027-03-15T09:30:00Z");
    const ar = await reportWorkbook(samaReportModel(sama, "ar"), created);
    expect(await workbookDirections(ar)).toEqual({ الغلاف: true, المجالات: true, الضوابط: true, المتأخرة: true, المؤشرات: true });
    const sheets = await readWorkbook(ar);
    expect(sheets["المتأخرة"]).toHaveLength(46);
    expect(sheets["الضوابط"]![1]!.slice(0, 2)).toEqual(["3.3.8", "IT Incident Management"]);
    expect(sheets["الغلاف"]![0]).toEqual(["تقرير الامتثال والجاهزية", "إطار حوكمة تقنية المعلومات (SAMA-ITGF 1.0)"]);
    const en = await reportWorkbook(samaReportModel(sama, "en"), created);
    expect(Object.values(await workbookDirections(en)).every((rtl) => !rtl)).toBe(true);
  });

  it("prints Arabic HTML right to left and limits long tables in the PDF", () => {
    const html = reportHtml(samaReportModel(sama, "ar"));
    expect(html).toMatch(/^<!DOCTYPE html><html lang="ar" dir="rtl">/);
    expect(html).toContain(`<section data-key="overdue">`);
    expect(html.match(/<td dir="ltr">T-00/g)).toHaveLength(40);
    expect(html).toContain("يعرض التقرير أول 40 صفًا من 45");
    expect(html).not.toMatch(/<script|src=|href=/);
    expect(reportHtml(samaReportModel(sama, "en"))).toMatch(/^<!DOCTYPE html><html lang="en" dir="ltr">/);
  });
});

describe("board report model", () => {
  const dashboard: BoardDashboard = {
    asOf: "2027-03-15",
    month: "2027-03",
    frameworks: [{ id: "f", code: "SAMA-ITGF", name: sama.framework.name, overall: agg(2.1), domains: [{ id: "d", code: "3.3", title: lt("", "IT Operations Management"), aggregate: agg(2) }], plan: null }],
    departments: [{ id: "dep", name: lt("إدارة العمليات", "Operations"), aggregate: agg(2), openTasks: 12, overdueTasks: 2 }],
    people: [],
    tasks: { open: 120, overdue: 9, dueToDate: 60, doneOfDue: 51, trend: { open: [], overdue: [], done: [{ day: "2027-03-14", value: 3 }, { day: "2027-03-15", value: 2 }] } },
    itsm: { incidentsOpen: 7, slaBreachedOpen: 1, evidenceAwaiting: 4, sla: sama.sla, kpis: null },
  };
  const data: BoardReportData = {
    generatedAt: sama.generatedAt,
    preparedBy: "Noura Al-Example",
    tenant: sama.tenant,
    dashboard,
    topOverdue: [],
    inspections: [{ ref: "INS-0001", frameworkCode: "SAMA-ITGF", readiness: 0.62, rating: "partially_ready", scoredAt: "2027-03-10" }],
    regulatory: [{ ref: "REG-0001", title: lt("تعميم تجريبي", "Demo circular"), issuer: "SAMA", status: "in_review", effectiveOn: "2027-06-30" }],
  };

  it("has one maturity section per framework, then delivery, departments, ITSM, inspections and regulatory", () => {
    const m = boardReportModel(data, "ar");
    expect(m.sections.map((s) => s.key)).toEqual(["framework-SAMA-ITGF", "delivery", "departments", "itsm", "inspections", "regulatory"]);
    expect(Object.fromEntries(m.sections[0]!.facts!)["حالة الخطة"]).toBe("لا توجد خطة معتمدة");
    expect(Object.fromEntries(m.sections[1]!.facts!)["المنجزة في آخر 30 يومًا"]).toBe("5");
    expect(m.sections[3]!.table).toBeUndefined();
    expect(m.sections[5]!.table!.rows[0]).toMatchObject({ ref: "REG-0001", status: "قيد الاعتماد" });
  });

  it("builds workbooks in both languages", async () => {
    const ar = await workbookDirections(await reportWorkbook(boardReportModel(data, "ar"), new Date("2027-03-15T09:30:00Z")));
    expect(Object.keys(ar)).toEqual(["الغلاف", "الأكثر تأخرًا", "الإدارات", "التفتيش", "المستجدات"]);
    expect(Object.values(ar).every(Boolean)).toBe(true);
    const en = await readWorkbook(await reportWorkbook(boardReportModel(data, "en"), new Date("2027-03-15T09:30:00Z")));
    expect(Object.keys(en)).toEqual(["Cover", "Most overdue", "Departments", "Inspections", "Regulatory"]);
  });
});
