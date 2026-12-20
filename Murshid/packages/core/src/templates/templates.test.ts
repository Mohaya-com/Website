import { docxXml } from "@murshid/integrations";
import { describe, expect, it } from "vitest";
import { PLACEHOLDER_LABELS, TEMPLATE_LIBRARY, TEMPLATE_NOTE } from "./library";
import {
  applySectionNotes,
  cleanValues,
  diffSections,
  extractPlaceholders,
  resolveBody,
  resolveText,
  TemplateBodySchema,
  type TemplateBody,
} from "./placeholders";
import { documentHtml, documentSpec, renderDocument, type RenderInput } from "./render";
import { composeContent } from "./service";

const body: TemplateBody = {
  sections: [
    {
      key: "purpose",
      heading: { ar: "الغرض", en: "Purpose" },
      body: { ar: "يحدد {{organisation_name}} عبر {{ it_department }} كذا.", en: "{{organisation_name}} via {{it_department}}." },
    },
    {
      key: "matrix",
      heading: { ar: "المصفوفة", en: "Matrix" },
      body: { ar: "", en: "" },
      table: { headers: [{ ar: "{{service_desk}}", en: "{{service_desk}}" }], rows: [[{ ar: "م", en: "R" }]] },
    },
  ],
};

describe("placeholders", () => {
  it("lists every placeholder once, in order of first use, including table cells", () => {
    expect(extractPlaceholders(body)).toEqual(["organisation_name", "it_department", "service_desk"]);
  });

  it("resolves values per language and keeps missing ones visible", () => {
    const values = { organisation_name: { ar: "بنك العرض", en: "Demo Bank" }, it_department: { ar: "إدارة التقنية", en: "" } };
    const { content, missing } = resolveBody(body, values);
    expect(content.sections[0]!.body.ar).toBe("يحدد بنك العرض عبر إدارة التقنية كذا.");
    expect(content.sections[0]!.body.en).toBe("Demo Bank via [[it_department]].");
    expect(content.sections[1]!.table!.headers[0]!.ar).toBe("[[service_desk]]");
    // it_department is missing in English only; still reported.
    expect(missing).toEqual(["it_department", "service_desk"]);
  });

  it("treats blank values as missing and leaves text without placeholders unchanged", () => {
    const missing = new Set<string>();
    expect(resolveText("{{x}} and {{y}}", { x: { ar: "  ", en: "X" } }, "ar", missing)).toBe("[[x]] and [[y]]");
    expect([...missing]).toEqual(["x", "y"]);
    expect(resolveText("plain", {}, "en")).toBe("plain");
  });

  it("keeps only the body's placeholders when cleaning values", () => {
    const cleaned = cleanValues(body, {
      organisation_name: { ar: " بنك ", en: " Bank " },
      stray: { ar: "x", en: "x" },
      service_desk: { ar: "", en: "" },
    });
    expect(cleaned).toEqual({ organisation_name: { ar: "بنك", en: "Bank" } });
  });

  it("appends tailoring notes to their sections and ignores unknown sections", () => {
    const out = applySectionNotes(body, [
      { sectionKey: "purpose", text: { ar: "فقرة إضافية", en: "Extra paragraph" } },
      { sectionKey: "nope", text: { ar: "x", en: "x" } },
    ]);
    expect(out.sections[0]!.body.en.split("\n")).toEqual(["{{organisation_name}} via {{it_department}}.", "Extra paragraph"]);
    expect(out.sections[1]).toEqual(body.sections[1]);
  });

  it("composes a version from template body, notes and values", () => {
    const { content, missing } = composeContent(body, {
      placeholders: { organisation_name: { ar: "بنك العرض", en: "Demo Bank" }, it_department: { ar: "التقنية", en: "IT" }, service_desk: { ar: "المكتب", en: "Desk" } },
      notes: [{ sectionKey: "purpose", text: { ar: "تعمل {{organisation_name}} على مدار الساعة.", en: "{{organisation_name}} runs 24/7." } }],
    });
    expect(missing).toEqual([]);
    expect(content.sections[0]!.body.en).toBe("Demo Bank via IT.\nDemo Bank runs 24/7.");
  });

  it("reports which sections changed between versions", () => {
    const next: TemplateBody = {
      sections: [
        { ...body.sections[0]!, body: { ar: "نص جديد", en: "New text" } },
        { key: "added", heading: { ar: "جديد", en: "New" }, body: { ar: "x", en: "x" } },
      ],
    };
    expect(diffSections(body, next).map((c) => `${c.key}:${c.change}`)).toEqual(["purpose:changed", "added:added", "matrix:removed"]);
    expect(diffSections(body, body)).toEqual([]);
  });
});

