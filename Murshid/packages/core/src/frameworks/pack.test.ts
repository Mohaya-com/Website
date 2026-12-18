import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { diffFrameworks, isEmptyDiff, naturalCompare, normalizePack } from "./normalize";
import { parsePack, PackValidationError } from "./parse";

const FRAMEWORKS = path.resolve(import.meta.dirname, "../../../../frameworks");

const minimal = (extra = "") => `schema: murshid.framework/v1
code: TEST-FW
version: "1.0"
issuer: { en: "Test issuer" }
name: { ar: "اختبار", en: "Test" }
domains:
  - code: "1"
    title: { en: "One" }
    controls:
      - code: "1.1"
        title: { en: "First" }
        requirements:
          - { code: "1.1-01", type: policy, text: { en: "Have a policy" } }
      - code: "1.2"
        title: { en: "Second" }
        controls:
          - { code: "1.2.1", title: { en: "Nested" } }
${extra}`;

function issues(text: string) {
  try {
    parsePack(text, "test.yaml");
  } catch (e) {
    if (e instanceof PackValidationError) return e.issues;
    throw e;
  }
  throw new Error("expected a validation error");
}

describe("SAMA ITGF pack", () => {
  const { pack } = parsePack(readFileSync(path.join(FRAMEWORKS, "sama-itgf.yaml"), "utf8"), "sama-itgf.yaml");
  const norm = normalizePack(pack);

  it("has 4 domains and 35 subdomains with the expected codes", () => {
    expect(Object.keys(norm.domains)).toEqual(["3.1", "3.2", "3.3", "3.4"]);
    const expected = [
      ...Array.from({ length: 9 }, (_, i) => `3.1.${i + 1}`),
      ...Array.from({ length: 4 }, (_, i) => `3.2.${i + 1}`),
      ...Array.from({ length: 11 }, (_, i) => `3.3.${i + 1}`),
      ...Array.from({ length: 11 }, (_, i) => `3.4.${i + 1}`),
    ];
    expect(Object.keys(norm.controls).sort(naturalCompare)).toEqual(expected);
    for (const c of Object.values(norm.controls))
      expect(c.domainCode).toBe(c.code.split(".").slice(0, 2).join("."));
  });

  it("carries the four generic Level 3 criteria and levels 0 to 5", () => {
    expect(Object.keys(norm.levels)).toEqual(["0", "1", "2", "3", "4", "5"]);
    const l3 = Object.values(norm.criteria).filter((c) => c.level === 3 && c.controlCode === null);
    expect(l3.map((c) => c.code)).toEqual([
      "L3-FORMAL-CONTROLS",
      "L3-DOCUMENTATION",
      "L3-COMPLIANCE-MONITORING",
      "L3-KPIS",
    ]);
    for (const c of l3) {
      expect(c.textStatus).toBe("working");
      expect(c.text.ar).not.toBe("");
      expect(c.text.en).not.toBe("");
    }
  });

  it("marks unconfirmed text as pending and never invents titles", () => {
    const titled = Object.values(norm.controls)
      .filter((c) => c.title.en !== "")
      .map((c) => c.code);
    expect(titled).toEqual(["3.3.8", "3.3.9", "3.4.9"]);
    for (const c of Object.values(norm.controls)) {
      expect(c.titleStatus).toBe("pending");
      expect(c.title.ar).toBe("");
    }
    expect(Object.values(norm.levels).every((l) => l.textStatus === "pending")).toBe(true);
  });
});

describe("framework packs in frameworks/", () => {
  it.each(readdirSync(FRAMEWORKS).filter((f) => f.endsWith(".yaml")))("%s is valid", (file) => {
    const { pack } = parsePack(readFileSync(path.join(FRAMEWORKS, file), "utf8"), file);
    if (file !== "sama-itgf.yaml") {
      expect(pack.stub).toBe(true);
      expect(pack.domains).toEqual([]);
    }
  });
});

