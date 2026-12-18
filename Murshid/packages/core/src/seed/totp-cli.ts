/**
 * Prints the current TOTP code for the seeded demo admins (SEED_TOTP_SECRET), for demos
 * without an authenticator app. Development only.
 *
 *   pnpm demo:totp
 */
import { base32Encode, totp } from "../auth";

if (process.env.NODE_ENV === "production") {
  console.error("Not available in production.");
  process.exit(1);
}
const secret = process.env.SEED_TOTP_SECRET?.trim();
if (!secret) {
  console.error("SEED_TOTP_SECRET is not set, so the demo admins have no TOTP enrolled.");
  process.exit(1);
}
const now = Date.now();
console.log(`${totp(base32Encode(secret), now)}  (valid for ${30 - (Math.floor(now / 1000) % 30)} s)`);