describe("template library", () => {
  it("covers every kind, parses, and labels every placeholder", () => {
    expect(new Set(TEMPLATE_LIBRARY.map((t) => t.kind))).toEqual(new Set(["policy", "procedure", "raci", "committee_charter", "kpi_sheet"]));
    for (const t of TEMPLATE_LIBRARY) {
      const parsed = TemplateBodySchema.parse(t.body);
      for (const p of extractPlaceholders(parsed)) expect(PLACEHOLDER_LABELS[p], `${t.key}: ${p}`).toBeDefined();
      for (const s of parsed.sections) {
        // Both languages carry the same placeholders, so a value never shows in one language only.
        const ar = [...`${s.body.ar}${s.heading.ar}`.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]).sort();
        const en = [...`${s.body.en}${s.heading.en}`.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]).sort();
        expect(ar, `${t.key}/${s.key}`).toEqual(en);
      }
    }
  });

  it("never presents itself as official text", () => {
    expect(TEMPLATE_NOTE.en).toMatch(/not official regulatory text/);
    for (const t of TEMPLATE_LIBRARY) expect(t.controlRefs.every((r) => /^SAMA-ITGF:\d+\.\d+(\.\d+)?$/.test(r))).toBe(true);
  });
});

const input = (lang: "ar" | "en"): RenderInput => {
  const lib = TEMPLATE_LIBRARY.find((t) => t.key === "incident-management-raci")!;
  return {
    lang,
    organisation: { ar: "بنك العرض", en: "Demo Bank" },
    ref: "DOC-0001",
    title: lib.title,
    kind: { ar: "مصفوفة مسؤوليات", en: "RACI matrix" },
    version: 2,
    status: { ar: "معتمدة", en: "Approved" },
    owner: "Sara",
    approvedBy: "Faisal",
    approvedAt: "2026-12-20",
    controlRefs: lib.controlRefs,
    content: resolveBody(lib.body, { organisation_name: { ar: "بنك العرض", en: "Demo Bank" } }).content,
    note: TEMPLATE_NOTE,
  };
};

describe("document rendering", () => {
  it("builds the same structure in both languages", () => {
    const ar = documentSpec(input("ar"));
    const en = documentSpec(input("en"));
    expect(ar.rtl).toBe(true);
    expect(en.rtl).toBe(false);
    expect(ar.sections.length).toBe(en.sections.length);
    expect(ar.sections.map((s) => s.table?.rows.length ?? 0)).toEqual(en.sections.map((s) => s.table?.rows.length ?? 0));
    expect(ar.meta.map(([k]) => k)).toEqual(["رقم الوثيقة", "النوع", "الإصدار", "الحالة", "المالك", "الاعتماد", "الضوابط ذات الصلة"]);
    expect(ar.footer).toContain("DOC-0001");
  });

  it("writes a right-to-left HTML page for Arabic and escapes text", () => {
    const html = documentHtml({ ...documentSpec(input("ar")), title: "<b>عنوان</b>" });
    expect(html).toContain('<html lang="ar" dir="rtl">');
    expect(html).toContain("&lt;b&gt;عنوان&lt;/b&gt;");
    expect(documentHtml(documentSpec(input("en")))).toContain('<html lang="en" dir="ltr">');
  });

  it("produces a Word file with right-to-left paragraphs and tables in Arabic", async () => {
    const ar = await renderDocument(input("ar"), "docx", undefined);
    const xml = await docxXml(ar!);
    expect(xml).toContain("<w:bidi/>");
    expect(xml).toContain("<w:rtl/>");
    expect(xml).toContain("<w:bidiVisual/>");
    expect(xml).toContain("مصفوفة المسؤوليات لإدارة الحوادث");
    const en = await docxXml((await renderDocument(input("en"), "docx", undefined))!);
    expect(en).not.toContain("<w:bidi/>");
    expect(en).toContain("Incident management RACI");
  });

  it("returns null for a PDF when no browser is configured", async () => {
    expect(await renderDocument(input("ar"), "pdf", undefined)).toBeNull();
  });
});
