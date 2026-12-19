import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../messages");
const load = (locale: string) =>
  JSON.parse(readFileSync(path.join(dir, `${locale}.json`), "utf8")) as Record<string, unknown>;

function flatten(value: unknown, prefix = ""): Record<string, string> {
  if (typeof value === "string") return { [prefix]: value };
  return Object.entries(value as Record<string, unknown>).reduce<Record<string, string>>(
    (acc, [k, v]) => ({ ...acc, ...flatten(v, prefix ? `${prefix}.${k}` : k) }),
    {},
  );
}

/** Top-level ICU arguments, e.g. {count} or {name}, ignoring plural branches' inner text. */
function placeholders(message: string): string[] {
  return [...new Set([...message.matchAll(/\{\s*([A-Za-z_]\w*)\s*[,}]/g)].map((m) => m[1]!))].sort();
}

describe("message catalogues", () => {
  const ar = flatten(load("ar"));
  const en = flatten(load("en"));

  it("use no dots in keys (next-intl reads a dot as nesting, so such a message is never found)", () => {
    const dotted = (value: unknown, prefix = ""): string[] =>
      typeof value === "string"
        ? []
        : Object.entries(value as Record<string, unknown>).flatMap(([k, v]) => [
            ...(k.includes(".") ? [`${prefix}${k}`] : []),
            ...dotted(v, `${prefix}${k}/`),
          ]);
    expect([...dotted(load("ar")), ...dotted(load("en"))]).toEqual([]);
  });

  it("have the same keys in Arabic and English", () => {
    expect(Object.keys(ar).filter((k) => !(k in en))).toEqual([]);
    expect(Object.keys(en).filter((k) => !(k in ar))).toEqual([]);
  });

  it("use the same placeholders in both languages", () => {
    const mismatched = Object.keys(en).filter(
      (k) => k in ar && placeholders(en[k]!).join() !== placeholders(ar[k]!).join(),
    );
    expect(mismatched).toEqual([]);
  });

  it("have no empty strings", () => {
    expect(
      Object.entries({ ...ar, ...en })
        .filter(([, v]) => v.trim() === "")
        .map(([k]) => k),
    ).toEqual([]);
  });
});
