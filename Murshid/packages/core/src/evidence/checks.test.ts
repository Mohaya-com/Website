import { describe, expect, it } from "vitest";
import { cleanFileName } from "./service";
import { evidenceMimeType, expiresAt, runChecks, type CheckFacts } from "./checks";

const base: CheckFacts = {
  kind: "file",
  fileName: "procedure.pdf",
  sizeBytes: 2048,
  excerpt: "Incident procedure version 2.1, approved by the CIO. ".repeat(3),
  externalUrl: null,
  periodStart: "2026-06-01",
  periodEnd: "2026-11-30",
  validUntil: "2027-12-31",
  duplicates: [],
  hasRequirement: true,
  today: "2026-12-19",
  warningDays: 14,
};

const severities = (f: Partial<CheckFacts>) => Object.fromEntries(runChecks({ ...base, ...f }).map((c) => [c.key, c.severity]));

describe("evidence checks", () => {
  it("passes a readable, recent, linked file", () => {
    expect(severities({})).toEqual({ readable: "ok", period: "ok", valid_until: "ok" });
  });

  it("flags unreadable, empty and duplicate files", () => {
    expect(severities({ excerpt: null }).readable).toBe("info");
    expect(severities({ excerpt: "scan" }).readable).toBe("warning");
    expect(severities({ sizeBytes: 0 }).empty).toBe("problem");
    const dup = runChecks({ ...base, duplicates: [3, 12] }).find((c) => c.key === "duplicate")!;
    expect(dup.severity).toBe("warning");
    expect(dup.text.en).toContain("E-0003, E-0012");
  });

  it("judges the period: missing, inverted, future and stale", () => {
    expect(severities({ periodEnd: null }).period).toBe("info");
    expect(severities({ periodStart: "2026-12-01", periodEnd: "2026-11-01" }).period).toBe("problem");
    expect(severities({ periodEnd: "2027-01-31" }).period).toBe("warning");
    expect(severities({ periodStart: null, periodEnd: "2025-10-31" }).period).toBe("warning");
    expect(severities({ periodStart: null, periodEnd: "2025-12-31" }).period).toBe("ok");
  });

  it("judges validity against the warning window", () => {
    expect(severities({ validUntil: null }).valid_until).toBe("info");
    expect(severities({ validUntil: "2026-12-18" }).valid_until).toBe("problem");
    expect(severities({ validUntil: "2026-12-19" }).valid_until).toBe("warning");
    expect(severities({ validUntil: "2027-01-02" }).valid_until).toBe("warning");
    expect(severities({ validUntil: "2027-01-03" }).valid_until).toBe("ok");
  });

  it("notes links and evidence without a required item", () => {
    expect(severities({ kind: "link", fileName: null, excerpt: null, externalUrl: "https://intranet.example/x" })).toMatchObject({ link: "info" });
    expect(severities({ hasRequirement: false }).requirement).toBe("info");
  });

  it("takes the content type from the extension and cleans file names", () => {
    expect(evidenceMimeType("Report.PDF")).toBe("application/pdf");
    expect(evidenceMimeType("export.csv")).toBe("text/csv");
    expect(evidenceMimeType("setup.exe")).toBeNull();
    expect(evidenceMimeType("noextension")).toBeNull();
    expect(cleanFileName("C:\\Users\\me\\Desktop\\plan\u0007.docx")).toBe("plan.docx");
    expect(cleanFileName("../../etc/passwd")).toBe("passwd");
    expect(cleanFileName("")).toBe("evidence");
  });

  it("keeps date-only evidence valid through its last day", () => {
    expect(expiresAt(new Date("2027-12-31T00:00:00Z"))!.toISOString()).toBe("2028-01-01T00:00:00.000Z");
    expect(expiresAt(null)).toBeNull();
  });
});
