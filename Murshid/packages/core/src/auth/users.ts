import { db } from "@murshid/db";
import { newId } from "@murshid/shared";
import { randomBytes } from "node:crypto";
import { hashPassword, symmetricEncrypt } from "better-auth/crypto";

/**
 * Creates a user with an email and password the way Better Auth stores them (a "credential"
 * account with a scrypt hash). Public sign-up is disabled: admins, the seed and SSO create users.
 */
export async function createCredentialUser(input: {
  email: string;
  name: string;
  password: string;
  locale?: "ar" | "en";
  id?: string;
}): Promise<string> {
  const id = input.id ?? newId();
  const password = await hashPassword(input.password);
  await db("app").$transaction(async (tx) => {
    await tx.user.create({
      data: {
        id,
        email: input.email.trim().toLowerCase(),
        name: input.name,
        emailVerified: true,
        locale: input.locale ?? null,
      },
    });
    await tx.account.create({
      data: { id: newId(), userId: id, accountId: id, providerId: "credential", password },
    });
  });
  return id;
}

/**
 * Enrols a user in TOTP with a known secret, stored the way Better Auth's two-factor plugin
 * stores it (encrypted with BETTER_AUTH_SECRET). Used only by the demo seed so that the demo
 * accounts can be added to an authenticator app; real users enrol themselves.
 */
export async function enrollTotpForDemo(
  userId: string,
  rawSecret: string,
  authSecret: string,
): Promise<void> {
  const codes = Array.from({ length: 10 }, () => randomBytes(5).toString("hex").toUpperCase()).map(
    (c) => `${c.slice(0, 5)}-${c.slice(5)}`,
  );
  const secret = await symmetricEncrypt({ key: authSecret, data: rawSecret });
  const backupCodes = await symmetricEncrypt({ key: authSecret, data: JSON.stringify(codes) });
  await db("app").$transaction(async (tx) => {
    await tx.twoFactor.deleteMany({ where: { userId } });
    await tx.twoFactor.create({ data: { id: newId(), userId, secret, backupCodes, verified: true } });
    await tx.user.update({ where: { id: userId }, data: { twoFactorEnabled: true } });
  });
}
