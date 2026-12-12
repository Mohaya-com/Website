import { fail, type HandlerResult } from "./http.ts";
import { firstIssue, registerSchema } from "./schemas.ts";
import { encryptIdentity, hmacIdentity, last4 } from "./identity.ts";

export interface RegisterDeps {
  rateLimit(bucket: string, max: number, windowSeconds: number): Promise<boolean>;
  createAuthUser(email: string, password: string): Promise<string>; // returns user id
  deleteAuthUser(id: string): Promise<void>;
  registerResident(args: {
    userId: string; villaNumber: string; fullName: string; mobile: string;
    idHmac: string; idCipher: string | null; idLast4: string;
  }): Promise<void>; // throws Error whose message is a DB error code (hint)
  randomId(): string;
  hmacKey: string;
  encKey: string | null;
}

/** Codes from register_resident that are safe to return to the user. */
const PASS_THROUGH = new Set([
  "VILLA_NOT_FOUND", "VILLA_ALREADY_REGISTERED", "VILLA_REGISTRATION_PENDING",
]);

export async function handleRegister(raw: unknown, ip: string, deps: RegisterDeps): Promise<HandlerResult> {
  if (!(await deps.rateLimit(`register:ip:${ip}`, 5, 60 * 60))) return fail(429, "RATE_LIMITED");

  const parsed = registerSchema.safeParse(raw);
  if (!parsed.success) return fail(400, firstIssue(parsed.error));
  const d = parsed.data;

  const idHmac = await hmacIdentity(deps.hmacKey, d.nationalId);
  const idCipher = deps.encKey ? await encryptIdentity(deps.encKey, d.nationalId) : null;

  const userId = await deps.createAuthUser(`${deps.randomId()}@accounts.mohaya.invalid`, d.password);
  try {
    await deps.registerResident({
      userId, villaNumber: d.villaNumber, fullName: d.fullName, mobile: d.mobile,
      idHmac, idCipher, idLast4: last4(d.nationalId),
    });
  } catch (e) {
    await deps.deleteAuthUser(userId);
    const code = e instanceof Error ? e.message : "";
    if (PASS_THROUGH.has(code)) return fail(409, code);
    // Never confirm whether an identity number is already known (privacy / enumeration).
    if (code === "IDENTITY_ALREADY_REGISTERED") return fail(409, "CONTACT_MANAGEMENT");
    return fail(500, "REGISTRATION_FAILED");
  }
  return { status: 201, body: { status: "pending" } };
}
