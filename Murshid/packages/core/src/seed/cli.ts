/**
 * Seeds fictional demo data (development and demos only).
 *
 *   pnpm db:seed      sync roles, skills and framework packs; create the demo tenants if missing
 *   pnpm db:reset     drop and recreate the main database, migrate, then seed
 *
 * Passwords come from SEED_PASSWORD (see .env.example); nothing is hard-coded.
 */
import { bootstrap } from "@murshid/db/bootstrap";
import { migrateDeploy } from "@murshid/db/migrate";
import { disconnectAll } from "@murshid/db";
import { closeRedis } from "../auth";
import { seed } from "./index";

async function main() {
  if (process.env.NODE_ENV === "production") {
    throw new Error("Refusing to seed demo data in production.");
  }
  const password = process.env.SEED_PASSWORD ?? "";
  if (password.length < 12) throw new Error("Set SEED_PASSWORD (at least 12 characters) in .env.");
  const totpSecret = process.env.SEED_TOTP_SECRET?.trim() || null;
  if (totpSecret && totpSecret.length < 16)
    throw new Error("SEED_TOTP_SECRET must be at least 16 characters.");

  if (process.argv.includes("--reset")) {
    console.log("Resetting the main database…");
    await bootstrap({ test: false, resetMain: true });
    migrateDeploy("main");
  }

  const summary = await seed({ password, totpSecret, log: (m) => console.log(m) });
  console.log("\nFrameworks:");
  for (const f of summary.frameworks) console.log(`  ${f.code} ${f.version}: ${f.mode}`);
  console.log("\nTenants:");
  for (const t of summary.tenants)
    console.log(`  ${t.slug}: ${t.created ? `created with ${t.members} members` : "already present"}`);
  if (summary.phase2) {
    const p = summary.phase2;
    console.log(
      `\nDemo Bank: ${p.documents} knowledge documents; assessment with ${p.confirmed} confirmed, ${p.suggested} suggested and ${p.open} open controls.`,
    );
    for (const r of p.roadmaps) console.log(`  roadmap ${r.goal}: ${r.status}`);
  }
  if (summary.phase3) {
    const p = summary.phase3;
    const statuses = Object.entries(p.byStatus).map(([s, n]) => `${s} ${n}`).join(", ");
    const evidence = Object.entries(p.evidence).map(([s, n]) => `${s} ${n}`).join(", ");
    console.log(`\nDemo Bank work: ${p.tasks} tasks (${statuses}).`);
    console.log(`  evidence: ${evidence}; ${p.escalations} escalations; ${p.overrides} assignment overrides.`);
    if (p.demo)
      console.log(`  demo task ${p.demo.task} (control ${p.demo.control}): executor ${p.demo.executor}, reviewer ${p.demo.reviewer}.`);
  }
  if (summary.phase4) {
    const p = summary.phase4;
    console.log(`\nDemo Bank ITSM: ${p.cis} configuration items; ${p.incidents} incidents (${p.majors} major), ${p.problems} problems, ${p.changes} changes, ${p.meetings} CAB meetings.`);
    console.log(`  ${p.requests} service requests, ${p.patches} patches, ${p.articles} knowledge articles; KPIs for ${p.kpiMonths} months, ${p.packages} evidence packages.`);
  }
  if (summary.phase5) {
    const p = summary.phase5;
    console.log(`\nDemo Bank reports: ${p.documents} published document, ${p.inspections} scored inspection, ${p.regulatory} fictional regulatory update, ${p.rollupDays} days of rollups.`);
  }
  if (summary.phase6) {
    const p = summary.phase6;
    console.log(`\nBenchmark: ${p.peers} fictional peer banks. Integrations: ${p.connections.join(", ") || "none"}; ${p.imported} records imported from the mocks.`);
  }
  console.log(`\nDemo sign-ins (password from SEED_PASSWORD): ${summary.logins.length}. Examples:`);
  const pick = [
    "platform.admin@",
    "fahad.alqahtani@",
    "abdullah.alharbi@",
    "hessa.aldawsari@",
    "layla.consultant@",
  ];
  for (const l of summary.logins.filter(
    (l, i, all) => pick.some((p) => l.email.startsWith(p)) && all.findIndex((x) => x.email === l.email) === i,
  )) {
    console.log(`  ${l.email.padEnd(42)} ${l.roles.join(", ")}`);
  }
  if (summary.totpUri)
    console.log(
      `\nTenant and platform admins use TOTP. Add this to an authenticator app:\n  ${summary.totpUri}`,
    );
}

main()
  .then(async () => {
    await disconnectAll();
    await closeRedis();
  })
  .catch(async (error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    await disconnectAll().catch(() => {});
    process.exit(1);
  });
