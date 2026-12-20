import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { arabicErrorMessage } from "./arabic";
import { ConflictError, NotFoundError, toErrorResponse, ValidationError } from "./index";

const SRC = fileURLToPath(new URL("..", import.meta.url));
const WEB_LIB = fileURLToPath(new URL("../../../../apps/web/lib", import.meta.url));

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name);
    if (e.isDirectory()) return e.name === "generated" ? [] : sources(path);
    return /\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) ? [path] : [];
  });
}

/** Reads a string or template literal at `i`, with each `${…}` replaced by a sample value. */
function readLiteral(s: string, i: number): string | null {
  const quote = s[i];
  if (quote === '"') {
    const end = s.indexOf('"', i + 1);
    return s.slice(i + 1, end);
  }
  if (quote !== "`") return null;
  let out = "";
  for (let j = i + 1; j < s.length; j++) {
    if (s[j] === "`") return out;
    if (s.startsWith("${", j)) {
      let depth = 1;
      j += 2;
      for (; depth > 0; j++) depth += s[j] === "{" ? 1 : s[j] === "}" ? -1 : 0;
      j--;
      out += "10";
      continue;
    }
    out += s[j];
  }
  return null;
}

/** Every literal message the services pass to ValidationError, ConflictError or AppError. */
function thrownMessages(): Array<{ file: string; message: string }> {
  const found: Array<{ file: string; message: string }> = [];
  const start = /new (ValidationError|ConflictError|AppError)\(\s*(?:"[a-z_]+",\s*\d+,\s*)?/g;
  for (const file of [...sources(SRC), ...sources(WEB_LIB)]) {
    const text = readFileSync(file, "utf8");
    for (const m of text.matchAll(start)) {
      const message = readLiteral(text, m.index + m[0].length);
      if (message) found.push({ file: file.replace(SRC, ""), message });
    }
  }
  return found;
}

describe("Arabic error messages", () => {
  it("has Arabic for every message a service throws", () => {
    const messages = thrownMessages();
    expect(messages.length).toBeGreaterThan(100);
    const missing = messages.filter((m) => !arabicErrorMessage(m.message)).map((m) => `${m.file}: ${m.message}`);
    expect(missing).toEqual([]);
  });

  it("names the missing record, and falls back when it doesn't know it", () => {
    expect(arabicErrorMessage("Incident not found")).toBe("الحادث غير موجود.");
    expect(arabicErrorMessage("Gizmo not found")).toBe("العنصر المطلوب غير موجود.");
    expect(arabicErrorMessage("Something nobody wrote")).toBeNull();
  });

  it("is attached to the error response, next to the English", () => {
    const { body } = toErrorResponse(new ValidationError("Answer every risk question", { field: "risk" }));
    expect(body.error.localized).toEqual({ ar: "أجب عن جميع أسئلة تقييم المخاطر.", en: "Answer every risk question" });
    expect(toErrorResponse(new ConflictError("An incident can't move from closed to resolved")).body.error.localized?.ar).toContain("الحادث");
    expect(toErrorResponse(new NotFoundError("Change")).body.error.localized?.ar).toBe("التغيير غير موجود.");
  });
});
