#!/usr/bin/env node
/**
 * Writes a CycloneDX 1.5 software bill of materials for Murshid's production dependencies
 * (PLAN 6.4): every installed package with its version, purl, licence and the SHA-512 integrity
 * hash from pnpm-lock.yaml. Run it after `pnpm install --frozen-lockfile`, in the release build.
 *
 *   pnpm sbom                    # → artifacts/sbom.cdx.json
 *   pnpm sbom --out x.json --dev # include development dependencies too
 *
 * It also prints licences outside the permissive list, for a person to review: the list is a
 * prompt, not a legal opinion (docs/security/DEPENDENCIES.md records the review).
 */
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const option = (name, fallback) => {
  const at = args.indexOf(name);
  return at >= 0 && args[at + 1] ? args[at + 1] : fallback;
};
const out = path.resolve(root, option("--out", "artifacts/sbom.cdx.json"));
const withDev = flag("--dev");

const PERMISSIVE = new Set([
  "MIT",
  "MIT-0",
  "ISC",
  "Apache-2.0",
  "BSD-2-Clause",
  "BSD-3-Clause",
  "0BSD",
  "Unlicense",
  "BlueOak-1.0.0",
  "CC0-1.0",
  "Python-2.0",
  "PSF-2.0",
]);

/** name@version → sha512 hex, from the lockfile's `packages:` section (lockfile v9). */
function lockfileHashes() {
  const text = readFileSync(path.join(root, "pnpm-lock.yaml"), "utf8");
  const hashes = new Map();
  const re = /^ {2}'?((?:@[^@\s/]+\/)?[^@\s/']+)@([^'\s:(]+)[^:]*'?:\n {4}resolution: \{integrity: sha512-([A-Za-z0-9+/=]+)/gm;
  for (const m of text.matchAll(re)) hashes.set(`${m[1]}@${m[2]}`, Buffer.from(m[3], "base64").toString("hex"));
  return hashes;
}

function installed() {
  const json = execFileSync("pnpm", ["licenses", "list", "--json", ...(withDev ? [] : ["--prod"])], {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  const byLicense = JSON.parse(json);
  const rows = [];
  for (const [license, packages] of Object.entries(byLicense))
    for (const p of packages) for (const version of p.versions) rows.push({ name: p.name, version, license, homepage: p.homepage });
  return rows.sort((a, b) => (a.name === b.name ? a.version.localeCompare(b.version) : a.name.localeCompare(b.name)));
}

const purl = (name, version) => `pkg:npm/${name.startsWith("@") ? `%40${name.slice(1)}` : name}@${version}`;

function licenses(expression) {
  const normal = expression === "MIT License" ? "MIT" : expression === "BSD" ? "BSD-3-Clause" : expression;
  if (/^[A-Za-z0-9.+-]+$/.test(normal)) return [{ license: { id: normal } }];
  return [{ expression: normal.replace(/\band\b/g, "AND").replace(/\bor\b/g, "OR") }];
}

const hashes = lockfileHashes();
const rootPackage = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8"));
const rows = installed();
const components = rows.map((r) => {
  const sha = hashes.get(`${r.name}@${r.version}`);
  const at = r.name.lastIndexOf("/");
  return {
    type: "library",
    "bom-ref": purl(r.name, r.version),
    ...(r.name.startsWith("@") ? { group: r.name.slice(0, at), name: r.name.slice(at + 1) } : { name: r.name }),
    version: r.version,
    purl: purl(r.name, r.version),
    licenses: licenses(r.license),
    ...(sha ? { hashes: [{ alg: "SHA-512", content: sha }] } : {}),
    ...(r.homepage ? { externalReferences: [{ type: "website", url: r.homepage }] } : {}),
  };
});

const bom = {
  bomFormat: "CycloneDX",
  specVersion: "1.5",
  serialNumber: `urn:uuid:${randomUUID()}`,
  version: 1,
  metadata: {
    timestamp: new Date().toISOString(),
    tools: { components: [{ type: "application", name: "murshid-sbom", version: "1" }] },
    component: { type: "application", "bom-ref": "murshid", name: "murshid", version: rootPackage.version ?? "0.0.0" },
    properties: [{ name: "murshid:scope", value: withDev ? "production+development" : "production" }],
  },
  components,
};

mkdirSync(path.dirname(out), { recursive: true });
writeFileSync(out, `${JSON.stringify(bom, null, 2)}\n`);
const review = rows.filter((r) => !PERMISSIVE.has(r.license === "MIT License" ? "MIT" : r.license));
const missing = components.filter((c) => !c.hashes).length;
console.log(`SBOM: ${components.length} components → ${path.relative(root, out)} (${missing} without a lockfile hash: workspace or linked packages).`);
if (review.length) {
  console.log("Licences to review (not on the permissive list):");
  for (const r of review) console.log(`  ${r.license.padEnd(28)} ${r.name}@${r.version}`);
}
