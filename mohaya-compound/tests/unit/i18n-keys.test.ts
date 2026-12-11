import { describe, expect, it } from "vitest";
import ar from "@/i18n/locales/ar";

const sources = import.meta.glob("/src/**/*.{ts,tsx}", { query: "?raw", import: "default", eager: true }) as Record<string, string>;

function has(obj: unknown, path: string): boolean {
  return path.split(".").reduce<unknown>((o, k) => (o && typeof o === "object" ? (o as Record<string, unknown>)[k] : undefined), obj) !== undefined;
}

describe("i18n keys used in code", () => {
  it("every literal t(\"…\") key exists in the Arabic locale", () => {
    const missing: string[] = [];
    for (const [file, src] of Object.entries(sources)) {
      for (const m of src.matchAll(/\bt\("([a-zA-Z0-9_.]+)"/g)) {
        if (!has(ar, m[1]!)) missing.push(`${file}: ${m[1]}`);
      }
    }
    expect(missing).toEqual([]);
  });
});
