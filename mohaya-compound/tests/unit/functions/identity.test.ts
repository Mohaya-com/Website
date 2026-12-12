import { describe, expect, it } from "vitest";
import { decryptIdentity, encryptIdentity, hmacIdentity, normalizeIdentityNumber } from "../../../supabase/functions/_shared/identity.ts";
import * as fnDigits from "../../../supabase/functions/_shared/digits.ts";
import * as appDigits from "@/lib/digits";

const KEY = btoa(String.fromCharCode(...new Uint8Array(32).fill(7)));

describe("identity protection", () => {
  it("normalises Arabic digits and rejects bad lengths", () => {
    expect(normalizeIdentityNumber("١٠١٢٣٤٥٦٧٨")).toBe("1012345678");
    expect(normalizeIdentityNumber("10-1234-5678")).toBe("1012345678");
    expect(normalizeIdentityNumber("12345")).toBeNull();
  });

  it("HMAC is deterministic, keyed and matches pgcrypto hmac()", async () => {
    const a = await hmacIdentity("dev-only-identity-hmac-key-not-secret", "9000000027");
    expect(a).toBe(await hmacIdentity("dev-only-identity-hmac-key-not-secret", "9000000027"));
    expect(a).not.toBe(await hmacIdentity("another-key-of-sufficient-length", "9000000027"));
    // Value computed by PostgreSQL: encode(hmac('9000000027','dev-only-identity-hmac-key-not-secret','sha256'),'hex')
    expect(a).toBe("cfd2b0478f89709b5b27ebcbc382a518473526a9c9bac8435c9f375ced887bd5");
  });

  it("AES-GCM round-trips and uses a fresh IV each time", async () => {
    const c1 = await encryptIdentity(KEY, "9000000027");
    const c2 = await encryptIdentity(KEY, "9000000027");
    expect(c1).not.toBe(c2);
    expect(c1).not.toContain("9000000027");
    expect(await decryptIdentity(KEY, c1)).toBe("9000000027");
  });

  it("rejects tampered ciphertext", async () => {
    const c = await encryptIdentity(KEY, "9000000027");
    const [v, iv, ct] = c.split(":");
    const flipped = ct!.slice(0, -2) + (ct!.slice(-2) === "AA" ? "AB" : "AA");
    await expect(decryptIdentity(KEY, `${v}:${iv}:${flipped}`)).rejects.toThrow();
  });

  it("edge-function digit helpers match the app's", () => {
    for (const s of ["٠٥٠١٢٣٤٥٦٧", "+966 50 123 4567", "۰۵۰۱۲۳۴۵۶۷", "abc"]) {
      expect(fnDigits.toLatinDigits(s)).toBe(appDigits.toLatinDigits(s));
      expect(fnDigits.normalizeSaudiMobile(s)).toBe(appDigits.normalizeSaudiMobile(s));
    }
  });
});
