/**
 * `pnpm load:amplify`: grows Demo Bank to load-test volumes in a database made for load tests
 * (docs/load/README.md). Point DATABASE_OWNER_URL at that copy; the run refuses any database whose
 * name doesn't contain "load".
 *
 *   DATABASE_OWNER_URL=postgresql://…/murshid_load pnpm load:amplify [--tasks 50000] [--incidents 86000]
 *     [--requests 12000] [--changes 2000] [--members 200]
 */
import { disconnectAll } from "@murshid/db";
import { closeRedis } from "../auth";
import { amplifyDemoBank, DEFAULT_TARGETS, type LoadTargets } from "./load";

function arg(name: keyof LoadTargets): number {
  const at = process.argv.indexOf(`--${name}`);
  const value = at >= 0 ? Number(process.argv[at + 1]) : DEFAULT_TARGETS[name];
  if (!Number.isInteger(value) || value < 0) throw new Error(`--${name} must be a whole number`);
  return value;
}

async function main() {
  const targets: LoadTargets = { tasks: arg("tasks"), incidents: arg("incidents"), requests: arg("requests"), changes: arg("changes"), members: arg("members") };
  console.log(`Growing Demo Bank to ${JSON.stringify(targets)}…`);
  const report = await amplifyDemoBank(targets, { log: (line) => console.log(line) });
  console.log(`Done on ${report.database}: ${JSON.stringify(report.counts)}`);
}

main()
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeRedis().catch(() => {});
    await disconnectAll().catch(() => {});
  });
