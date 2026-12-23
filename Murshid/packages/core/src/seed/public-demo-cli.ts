/**
 * The fictional demo on a server that is reachable from the internet
 * (deploy/single-server, docs/ops/SINGLE-SERVER.md). `pnpm db:seed` refuses production; this is the
 * deliberate exception, and it is stricter:
 *
 * - SEED_PASSWORD and SEED_TOTP_SECRET are required, and the ones documented for development are
 *   refused;
 * - it never adds demo data next to a real organisation;
 * - every privileged demo account (platform and tenant administrators, CIO, CRO, PMO) is enrolled in
 *   two-step verification with this server's secret, so nobody who has only the password can
 *   enrol their own phone on it.
 *
 *   node --import tsx src/seed/public-demo-cli.ts                  seed; safe to run again
 *   node --import tsx src/seed/public-demo-cli.ts --code           the current two-step code
 *   node --import tsx src/seed/public-demo-cli.ts --reset-access   every demo person back to
 *                                     SEED_PASSWORD and SEED_TOTP_SECRET; the demo data stays
 */
import { db, disconnectAll, withTenant } from "@murshid/db";
import { SYSTEM_ROLES, type SystemRoleKey } from "@murshid/shared";
import { hashPassword, verifyPassword } from "better-auth/crypto";
import { base32Encode, closeRedis, enrollTotpForDemo, redisClient, redisLockout, totp } from "../auth";
import { config } from "../config";
import {
  CONSULTANT,
  CONSULTANT_DOMAIN,
  DEMO_BANK_PEOPLE,
  DEMO_DOMAIN,
  PLATFORM_ADMIN,
  SECOND_DOMAIN,
  SECOND_TENANT_PEOPLE,
} from "./data";
import { seed } from "./index";

const DEMO_SLUG = /^(demo-bank|sample-finance|peer-bank-[a-g])$/;

function secrets(): { password: string; totpSecret: string } {
  const password = process.env.SEED_PASSWORD ?? "";
  const totpSecret = process.env.SEED_TOTP_SECRET ?? "";
  if (password.length < 16 || /murshid|demo/i.test(password))
    throw new Error("SEED_PASSWORD must be random, at least 16 characters, and not the documented one.");
  if (!/^[\x21-\x7e]{20,}$/.test(totpSecret) || totpSecret === password)
    throw new Error("SEED_TOTP_SECRET must be random and at least 20 characters.");
  return { password, totpSecret };
}

async function demoTenants(): Promise<Array<{ id: string; slug: string }>> {
  const tenants = await withTenant(
    { tenantId: null, actorType: "system" },
    (tx) =>
      tx.$queryRaw<Array<{ id: string; slug: string }>>`SELECT id, slug FROM app.platform_list_tenants()`,
    { role: "platform" },
  );
  const real = tenants.filter((t) => !DEMO_SLUG.test(t.slug));
  if (real.length)
    throw new Error(
      `This server holds a real organisation (${real.map((t) => t.slug).join(", ")}): the demo commands don't work here.`,
    );
  return tenants;
}

/**
 * seed() leaves a tenant that exists as it is, so it can't finish a run that was cut off. It fills
 * demo-bank first and sample-finance last: the demo is whole once sample-finance has its people.
 */
async function refuseHalfDemo(tenants: Array<{ id: string; slug: string }>): Promise<void> {
  if (!tenants.length) return;
  const last = tenants.find((t) => t.slug === "sample-finance");
  const members = last
    ? await withTenant({ tenantId: last.id, actorType: "system" }, (tx) => tx.tenantMembership.count())
    : 0;
  if (!members)
    throw new Error(
      'An earlier run was interrupted, so the demo is incomplete. Start over: follow "From demo to ' +
        'your own organisation" in the guide (docs/ops/SINGLE-SERVER.md), then run ./manage.sh demo again.',
    );
}

/** Everyone the seed creates, and whether one of their roles needs two-step verification. */
function demoPeople(): Array<{ email: string; privileged: boolean }> {
  const people = [
    ...DEMO_BANK_PEOPLE.map((p) => ({ person: p, domain: DEMO_DOMAIN })),
    ...SECOND_TENANT_PEOPLE.map((p) => ({ person: p, domain: SECOND_DOMAIN })),
    { person: CONSULTANT, domain: CONSULTANT_DOMAIN },
  ].map(({ person, domain }) => ({
    email: `${person.handle}@${domain}`,
    privileged: person.roles.some(
      (r) => SYSTEM_ROLES[(typeof r === "string" ? r : r.role) as SystemRoleKey].privileged,
    ),
  }));
  return [{ email: PLATFORM_ADMIN.email, privileged: true }, ...people];
}

