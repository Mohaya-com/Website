import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { CLIENT_MESSAGE_NAMESPACES, pickClientMessages } from "./client-messages";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return name === "node_modules" ? [] : sourceFiles(full);
    return /\.(ts|tsx)$/.test(name) && !/\.test\.ts$/.test(name) ? [full] : [];
  });
}

function resolveImport(from: string, spec: string): string | undefined {
  const base = spec.startsWith("@/") ? path.join(root, spec.slice(2)) : spec.startsWith(".") ? path.resolve(path.dirname(from), spec) : undefined;
  if (!base) return undefined;
  return [`${base}.tsx`, `${base}.ts`, path.join(base, "index.tsx"), path.join(base, "index.ts")].find(existsSync);
}

/** Every module that runs in the browser: "use client" files and whatever they import from the app. */
function clientModules(): string[] {
  const files = ["app", "components", "lib"].flatMap((d) => sourceFiles(path.join(root, d)));
  const queue = files.filter((f) => /^\s*["']use client["']/.test(readFileSync(f, "utf8")));
  const seen = new Set<string>();
  while (queue.length > 0) {
    const file = queue.pop()!;
    if (seen.has(file)) continue;
    seen.add(file);
    for (const m of readFileSync(file, "utf8").matchAll(/(?:import|export)[^"']*?from\s+["']([^"']+)["']/g)) {
      const target = resolveImport(file, m[1]!);
      if (target) queue.push(target);
    }
  }
  return [...seen];
}

describe("client messages", () => {
  const modules = clientModules();

  it("cover every namespace a client component reads", () => {
    const covered = (ns: string) => CLIENT_MESSAGE_NAMESPACES.some((c) => ns === c || ns.startsWith(`${c}.`));
    const missing: string[] = [];
    const dynamic: string[] = [];
    for (const file of modules) {
      for (const m of readFileSync(file, "utf8").matchAll(/useTranslations\(([^)]*)\)/g)) {
        const literal = /^\s*["']([^"']+)["']\s*$/.exec(m[1]!);
        if (!literal) dynamic.push(path.relative(root, file));
        else if (!covered(literal[1]!)) missing.push(`${path.relative(root, file)}: ${literal[1]}`);
      }
    }
    expect(modules.length).toBeGreaterThan(50);
    expect(missing).toEqual([]);
    // A namespace the test can't read (none, or a variable) can't be checked: name it literally.
    expect(dynamic).toEqual([]);
  });

  it("don't read the whole catalogue on the client", () => {
    const offenders = modules.filter((f) => /useMessages\(/.test(readFileSync(f, "utf8")));
    expect(offenders.map((f) => path.relative(root, f))).toEqual([]);
  });

  it("pick the listed namespaces, keeping nested paths", () => {
    const ar = JSON.parse(readFileSync(path.join(root, "messages/ar.json"), "utf8")) as Record<string, Record<string, unknown>>;
    const picked = pickClientMessages(ar) as Record<string, Record<string, unknown>>;
    expect(picked.common).toEqual(ar.common);
    expect(Object.keys(picked.admin!).sort()).toEqual(["ai", "frameworks", "integrations", "scim", "sso", "users"]);
    expect(picked.admin!.scim).toEqual(ar.admin!.scim);
    expect(picked.itsm).toBeUndefined();
    for (const ns of CLIENT_MESSAGE_NAMESPACES) {
      const value = ns.split(".").reduce<unknown>((v, k) => (v as Record<string, unknown> | undefined)?.[k], picked);
      expect(value, ns).toBeDefined();
    }
  });
});
