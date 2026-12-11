# Test Plan

## Levels
| Level | Tool | Where |
|---|---|---|
| Unit | Vitest + Testing Library | `tests/unit`, pure helpers in `src/lib` |
| Database / RLS | SQL tests run with psql against Postgres 16 + auth shim | `supabase/tests` (Phase 2) |
| Edge Functions | Deno test (Phase 2+) | `supabase/functions/*/test.ts` |
| End-to-end | Playwright | `tests/e2e` |

## Viewports (Playwright projects, added progressively)
320×568, 375×812, 390×844, 430×932, 768×1024, 820×1180, 1024×1366, 1280×800, 1440×900, 1920×1080 —
portrait and landscape, Arabic and English. Every page asserts: no horizontal overflow, no clipped
text in key elements, touch targets ≥ 44px, correct `dir`.

## Functional coverage (requirement → test), status tracked in PROGRESS.md
Resident registration · admin approval · login/logout · role permissions · cross-villa access
prevention · delivery check-in · returning worker · delivery confirmation · delivery check-out ·
duplicate submission prevention · visitor invitation · QR validation · expired QR · QR reuse ·
maintenance submission · status updates · resident confirmation · notifications · privacy restrictions.

## Accessibility
axe-core scan in Playwright on every page (Phase 9) + manual keyboard and screen-reader pass
(VoiceOver iOS, TalkBack Android) before production.

## Performance
Guard workflow timing targets (delivery 10–20 s first time / 5–10 s returning, QR 2–5 s,
check-out 2–3 s) measured with Playwright traces in staging and on real devices before production.

## Synthetic data
All accounts, names, IDs and phones in seeds/tests are synthetic (IDs use the invalid prefix `9`,
phones use `+9665000000xx`). Never use real identity information.