describe("pack validation", () => {
  it("accepts a minimal pack and flattens nested controls", () => {
    const norm = normalizePack(parsePack(minimal()).pack);
    expect(norm.controls["1.2.1"]?.parentCode).toBe("1.2");
    expect(norm.requirements["1.1#1.1-01"]?.type).toBe("policy");
    expect(norm.controls["1.1"]?.title).toEqual({ ar: "", en: "First" });
  });

  it("reports YAML syntax errors with a line number", () => {
    const [issue] = issues(`${minimal()}\n  bad: [unclosed\n`);
    expect(issue?.line).toBeGreaterThan(10);
  });

  it("rejects unquoted numeric codes with a helpful message and the right line", () => {
    const text = minimal().replace('code: "1.1"', "code: 1.10");
    const found = issues(text).find((i) => i.path === "domains[0].controls[0].code");
    expect(found?.message).toMatch(/quoted string/);
    expect(found?.line).toBe(text.split("\n").findIndex((l) => l.includes("code: 1.10")) + 1);
  });

  it("rejects unknown keys (typos)", () => {
    const found = issues(minimal().replace('title: { en: "First" }', 'titel: { en: "First" }'));
    expect(found.some((i) => /unrecognized/i.test(i.message) || /titel/.test(i.message))).toBe(true);
  });

  it("rejects duplicate codes", () => {
    const found = issues(minimal().replace('code: "1.2"', 'code: "1.1"'));
    expect(found.map((i) => i.message)).toContain('duplicate control code "1.1"');
  });

  it("checks criteria levels and controls", () => {
    const found = issues(
      minimal(`maturityModel:
  levels: [{ level: 1, name: { en: "One" } }]
  criteria:
    - { level: 3, code: C1, text: { en: "x" } }
    - { level: 1, code: C2, control: "9.9", text: { en: "x" } }
`),
    );
    expect(found.map((i) => i.message)).toEqual(
      expect.arrayContaining(["level 3 is not defined in maturityModel.levels", 'unknown control "9.9"']),
    );
  });

  it("checks mappings start from this framework's controls", () => {
    const found = issues(
      minimal(`mappings:
  - { from: "OTHER:1.1", to: "NCA-ECC:1-1", relation: partial }
  - { from: "TEST-FW:7.7", to: "NCA-ECC:1-1", relation: partial }
`),
    );
    expect(found.map((i) => i.message)).toEqual(
      expect.arrayContaining(['"from" must reference this framework (TEST-FW)', 'unknown control "7.7"']),
    );
  });

  it("does not allow controls in a stub", () => {
    expect(issues(minimal("stub: true\n")).map((i) => i.message)).toContain(
      "a stub pack must not contain controls",
    );
  });

  it("rejects the wrong schema id", () => {
    expect(issues(minimal().replace("murshid.framework/v1", "murshid.framework/v2"))[0]?.path).toBe("schema");
  });
});

describe("hash and diff", () => {
  it("ignores comments, formatting and key order", () => {
    const a = parsePack(minimal());
    const b = parsePack(
      `# a comment\n${minimal().replace('name: { ar: "اختبار", en: "Test" }', 'name:\n  en: "Test"\n  ar: "اختبار"')}`,
    );
    expect(b.hash).toBe(a.hash);
  });

  it("changes when content changes", () => {
    expect(parsePack(minimal().replace("First", "First!")).hash).not.toBe(parsePack(minimal()).hash);
  });

  it("lists added, changed and removed items with changed fields", () => {
    const before = normalizePack(parsePack(minimal()).pack);
    const after = normalizePack(
      parsePack(
        minimal()
          .replace(
            'title: { en: "First" }',
            'title: { ar: "الأول", en: "First" }\n        titleStatus: official',
          )
          .replace(
            / {6}- code: "1.2"[\s\S]*?Nested" } }\n/,
            '      - { code: "1.3", title: { en: "Third" } }\n',
          ),
      ).pack,
    );
    const diff = diffFrameworks(before, after);
    expect(diff.added).toEqual([{ kind: "control", key: "1.3" }]);
    expect(diff.changed).toEqual([{ kind: "control", key: "1.1", fields: ["title", "titleStatus"] }]);
    expect(diff.removed).toEqual([
      { kind: "control", key: "1.2" },
      { kind: "control", key: "1.2.1" },
    ]);
    expect(isEmptyDiff(diffFrameworks(before, before))).toBe(true);
  });
});
