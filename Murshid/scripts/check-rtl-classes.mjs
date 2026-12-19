#!/usr/bin/env node
/**
 * Fails when UI code uses physical-direction Tailwind classes. The UI is Arabic-first, so
 * layout must use logical classes (ms-/me-, ps-/pe-, start-/end-, text-start/text-end,
 * rounded-s/e, border-s/e) that flip with dir="rtl".
 *
 *   node scripts/check-rtl-classes.mjs
 *
 * It also fails on <bdi> elements with logical inline margins or padding (ms-/me-/ps-/pe-): a
 * <bdi> takes its direction from its content, so `me-2` on "T-0012" inside Arabic text lands on
 * the wrong side. Put the spacing on a wrapping <span> instead.
 *
 * A line can opt out with `rtl-ok` in a comment when the physical direction is intended
 * (for example, an arrow icon that must always point right).
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DIRS = ["apps/web/app", "apps/web/components", "packages/ui/src"];
const EXT = new Set([".tsx", ".ts", ".jsx", ".js", ".css"]);

// Physical classes, with optional variant prefixes (md:, hover:, rtl:) and negative sign.
const PHYSICAL = [
  "ml",
  "mr",
  "pl",
  "pr",
  "left",
  "right",
  "border-l",
  "border-r",
  "rounded-l",
  "rounded-r",
  "rounded-tl",
  "rounded-tr",
  "rounded-bl",
  "rounded-br",
  "scroll-ml",
  "scroll-mr",
  "scroll-pl",
  "scroll-pr",
];
const pattern = new RegExp(
  String.raw`(?<![\w-])(?:[a-z0-9-]+:)*-?(?:${PHYSICAL.map((c) => c.replace(/-/g, "\\-")).join("|")})-(?:\[[^\]]+\]|[\w./]+)` +
    String.raw`|(?<![\w-])(?:[a-z0-9-]+:)*(?:text-left|text-right|float-left|float-right|clear-left|clear-right|border-l|border-r|rounded-l|rounded-r)(?![\w-])`,
  "g",
);

function* walk(dir) {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === ".next" || name === "generated") continue;
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) yield* walk(full);
    else if (EXT.has(path.extname(name))) yield full;
  }
}

const problems = [];
for (const d of DIRS) {
  const abs = path.join(root, d);
  try {
    statSync(abs);
  } catch {
    continue;
  }
  for (const file of walk(abs)) {
    const lines = readFileSync(file, "utf8").split("\n");
    lines.forEach((line, i) => {
      if (line.includes("rtl-ok")) return;
      for (const m of line.matchAll(/<bdi\b[^>]*?(?<![\w-])((?:[a-z0-9-]+:)*[mp][se]-[\w.[\]]+)/g))
        problems.push(`${path.relative(root, file)}:${i + 1}: ${m[1]} on <bdi> (put the spacing on a wrapping <span>)`);
      // Only look inside string literals and class attributes, not identifiers like `marginLeft`.
      for (const literal of line.matchAll(/"[^"]*"|'[^']*'|`[^`]*`/g)) {
        for (const m of literal[0].matchAll(pattern))
          problems.push(`${path.relative(root, file)}:${i + 1}: ${m[0]}`);
      }
    });
  }
}

if (problems.length) {
  console.error(
    `RTL layout problems (use logical ms-/me-/ps-/pe-/start-/end- classes, outside <bdi>):\n${problems.join("\n")}`,
  );
  process.exit(1);
}
console.log("RTL class check passed.");
