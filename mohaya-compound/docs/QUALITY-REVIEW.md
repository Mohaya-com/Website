# Final quality review (REQUIREMENTS §34) — 2026-12-11

Scores are out of 10 and judged as a product, not as a prototype. Each score cites what was measured. Measured
in the cloud container on synthetic data; nothing here replaces real-device testing or an independent review.

| Area | Score | Evidence | What holds it back |
|---|---|---|---|
| Visual design | 8 | Every screen was approved from screenshots before it was built; one design system (sand/green palette, Noto Sans Arabic, desert art) across every screen | No professional brand review; charts are simple SVG |
| User experience | 8 | Delivery entry in 3 taps, one-tap delivery confirmation, success only after the server confirms, clear empty/error states in ar/en | Not yet tried by real guards at a real gate; walk-in approval depends on residents answering quickly |
| Accessibility | 8 | 0 axe-core violations (WCAG 2.2 AA rules) in the 136-scan sweep, plus 52 scans in the e2e suite; Lighthouse accessibility 100; 44 px targets checked on 544 page loads; colour contrast ≥ 4.5:1 | Automated checks only; VoiceOver/TalkBack and keyboard-only runs still needed |
| Performance | 7 | Year report 0.41 s on 200k visits (was 27.8 s); busiest screens 2–305 ms; CLS 0; TBT 70–90 ms; QR/OCR code lazy-loaded | LCP 3.8–4.2 s on simulated slow 4G (single-page app renders after ~224 kB gz of JS); not measured on real phones |
| Security | 7 | Authorization in the database (RLS + definer functions with fixed search_path), admin MFA enforced in SQL, strict CSP with 0 violations in 348 e2e tests, throttles on login/registration/staff creation/ID lookup/password change, hash-chained audit log, identity numbers HMAC + AES-GCM, retention job, 0 npm vulnerabilities | The repository is public (staging passwords were rotated out of it on 2026-12-11; the staging admin still has to enrol MFA). Leaked-password protection needs a paid plan. No independent penetration test |
| Reliability | 7 | Idempotent check-in (client request IDs), single-transaction state changes with transition checks, push outbox with retries, restore test passed, CI on every push | Free Supabase pauses after 7 idle days and has no managed backups; no uptime monitoring; real devices untested |
| Code quality | 8 | TypeScript strict, shared handler pattern for every Edge Function with unit tests, 112 DB + 67 unit + 348 e2e tests, i18n key parity enforced by a test | Some large page components; no ESLint (typecheck is the lint step) |
| Mobile responsiveness | 9 | 34 screens × 12 viewports (320–1920 px), 0 horizontal overflow, bottom nav on phones / sidebar on tablets and desktop, RTL and LTR | Real iOS Safari/Android Chrome checks still open |
| Operational simplicity | 7 | Free tier only, one Supabase project + static hosting, scheduled jobs in the database, backup/restore scripts, bilingual user guides | Cloudflare Pages connection and backups need manual owner steps; backups are not automated yet |

## Weakest areas
1. **Staging access control** (security): public repository; passwords rotated, but the staging admin still has to enrol MFA.
2. **First-load speed on slow networks** (performance): LCP around 4 s on simulated slow 4G.
3. **Unverified on real devices** (reliability/UX/accessibility): camera QR scan, OCR, push, install, screen readers.
4. **Backups on the free plan** (operations): manual `scripts/backup.sh`; no managed backups.

## Critical and high-priority issues
| Issue | Priority | Status |
|---|---|---|
| 365-day admin report took 27.8 s at 200k visits | High | **Fixed** (0.41 s, identical output) |
| Retention settings were stored but never applied | High | **Fixed** (daily `app.apply_retention`, live on staging) |
| Unlimited identity lookups per guard (enumeration risk) | High | **Fixed** (60 per 10 min, live) |
| No server check of the current password for password changes | High | **Fixed** (`change-password` function, live) |
| Placeholder "available in a later phase" screens for unknown role URLs | High (§32 forbids placeholders) | **Fixed** (unknown paths return to the role's home) |
| Staging demo password public + admin without MFA | High | **Fixed for passwords** (rotated to random values outside git, owner decision 2026-12-11; old sessions revoked). Admin MFA is enrolled at the next admin sign-in |
| Privacy policy not legally reviewed | High (for production) | Open: marked as draft; real data stays off until PDPL approval |
| LCP ~4 s on slow 4G | Medium | Open: candidates are prerendering the public pages and trimming the startup bundle |
| Leaked-password protection off | Medium | Open: paid feature; password policy + throttling in place |

## Not production-ready
Production use still requires PDPL legal approval (privacy policy, identity-document processing, hosting
location), real-device testing, an independent security review, managed backups (paid or self-hosted plan), and
a deployment validation run.
