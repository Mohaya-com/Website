import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { buildIcs, escapeIcsText, foldIcsLine } from "./ics";
import { assertSafeKey, FsFileStore, sha256Hex } from "./storage";

describe("ics", () => {
  it("builds an all-day event that ends the next day", () => {
    const ics = buildIcs({
      uid: "task-1@murshid",
      date: "2027-02-28",
      summary: "T-0001 Review policy",
      stamp: new Date("2027-01-01T08:00:00Z"),
    });
    expect(ics).toContain("DTSTART;VALUE=DATE:20270228\r\n");
    expect(ics).toContain("DTEND;VALUE=DATE:20270301\r\n");
    expect(ics).toContain("DTSTAMP:20270101T080000Z\r\n");
    expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true);
  });

  it("builds a timed event in UTC for meetings", () => {
    const ics = buildIcs({
      uid: "cab-1@murshid",
      start: new Date("2027-02-28T10:00:00Z"),
      end: new Date("2027-02-28T11:00:00Z"),
      summary: "CAB-0001",
      location: "Room 4",
      stamp: new Date("2027-01-01T08:00:00Z"),
    });
    expect(ics).toContain("DTSTART:20270228T100000Z\r\n");
    expect(ics).toContain("DTEND:20270228T110000Z\r\n");
    expect(ics).toContain("LOCATION:Room 4\r\n");
    expect(ics).toContain("TRANSP:OPAQUE\r\n");
    expect(() => buildIcs({ uid: "x", summary: "x" })).toThrow();
  });

  it("escapes text and folds long Arabic lines without breaking characters", () => {
    expect(escapeIcsText("a;b,c\\d\ne")).toBe("a\\;b\\,c\\\\d\\ne");
    const line = `SUMMARY:${"مراجعة سياسة إدارة الحوادث ".repeat(5)}`;
    const folded = foldIcsLine(line);
    for (const part of folded.split("\r\n")) expect(Buffer.byteLength(part, "utf8")).toBeLessThanOrEqual(75);
    expect(folded.replace(/\r\n /g, "")).toBe(line);
  });
});

describe("file store", () => {
  const dirs: string[] = [];
  afterAll(async () => {
    for (const d of dirs) await rm(d, { recursive: true, force: true });
  });

  it("writes a key once and never overwrites it", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "murshid-store-"));
    dirs.push(root);
    const store = new FsFileStore(root);
    const first = Buffer.from("first");
    const key = `tenants/t1/evidence/${sha256Hex(first)}`;
    expect(await store.putIfAbsent(key, first, "text/plain")).toEqual({ created: true });
    expect(await store.putIfAbsent(key, Buffer.from("second"), "text/plain")).toEqual({ created: false });
    expect((await store.get(key)).toString()).toBe("first");
    expect(await store.exists(key)).toBe(true);
    expect(await readFile(path.join(root, ...key.split("/")), "utf8")).toBe("first");
  });

  it("rejects keys that could leave the store", () => {
    for (const key of ["../x", "a/../b", "/abs", "a//b", "A/b", ""]) expect(() => assertSafeKey(key)).toThrow();
    expect(() => assertSafeKey("tenants/1/evidence/abc")).not.toThrow();
  });
});

describe("report files", () => {
  it("writes a workbook that reads back with its header and rows", async () => {
    const { buildWorkbook, readWorkbook } = await import("./report");
    const bytes = await buildWorkbook(
      [{ name: "KPIs", rtl: true, columns: [{ key: "code", header: "الرمز" }, { key: "value", header: "القيمة" }], rows: [{ code: "inc_mtta", value: 22.5 }] }],
      { title: "Test", created: new Date("2027-04-02T00:00:00Z") },
    );
    const sheets = await readWorkbook(bytes);
    expect(sheets.KPIs).toEqual([["الرمز", "القيمة"], ["inc_mtta", 22.5]]);
  });

  it("returns no PDF without a browser", async () => {
    const { renderPdf } = await import("./report");
    expect(await renderPdf("<p>x</p>", undefined)).toBeNull();
  });
});