async function enrolPrivileged(totpSecret: string): Promise<string[]> {
  const emails = demoPeople()
    .filter((p) => p.privileged)
    .map((p) => p.email);
  const users = await db("app").user.findMany({ where: { email: { in: emails } }, select: { id: true } });
  for (const user of users) await enrollTotpForDemo(user.id, totpSecret, config().BETTER_AUTH_SECRET);
  return emails;
}

/**
 * After a guest changed a shared account's password or enrolled their own phone on it, or after the
 * password got out: every demo person is back to this server's secrets, and signed out everywhere.
 */
async function resetAccess(password: string, totpSecret: string): Promise<void> {
  const emails = demoPeople().map((p) => p.email);
  const users = await db("app").user.findMany({
    where: { email: { in: emails } },
    select: { id: true, email: true },
  });
  if (!users.length) throw new Error("There is no demo on this server yet. Run: ./manage.sh demo");
  const lockout = redisLockout(redisClient(config().REDIS_URL), { maxAttempts: 1, windowMinutes: 1 });
  for (const { id, email } of users) {
    const hash = await hashPassword(password);
    await db("app").$transaction(async (tx) => {
      await tx.account.updateMany({
        where: { userId: id, providerId: "credential" },
        data: { password: hash },
      });
      await tx.twoFactor.deleteMany({ where: { userId: id } });
      await tx.user.update({ where: { id }, data: { twoFactorEnabled: false } });
      await tx.session.deleteMany({ where: { userId: id } });
    });
    await lockout.reset(email);
  }
  await enrolPrivileged(totpSecret);
  // Accounts an administrator added by hand don't use the shared password: only name them.
  const others = await db("app").user.findMany({
    where: { email: { notIn: emails } },
    select: { email: true },
  });
  console.log(`${users.length} demo people are back to this server's password, and signed out everywhere.`);
  if (others.length)
    console.log(
      `Not changed, because they aren't part of the demo: ${others.map((u) => u.email).join(", ")}`,
    );
}

function showAccess(password: string, key: string): void {
  console.log(`
  Password of every demo person:   ${password}
  Two-step key (authenticator app): ${key}

These accounts also need a six-digit code, from that key or from ./manage.sh demo-code:
${demoPeople()
  .filter((p) => p.privileged)
  .map((p) => `  ${p.email}`)
  .join("\n")}

These need the password only, for example:
  lama.alsubaie@demobank.example       control owner
  tariq.alzahrani@demobank.example     reviewer
  mona.alhajri@demobank.example        service desk

Give the password only to people you are showing the demo to, and keep the two-step key to yourself.`);
}

async function main() {
  const { password, totpSecret } = secrets();
  const key = base32Encode(totpSecret);
  if (process.argv.includes("--code")) {
    const now = Date.now();
    console.log(`${totp(key, now)}  (valid for ${30 - (Math.floor(now / 1000) % 30)} more seconds)`);
    return;
  }
  const tenants = await demoTenants();
  await refuseHalfDemo(tenants);
  if (process.argv.includes("--reset-access")) {
    await resetAccess(password, totpSecret);
    showAccess(password, key);
    return;
  }
  await seed({ password, totpSecret, log: (m) => console.log(m) });
  await enrolPrivileged(totpSecret);

  if (tenants.length) {
    const admin = await db("app").account.findFirst({
      where: { providerId: "credential", user: { email: PLATFORM_ADMIN.email } },
      select: { password: true },
    });
    if (!admin?.password || !(await verifyPassword({ hash: admin.password, password }))) {
      console.log("\nThe demo was already here, with another password than SEED_PASSWORD in .env.");
      console.log("To put the one from .env in place, run: ./manage.sh demo-reset-access");
      return;
    }
    console.log(`\nThe demo was already here at ${config().APP_URL}, and its data is as it was.`);
  } else console.log(`\nThe demo is ready at ${config().APP_URL}. Write these down:`);
  showAccess(password, key);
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
