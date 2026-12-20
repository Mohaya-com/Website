import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { open, parseKeyRing, rewrap, seal } from "./index";

const k1 = randomBytes(32).toString("base64");
const k2 = randomBytes(32).toString("base64");

describe("integration secrets (envelope encryption)", () => {
  it("parses a key ring and picks the active key", () => {
    const ring = parseKeyRing(`old:${k1}, new:${k2}`, undefined);
    expect(ring.active).toBe("new");
    expect(parseKeyRing(`old:${k1},new:${k2}`, "old").active).toBe("old");
    expect(() => parseKeyRing(`bad:${randomBytes(16).toString("base64")}`, undefined)).toThrow(/32 bytes/);
    expect(() => parseKeyRing(`a:${k1}`, "b")).toThrow(/not in SECRETS_KEYRING/);
    expect(() => parseKeyRing(`a:${k1},a:${k2}`, undefined)).toThrow(/twice/);
    expect(() => parseKeyRing("no-colon", undefined)).toThrow();
  });

  it("round-trips a value and never stores it in clear", () => {
    const ring = parseKeyRing(`k1:${k1}`, undefined);
    const env = seal({ value: "s3cret-password" }, "integration:t:c", ring);
    expect(JSON.stringify(env)).not.toContain("s3cret");
    expect(env.kid).toBe("k1");
    expect(open(env, "integration:t:c", ring)).toEqual({ value: "s3cret-password" });
    // Each seal uses a new data key and IV.
    expect(seal({ value: "x" }, "a", ring).data).not.toBe(seal({ value: "x" }, "a", ring).data);
  });

  it("refuses a secret moved to another record or altered", () => {
    const ring = parseKeyRing(`k1:${k1}`, undefined);
    const env = seal({ value: "token" }, "integration:tenant-a:conn-1", ring);
    expect(() => open(env, "integration:tenant-b:conn-1", ring)).toThrow();
    const tampered = { ...env, data: Buffer.from("garbage").toString("base64") };
    expect(() => open(tampered, "integration:tenant-a:conn-1", ring)).toThrow();
    const swappedKid = { ...env, kid: "k1", wrapped: { ...env.wrapped, tag: Buffer.alloc(16).toString("base64") } };
    expect(() => open(swappedKid, "integration:tenant-a:conn-1", ring)).toThrow();
  });

  it("rotates by re-wrapping the data key; the old key can then go", () => {
    const before = parseKeyRing(`k1:${k1}`, undefined);
    const env = seal({ value: "client-secret" }, "aad", before);
    const during = parseKeyRing(`k1:${k1},k2:${k2}`, "k2");
    const rotated = rewrap(env, during);
    expect(rotated.kid).toBe("k2");
    expect(rotated.data).toBe(env.data);
    const after = parseKeyRing(`k2:${k2}`, undefined);
    expect(open(rotated, "aad", after)).toEqual({ value: "client-secret" });
    expect(() => open(env, "aad", after)).toThrow(/k1/);
    // Already on the active key: unchanged.
    expect(rewrap(rotated, during)).toEqual(rotated);
  });
});
