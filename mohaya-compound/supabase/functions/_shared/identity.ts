import { toLatinDigits } from "./digits.ts";

/**
 * Identity numbers (National ID / Iqama) are never stored or logged in plain text.
 *  - hmacIdentity: keyed HMAC-SHA256 (hex) for indexed lookup and duplicate detection.
 *    Same construction as pgcrypto `hmac(value, key, 'sha256')` (key used as UTF-8 bytes).
 *  - encryptIdentity / decryptIdentity: AES-256-GCM, format "v1:<iv b64>:<ciphertext b64>".
 */

export function normalizeIdentityNumber(input: string): string | null {
  const d = toLatinDigits(input).replace(/[\s-]/g, "");
  return /^\d{10}$/.test(d) ? d : null;
}

const enc = new TextEncoder();

function toHex(buf: ArrayBuffer): string {
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function b64(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

function unb64(s: string): Uint8Array<ArrayBuffer> {
  const bin = atob(s);
  const out = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export async function hmacIdentity(key: string, normalizedId: string): Promise<string> {
  if (key.length < 16) throw new Error("identity HMAC key too short");
  const k = await crypto.subtle.importKey("raw", enc.encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return toHex(await crypto.subtle.sign("HMAC", k, enc.encode(normalizedId)));
}

async function aesKey(keyB64: string, usage: KeyUsage[]) {
  const raw = unb64(keyB64);
  if (raw.length !== 32) throw new Error("identity encryption key must be 32 bytes (base64)");
  return crypto.subtle.importKey("raw", raw, { name: "AES-GCM" }, false, usage);
}

export async function encryptIdentity(keyB64: string, plaintext: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(new ArrayBuffer(12)));
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await aesKey(keyB64, ["encrypt"]), enc.encode(plaintext));
  return `v1:${b64(iv)}:${b64(new Uint8Array(ct))}`;
}

export async function decryptIdentity(keyB64: string, token: string): Promise<string> {
  const [v, iv, ct] = token.split(":");
  if (v !== "v1" || !iv || !ct) throw new Error("unsupported identity ciphertext");
  const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(iv) }, await aesKey(keyB64, ["decrypt"]), unb64(ct));
  return new TextDecoder().decode(pt);
}

export function last4(normalizedId: string): string {
  return normalizedId.slice(-4);
}
