#!/usr/bin/env node
// Per-page response times from a k6 run written with `--out json=<file>` (docs/load/README.md).
// Prints a Markdown table, slowest p95 first, and the failed checks by page.
//
//   node load/by-page.mjs results.json
import { createReadStream } from "node:fs";
import { createInterface } from "node:readline";

const file = process.argv[2];
if (!file) {
  console.error("Usage: node load/by-page.mjs <k6 json output>");
  process.exit(1);
}

const durations = new Map();
const failed = new Map();
for await (const line of createInterface({ input: createReadStream(file) })) {
  if (!line.includes('"Point"')) continue;
  const { metric, data } = JSON.parse(line);
  const tags = data.tags ?? {};
  if (metric === "http_req_duration" && tags.kind) {
    const key = `${tags.kind}\t${tags.name}`;
    if (!durations.has(key)) durations.set(key, []);
    durations.get(key).push(data.value);
  } else if (metric === "checks" && data.value === 0) {
    const key = `${tags.check} · ${tags.name} · ${tags.role}`;
    failed.set(key, (failed.get(key) ?? 0) + 1);
  }
}

const pct = (sorted, p) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * p) - 1))];
const rows = [...durations].map(([key, values]) => {
  const sorted = values.sort((a, b) => a - b);
  const [kind, name] = key.split("\t");
  return { kind, name, n: sorted.length, p50: pct(sorted, 0.5), p95: pct(sorted, 0.95), max: sorted.at(-1) };
});
rows.sort((a, b) => b.p95 - a.p95);
const ms = (v) => `${Math.round(v).toLocaleString("en")} ms`;
console.log("| Page | Kind | Requests | p50 | p95 | Max |");
console.log("|---|---|---:|---:|---:|---:|");
for (const r of rows) console.log(`| \`${r.name}\` | ${r.kind} | ${r.n} | ${ms(r.p50)} | ${ms(r.p95)} | ${ms(r.max)} |`);
console.log(failed.size ? `\nFailed checks:\n${[...failed].map(([k, n]) => `- ${k}: ${n}`).join("\n")}` : "\nNo failed checks.");
