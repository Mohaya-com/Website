import { fail, type HandlerResult } from "./http.ts";
import { deliveryWorkerSchema, firstIssue } from "./schemas.ts";
import { encryptIdentity, hmacIdentity, last4 } from "./identity.ts";

export interface DeliveryWorkerDeps {
  /** RPC calls run with the guard's own JWT, so the database decides who may do what. */
  rpc(name: string, args: Record<string, unknown>): Promise<{ data: unknown; code: string | null }>;
  hmacKey: () => string;
  encKey: string | null;
  /** Per-guard throttle for identity lookups and registrations (limits enumeration of identity numbers). */
  rateLimit(bucket: string, max: number, windowSeconds: number): Promise<boolean>;
  callerKey: string;
}

export const WORKER_LIMITS = { max: 60, windowSeconds: 10 * 60 } as const;

const PASS_THROUGH = new Set(["FORBIDDEN", "IDENTITY_CAPTURE_DISABLED", "NAME_TOO_SHORT", "INVALID_MOBILE"]);

/** Identity numbers are hashed/encrypted here and never sent to the database or logged in plain text. */
export async function handleDeliveryWorker(raw: unknown, deps: DeliveryWorkerDeps): Promise<HandlerResult> {
  const parsed = deliveryWorkerSchema.safeParse(raw);
  if (!parsed.success) return fail(400, firstIssue(parsed.error));
  const d = parsed.data;
  if (!(await deps.rateLimit(`worker:${deps.callerKey}`, WORKER_LIMITS.max, WORKER_LIMITS.windowSeconds))) return fail(429, "RATE_LIMITED");

  if (d.action === "lookup") {
    const r = await deps.rpc("find_worker_by_identity", { p_compound: d.compoundId, p_id_hmac: await hmacIdentity(deps.hmacKey(), d.nationalId) });
    if (r.code) return fail(r.code === "FORBIDDEN" ? 403 : 500, r.code === "FORBIDDEN" ? "FORBIDDEN" : "LOOKUP_FAILED");
    return { status: 200, body: { worker: r.data ?? null } };
  }

  const id = d.nationalId;
  const r = await deps.rpc("create_delivery_worker", {
    p_compound: d.compoundId,
    p_full_name: d.fullName,
    p_id_hmac: id ? await hmacIdentity(deps.hmacKey(), id) : null,
    p_id_cipher: id && deps.encKey ? await encryptIdentity(deps.encKey, id) : null,
    p_id_last4: id ? last4(id) : null,
    p_id_expiry: d.idExpiry || null,
    p_mobile: d.mobile ?? null,
  });
  if (r.code) {
    if (PASS_THROUGH.has(r.code)) return fail(r.code === "FORBIDDEN" ? 403 : 409, r.code);
    return fail(500, "CREATE_FAILED");
  }
  return { status: 201, body: { worker: r.data } };
}
