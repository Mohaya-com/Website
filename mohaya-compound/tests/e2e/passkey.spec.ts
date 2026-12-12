import { expect, test } from "@playwright/test";
import { horizontalOverflow, mockBackend, setLang, signIn } from "./mock-backend";

// Biometric sign-in uses Supabase passkeys. The WebAuthn ceremony itself needs a real device;
// these tests cover the screens and the calls they make (synthetic data only).
test.describe("biometric sign-in (passkeys)", () => {
  test("login: the biometric button sits under the password form until this device has a passkey", async ({ page }) => {
    await setLang(page, "en");
    await mockBackend(page);
    await page.goto("/login?role=guard");
    const bio = page.getByRole("button", { name: "Sign in with Face ID / fingerprint" });
    await expect(bio).toBeVisible();
    await expect(page.getByText("or with your password")).toHaveCount(0);
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  });

  test("login: once enabled on this device, biometric comes first and the password stays available", async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("mohaya.passkey.enabled", "1"));
    await setLang(page, "en");
    await mockBackend(page);
    await page.goto("/login?role=guard");
    await expect(page.getByText("or with your password")).toBeVisible();
    const bioBox = await page.getByRole("button", { name: "Sign in with Face ID / fingerprint" }).boundingBox();
    const pwBox = await page.getByRole("radiogroup", { name: "Account type" }).boundingBox();
    expect(bioBox!.y).toBeLessThan(pwBox!.y);
  });

  test("profile: lists devices and removes one", async ({ page }) => {
    await signIn(page, "RESIDENT");
    const calls = await mockBackend(page, {
      role: "RESIDENT",
      passkeys: [
        { id: "pk1", friendly_name: "iPhone · Safari", created_at: "2026-12-09T08:00:00Z" },
        { id: "pk2", friendly_name: "iPad · Safari", created_at: "2026-11-22T08:00:00Z" },
      ],
    });
    await page.goto("/resident/profile");
    const card = page.getByRole("region", { name: "Face ID / fingerprint sign-in" });
    await expect(card.getByText("iPhone · Safari")).toBeVisible();
    await card.getByRole("button", { name: "Remove iPad · Safari" }).click();
    await expect(card.getByText("iPad · Safari")).toHaveCount(0);
    expect(calls.some((c) => c.path === "/auth/v1/passkeys/pk2")).toBe(true);
  });

  test("offer after a password sign-in appears once and 'Not now' is remembered", async ({ page }) => {
    await page.addInitScript(() => {
      sessionStorage.setItem("mohaya.passkey.offer", "1");
      PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable = async () => true;
    });
    await signIn(page, "SECURITY_GUARD");
    await mockBackend(page, { role: "SECURITY_GUARD" });
    await page.goto("/guard");
    const dialog = page.getByRole("dialog", { name: "Sign in with one touch next time" });
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Not now" }).click();
    await expect(dialog).toHaveCount(0);
    const dismissed = await page.evaluate(() => localStorage.getItem("mohaya.passkey.dismissed"));
    expect(JSON.parse(dismissed ?? "[]").length).toBe(1);
  });
});
