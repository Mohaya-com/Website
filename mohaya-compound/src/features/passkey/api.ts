/**
 * Biometric sign-in (Face ID / fingerprint) with passkeys, using Supabase Auth's built-in WebAuthn
 * support. The fingerprint or face never leaves the phone: the device only proves to the server that
 * its owner unlocked a key that was registered after a normal password sign-in.
 */
import { setRememberMe, supabase } from "@/services/supabase";

const ENABLED_KEY = "mohaya.passkey.enabled"; // this device has a passkey for some account
const DISMISSED_KEY = "mohaya.passkey.dismissed"; // user ids that said "not now" on this device
const OFFER_KEY = "mohaya.passkey.offer"; // set after a password sign-in, read once by the prompt

export interface PasskeyItem { id: string; friendly_name?: string; created_at: string; last_used_at?: string | null }

export class PasskeyError extends Error {}

export function passkeySupported(): boolean {
  return typeof window !== "undefined" && typeof window.PublicKeyCredential === "function";
}

/** True when the device has Face ID / Touch ID / fingerprint / Windows Hello ready. */
export async function biometricAvailable(): Promise<boolean> {
  if (!passkeySupported()) return false;
  try {
    return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
  } catch {
    return false;
  }
}

function errorCode(err: unknown): string {
  const e = err as { name?: string; code?: string; message?: string } | null;
  const s = `${e?.name ?? ""} ${e?.code ?? ""} ${e?.message ?? ""}`;
  if (/NotAllowed|ABORT|cancel/i.test(s)) return "CANCELLED";
  if (/passkey_disabled|not enabled|webauthn_disabled/i.test(s)) return "NOT_ENABLED";
  if (/not.*found|no passkey|credential/i.test(s)) return "NOT_FOUND";
  if (/fetch|network/i.test(s)) return "NETWORK";
  return "UNKNOWN";
}

export async function signInWithBiometric(): Promise<void> {
  setRememberMe(true); // a passkey only exists on a personal device the owner unlocks
  const { error } = await supabase().auth.signInWithPasskey();
  if (error) throw new PasskeyError(errorCode(error));
  markEnabledHere();
}

/** Does the signed-in admin still need the authenticator code (MFA) after a passkey sign-in? */
export async function needsMfaStep(): Promise<boolean> {
  const { data } = await supabase().auth.mfa.getAuthenticatorAssuranceLevel();
  return data?.nextLevel === "aal2" && data.currentLevel !== "aal2";
}

export function deviceLabel(): string {
  const ua = navigator.userAgent;
  const device = /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" : /Android/.test(ua) ? "Android" : /Mac/.test(ua) ? "Mac" : /Windows/.test(ua) ? "Windows" : "Device";
  const browser = /Edg\//.test(ua) ? "Edge" : /CriOS|Chrome\//.test(ua) ? "Chrome" : /FxiOS|Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "";
  return browser ? `${device} · ${browser}` : device;
}

export async function enableBiometric(): Promise<void> {
  const { data, error } = await supabase().auth.registerPasskey();
  if (error) throw new PasskeyError(errorCode(error));
  const id = (data as { id?: string } | null)?.id;
  if (id) await supabase().auth.passkey.update({ passkeyId: id, friendlyName: deviceLabel() }).catch(() => {});
  markEnabledHere();
}

export async function listPasskeys(): Promise<PasskeyItem[]> {
  const { data, error } = await supabase().auth.passkey.list();
  if (error) throw new PasskeyError(errorCode(error));
  return ((data as unknown as PasskeyItem[]) ?? []).slice().sort((a, b) => b.created_at.localeCompare(a.created_at));
}

export async function removePasskey(id: string): Promise<void> {
  const { error } = await supabase().auth.passkey.delete({ passkeyId: id });
  if (error) throw new PasskeyError(errorCode(error));
}

function markEnabledHere() {
  try { localStorage.setItem(ENABLED_KEY, "1"); } catch { /* ignore */ }
}
export function enabledHere(): boolean {
  try { return localStorage.getItem(ENABLED_KEY) === "1"; } catch { return false; }
}
export function clearEnabledHere() {
  try { localStorage.removeItem(ENABLED_KEY); } catch { /* ignore */ }
}

export function queueOffer() {
  try { sessionStorage.setItem(OFFER_KEY, "1"); } catch { /* ignore */ }
}
export function takeOffer(): boolean {
  try {
    const v = sessionStorage.getItem(OFFER_KEY) === "1";
    sessionStorage.removeItem(OFFER_KEY);
    return v;
  } catch { return false; }
}
export function dismissedFor(userId: string): boolean {
  try { return (JSON.parse(localStorage.getItem(DISMISSED_KEY) ?? "[]") as string[]).includes(userId); } catch { return false; }
}
export function dismissFor(userId: string) {
  try {
    const list = new Set(JSON.parse(localStorage.getItem(DISMISSED_KEY) ?? "[]") as string[]);
    list.add(userId);
    localStorage.setItem(DISMISSED_KEY, JSON.stringify([...list]));
  } catch { /* ignore */ }
}
