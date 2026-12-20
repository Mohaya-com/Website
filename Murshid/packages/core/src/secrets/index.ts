import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { z } from "zod";
import { config } from "../config";
import { ValidationError } from "../errors";

/**
 * Envelope encryption for integration secrets (ARCHITECTURE §18, ADR 0025).
 *
 * Each secret gets its own random 256-bit data key. The secret is encrypted with AES-256-GCM
 * under that key, with additional authenticated data that names the record it belongs to, so a
 * ciphertext copied to another row or tenant fails to open. The data key is then wrapped (also
 * AES-256-GCM) by the active key-encryption key from the deployment's key ring
 * (SECRETS_KEYRING, from the secret store in production). Rotating means adding a new key,
 * making it active and re-wrapping the data keys (`pnpm secrets:rotate`); the secrets
 * themselves are not re-encrypted, and old keys can be removed once nothing uses them.
 */

export const EnvelopeSchema = z.object({
  v: z.literal(1),
  /** Id of the key-encryption key that wrapped the data key. */
  kid: z.string().min(1),
  iv: z.string(),
  tag: z.string(),
  data: z.string(),
  wrapped: z.object({ iv: z.string(), tag: z.string(), data: z.string() }),
});
export type Envelope = z.infer<typeof EnvelopeSchema>;

export interface KeyRing {
  active: string;
  keys: Map<string, Buffer>;
}

const KID = /^[A-Za-z0-9_-]{1,40}$/;

/** Parses "kid:base64key,kid2:base64key". Every key must be 32 bytes. */
export function parseKeyRing(spec: string, active: string | undefined): KeyRing {
  const keys = new Map<string, Buffer>();
  for (const part of spec.split(",").map((s) => s.trim()).filter(Boolean)) {
    const i = part.indexOf(":");
    const kid = i > 0 ? part.slice(0, i) : "";
    if (!KID.test(kid)) throw new Error("SECRETS_KEYRING: each entry is <key id>:<base64 key>");
    const key = Buffer.from(part.slice(i + 1), "base64");
    if (key.length !== 32) throw new Error(`SECRETS_KEYRING: key ${kid} must be 32 bytes (openssl rand -base64 32)`);
    if (keys.has(kid)) throw new Error(`SECRETS_KEYRING: key ${kid} appears twice`);
    keys.set(kid, key);
  }
  if (!keys.size) throw new Error("SECRETS_KEYRING has no keys");
  const chosen = active ?? [...keys.keys()].at(-1)!;
  if (!keys.has(chosen)) throw new Error(`SECRETS_ACTIVE_KEY ${chosen} is not in SECRETS_KEYRING`);
  return { active: chosen, keys };
}

let ring: KeyRing | null | undefined;

/** The deployment's key ring, or null when none is configured (then no secret can be stored). */
export function keyRing(): KeyRing | null {
  if (ring !== undefined) return ring;
  const cfg = config();
  if (!cfg.SECRETS_KEYRING) return (ring = null);
  ring = parseKeyRing(cfg.SECRETS_KEYRING, cfg.SECRETS_ACTIVE_KEY);
  if (cfg.NODE_ENV === "production") {
    for (const [kid, key] of ring.keys) {
      if (key.toString("utf8").startsWith("dev-only")) throw new Error(`SECRETS_KEYRING key ${kid} still has the development value`);
    }
  }
  return ring;
}

/** For tests that change the environment. */
export function resetKeyRing(): void {
  ring = undefined;
}

function requireRing(): KeyRing {
  const r = keyRing();
  if (!r) throw new ValidationError("Integration secrets need SECRETS_KEYRING to be configured on the server");
  return r;
}

function gcmSeal(key: Buffer, plain: Buffer, aad: string): { iv: string; tag: string; data: string } {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(aad, "utf8"));
  const data = Buffer.concat([cipher.update(plain), cipher.final()]);
  return { iv: iv.toString("base64"), tag: cipher.getAuthTag().toString("base64"), data: data.toString("base64") };
}

function gcmOpen(key: Buffer, box: { iv: string; tag: string; data: string }, aad: string): Buffer {
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(box.iv, "base64"));
  decipher.setAAD(Buffer.from(aad, "utf8"));
  decipher.setAuthTag(Buffer.from(box.tag, "base64"));
  return Buffer.concat([decipher.update(Buffer.from(box.data, "base64")), decipher.final()]);
}

/** Encrypts a JSON value. `aad` names the owner (e.g. "integration:<tenant>:<connection>"). */
export function seal(value: unknown, aad: string, keys: KeyRing = requireRing()): Envelope {
  const dataKey = randomBytes(32);
  try {
    const body = gcmSeal(dataKey, Buffer.from(JSON.stringify(value), "utf8"), aad);
    const wrapped = gcmSeal(keys.keys.get(keys.active)!, dataKey, `kek:${keys.active}`);
    return { v: 1, kid: keys.active, ...body, wrapped };
  } finally {
    dataKey.fill(0);
  }
}

function unwrap(envelope: Envelope, keys: KeyRing): Buffer {
  const kek = keys.keys.get(envelope.kid);
  if (!kek) throw new Error(`Secret was wrapped with key ${envelope.kid}, which is not in SECRETS_KEYRING`);
  return gcmOpen(kek, envelope.wrapped, `kek:${envelope.kid}`);
}

/** Decrypts an envelope sealed with the same `aad`. Throws when it was altered or moved. */
export function open<T = unknown>(raw: unknown, aad: string, keys: KeyRing = requireRing()): T {
  const envelope = EnvelopeSchema.parse(raw);
  const dataKey = unwrap(envelope, keys);
  try {
    return JSON.parse(gcmOpen(dataKey, envelope, aad).toString("utf8")) as T;
  } finally {
    dataKey.fill(0);
  }
}

/** Re-wraps the data key under the active key (rotation). The encrypted secret is unchanged. */
export function rewrap(raw: unknown, keys: KeyRing = requireRing()): Envelope {
  const envelope = EnvelopeSchema.parse(raw);
  if (envelope.kid === keys.active) return envelope;
  const dataKey = unwrap(envelope, keys);
  try {
    return { ...envelope, kid: keys.active, wrapped: gcmSeal(keys.keys.get(keys.active)!, dataKey, `kek:${keys.active}`) };
  } finally {
    dataKey.fill(0);
  }
}
