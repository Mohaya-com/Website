import { crc32 } from "node:zlib";
import { describe, expect, it } from "vitest";
import { chunkBlocks, SECTION_SEPARATOR } from "./chunk";
import { headingLevel, htmlBlocks, kindOf, parseDocument, textBlocks } from "./parse";

/** A one-font PDF with one text line per entry, one page per array. */
function makePdf(pages: string[][]): Uint8Array {
  const objects: string[] = [];
  const pageIds = pages.map((_, i) => 4 + i * 2);
  objects[1] = "<< /Type /Catalog /Pages 2 0 R >>";
  objects[2] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pages.length} >>`;
  objects[3] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>";
  pages.forEach((lines, i) => {
    const stream = `BT /F1 11 Tf 14 TL 50 760 Td ${lines.map((l) => `(${l.replace(/[()\\]/g, "\\$&")}) Tj T*`).join(" ")} ET`;
    objects[4 + i * 2] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + i * 2} 0 R >>`;
    objects[5 + i * 2] = `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`;
  });
  let out = "%PDF-1.4\n";
  const offsets: number[] = [];
  for (let id = 1; id < objects.length; id++) {
    offsets[id] = out.length;
    out += `${id} 0 obj\n${objects[id]}\nendobj\n`;
  }
  const xref = out.length;
  out += `xref\n0 ${objects.length}\n0000000000 65535 f \n`;
  for (let id = 1; id < objects.length; id++) out += `${String(offsets[id]).padStart(10, "0")} 00000 n \n`;
  out += `trailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(out);
}

/** A minimal DOCX (stored zip) with one paragraph per entry. */
function makeDocx(paragraphs: string[]): Uint8Array {
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  const files: Record<string, string> = {
    "[Content_Types].xml":
      '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
    "_rels/.rels":
      '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
    "word/document.xml": `<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${paragraphs
      .map((p) => `<w:p><w:r><w:t xml:space="preserve">${esc(p)}</w:t></w:r></w:p>`)
      .join("")}</w:body></w:document>`,
  };
  const parts: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const [name, content] of Object.entries(files)) {
    const data = Buffer.from(content, "utf8");
    const nameBuf = Buffer.from(name, "utf8");
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    parts.push(local, nameBuf, data);
    const dir = Buffer.alloc(46);
    dir.writeUInt32LE(0x02014b50, 0);
    dir.writeUInt16LE(20, 4);
    dir.writeUInt16LE(20, 6);
    dir.writeUInt32LE(crc, 16);
    dir.writeUInt32LE(data.length, 20);
    dir.writeUInt32LE(data.length, 24);
    dir.writeUInt16LE(nameBuf.length, 28);
    dir.writeUInt32LE(offset, 42);
    central.push(dir, nameBuf);
    offset += 30 + nameBuf.length + data.length;
  }
  const dirBuf = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 8);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(dirBuf.length, 12);
  end.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...parts, dirBuf, end]));
}

describe("heading detection", () => {
  it("recognises clause numbers, Arabic section words and markdown", () => {
    expect(headingLevel("3.3 IT Operations Management")).toBe(2);
    expect(headingLevel("3.3.8 IT Incident Management")).toBe(3);
    expect(headingLevel("٣٫٣٫٨ إدارة الحوادث")).toBe(3);
    expect(headingLevel("المادة الخامسة: النطاق")).toBe(1);
    expect(headingLevel("## Scope")).toBe(2);
    expect(headingLevel("1 Introduction")).toBe(1);
  });

  it("leaves numbered sentences and list items as body text", () => {
    expect(headingLevel("1. The bank shall define an incident management process.")).toBeNull();
    expect(headingLevel("3.3.8.1 Incidents should be classified by impact and urgency.")).toBeNull();
    expect(headingLevel("The bank shall define a process")).toBeNull();
  });
});

describe("chunking", () => {
  const blocks = textBlocks(
    [
      "3.3 IT Operations Management",
      "Operations keep services running.",
      "",
      "3.3.8 IT Incident Management",
      "Incidents are logged and classified.",
      "",
      "- Priority follows impact and urgency.",
      "3.3.9 Problem Management",
      "Problems are analysed for root cause.",
      "3.4 System Change Management",
      "Changes are approved before release.",
    ].join("\n"),
    null,
  );

  it("never mixes sections and keeps the section path", () => {
    const chunks = chunkBlocks(blocks);
    expect(chunks.map((c) => c.sectionPath.join(SECTION_SEPARATOR))).toEqual([
      "3.3 IT Operations Management",
      "3.3 IT Operations Management › 3.3.8 IT Incident Management",
      "3.3 IT Operations Management › 3.3.9 Problem Management",
      "3.4 System Change Management",
    ]);
    expect(chunks[1]!.content).toBe("Incidents are logged and classified.\n\n- Priority follows impact and urgency.");
    expect(chunks.map((c) => c.ordinal)).toEqual([0, 1, 2, 3]);
  });

  it("splits long sections into windows with a short overlap", () => {
    const para = (n: number) => `Clause ${n}. ${"The control is operated and recorded. ".repeat(12)}`;
    const long = textBlocks(["5 Long section", ...Array.from({ length: 12 }, (_, i) => `${para(i)}\n`)].join("\n"), 7);
    const chunks = chunkBlocks(long, { maxTokens: 300, overlapTokens: 150 });
    expect(chunks.length).toBeGreaterThan(2);
    expect(chunks.every((c) => c.tokenCount <= 300)).toBe(true);
    expect(chunks.every((c) => c.sectionPath[0] === "5 Long section" && c.pageStart === 7)).toBe(true);
    // The last paragraph of a window opens the next one.
    const lastOfFirst = chunks[0]!.content.split("\n\n").at(-1)!;
    expect(chunks[1]!.content.startsWith(lastOfFirst)).toBe(true);
  });

  it("detects Arabic chunks", () => {
    const chunks = chunkBlocks(textBlocks("٣٫٣٫٨ إدارة الحوادث\nتُسجَّل الحوادث وتُصنَّف حسب الأثر (SLA).", null));
    expect(chunks[0]!.language).toBe("ar");
    expect(chunks[0]!.heading).toBe("٣٫٣٫٨ إدارة الحوادث");
  });
});

describe("parsers", () => {
  it("reads PDF text per page with page numbers", async () => {
    const pdf = makePdf([
      ["3.3.8 IT Incident Management", "Incidents are logged and classified."],
      ["3.3.9 Problem Management", "Problems are analysed for root cause."],
    ]);
    const parsed = await parseDocument(pdf, "application/pdf", "notes.pdf");
    expect(parsed.pageCount).toBe(2);
    const chunks = chunkBlocks(parsed.blocks);
    expect(chunks.map((c) => [c.heading, c.pageStart])).toEqual([
      ["3.3.8 IT Incident Management", 1],
      ["3.3.9 Problem Management", 2],
    ]);
    expect(chunks[0]!.content).toContain("Incidents are logged");
  });

  it("reads DOCX paragraphs and numbered headings", async () => {
    const docx = makeDocx(["3.4.9 Patch Management", "Patches are tested before deployment.", "إدارة التحديثات تتم شهرياً."]);
    const parsed = await parseDocument(docx, "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "p.docx");
    expect(parsed.blocks).toEqual([
      { kind: "heading", level: 3, text: "3.4.9 Patch Management", page: null },
      { kind: "text", text: "Patches are tested before deployment.", page: null },
      { kind: "text", text: "إدارة التحديثات تتم شهرياً.", page: null },
    ]);
  });

  it("reads HTML headings and body, dropping navigation and scripts", () => {
    const blocks = htmlBlocks(
      `<html><body><nav><a>Home</a></nav><main><h1>Policy</h1><p>Intro text.</p><ul><li>First <b>item</b></li></ul>
       <h2>Scope</h2><p>Applies to all systems.</p><script>alert(1)</script></main><footer>©</footer></body></html>`,
    );
    expect(blocks).toEqual([
      { kind: "heading", level: 1, text: "Policy", page: null },
      { kind: "text", text: "Intro text.", page: null },
      { kind: "text", text: "- First item", page: null },
      { kind: "heading", level: 2, text: "Scope", page: null },
      { kind: "text", text: "Applies to all systems.", page: null },
    ]);
  });

  it("rejects unsupported types", () => {
    expect(() => kindOf("application/zip", "a.zip")).toThrow(/Unsupported/);
    expect(kindOf("", "Notes.MD")).toBe("text");
  });
});
