import { describe, expect, it, vi } from "vitest";
import { handleDeliveryWorker, type DeliveryWorkerDeps } from "../../../supabase/functions/_shared/delivery-worker.ts";

const C = "00000000-0000-4000-8000-000000000001";
function deps(over: Partial<DeliveryWorkerDeps> = {}): DeliveryWorkerDeps {
  return {
    rpc: vi.fn(async () => ({ data: { id: "w1" }, code: null })),
    hmacKey: () => "dev-only-identity-hmac-key-not-secret",
    encKey: null,
    rateLimit: vi.fn(async () => true),
    callerKey: "guard-1",
    ...over,
  };
}

describe("delivery-worker handler", () => {
  it("lookup sends only the HMAC, never the identity number", async () => {
    const d = deps();
    const r = await handleDeliveryWorker({ action: "lookup", compoundId: C, nationalId: "٩١٠٠٠٠٠٠٠١" }, d);
    expect(r).toEqual({ status: 200, body: { worker: { id: "w1" } } });
    const [name, args] = vi.mocked(d.rpc).mock.calls[0]!;
    expect(name).toBe("find_worker_by_identity");
    expect(JSON.stringify(args)).not.toContain("9100000001");
    expect(args.p_id_hmac).toMatch(/^[0-9a-f]{64}$/);
  });

  it("create without an identity number sends nulls", async () => {
    const d = deps();
    const r = await handleDeliveryWorker({ action: "create", compoundId: C, fullName: "  Test Worker  " }, d);
    expect(r.status).toBe(201);
    expect(vi.mocked(d.rpc).mock.calls[0]![1]).toEqual({
      p_compound: C, p_full_name: "Test Worker", p_id_hmac: null, p_id_cipher: null, p_id_last4: null, p_id_expiry: null, p_mobile: null,
    });
  });

  it("create with identity sends HMAC + last 4 only", async () => {
    const d = deps();
    await handleDeliveryWorker({ action: "create", compoundId: C, fullName: "Test Worker", nationalId: "9100000001", idExpiry: "2028-01-01" }, d);
    const args = vi.mocked(d.rpc).mock.calls[0]![1];
    expect(args).toMatchObject({ p_id_last4: "0001", p_id_expiry: "2028-01-01", p_id_cipher: null });
    expect(JSON.stringify(args)).not.toContain("9100000001");
  });

  it("create normalises an optional mobile and rejects a bad one", async () => {
    const d = deps();
    await handleDeliveryWorker({ action: "create", compoundId: C, fullName: "Test Worker", nationalId: "9100000001", mobile: "٠٥٥٠٠٠٠٠٠١" }, d);
    expect(vi.mocked(d.rpc).mock.calls[0]![1]).toMatchObject({ p_mobile: "+966550000001" });
    const none = deps();
    await handleDeliveryWorker({ action: "create", compoundId: C, fullName: "Test Worker", mobile: "" }, none);
    expect(vi.mocked(none.rpc).mock.calls[0]![1]).toMatchObject({ p_mobile: null });
    expect((await handleDeliveryWorker({ action: "create", compoundId: C, fullName: "Test Worker", mobile: "12345" }, deps())).body).toEqual({ error: "INVALID_MOBILE" });
  });

  it("validates input and maps database refusals", async () => {
    expect((await handleDeliveryWorker({ action: "lookup", compoundId: C, nationalId: "123" }, deps())).body).toEqual({ error: "INVALID_NATIONAL_ID" });
    expect((await handleDeliveryWorker({ action: "create", compoundId: C, fullName: "ab" }, deps())).body).toEqual({ error: "NAME_TOO_SHORT" });
    expect((await handleDeliveryWorker({ action: "nope" }, deps())).status).toBe(400);
    const refused = deps({ rpc: vi.fn(async () => ({ data: null, code: "IDENTITY_CAPTURE_DISABLED" })) });
    expect(await handleDeliveryWorker({ action: "create", compoundId: C, fullName: "Test Worker", nationalId: "9100000001" }, refused))
      .toEqual({ status: 409, body: { error: "IDENTITY_CAPTURE_DISABLED" } });
    const broken = deps({ rpc: vi.fn(async () => ({ data: null, code: "some internal error" })) });
    expect((await handleDeliveryWorker({ action: "create", compoundId: C, fullName: "Test Worker" }, broken)).body).toEqual({ error: "CREATE_FAILED" });
  });
  it("throttles each guard before touching identity data", async () => {
    const dp = deps({ rateLimit: vi.fn(async () => false) });
    const r = await handleDeliveryWorker({ action: "lookup", compoundId: C, nationalId: "1987654322" }, dp);
    expect(r).toEqual({ status: 429, body: { error: "RATE_LIMITED" } });
    expect(dp.rateLimit).toHaveBeenCalledWith("worker:guard-1", 60, 600);
    expect(dp.rpc).not.toHaveBeenCalled();
  });
});
