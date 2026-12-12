# Database — ERD

Implemented in Phase 2 (`supabase/migrations`). Tests: `npm run test:db`.

All tables: `uuid` primary keys (`gen_random_uuid()`), `created_at timestamptz default now()` (UTC),
`compound_id` on every business row, RLS enabled. Status columns use Postgres enums and are only changed
by RPC functions that enforce the allowed transitions.

```mermaid
erDiagram
  compounds ||--o{ villas : has
  compounds ||--o{ compound_memberships : has
  profiles ||--o{ compound_memberships : "belongs via"
  villas ||--o{ compound_memberships : "resident of"
  compounds ||--o{ resident_registration_requests : receives
  villas ||--o{ resident_registration_requests : for
  compounds ||--o{ visitor_profiles : knows
  villas ||--o{ visitor_invitations : hosts
  profiles ||--o{ visitor_invitations : creates
  visitor_profiles ||--o{ access_visits : makes
  visitor_invitations ||--o| access_visits : "used by"
  villas ||--o{ access_visits : destination
  access_visits ||--o| delivery_confirmations : confirmed_by
  maintenance_categories ||--o{ maintenance_requests : classifies
  villas ||--o{ maintenance_requests : raises
  maintenance_requests ||--o{ maintenance_assignments : has
  maintenance_technicians ||--o{ maintenance_assignments : performs
  maintenance_requests ||--o{ maintenance_history : logs
  maintenance_requests ||--o{ maintenance_attachments : has
  profiles ||--o{ notifications : receives
  profiles ||--o{ push_subscriptions : registers
  notifications ||--o| notification_outbox : delivers
  compounds ||--o{ security_alerts : raises
  access_visits ||--o{ security_alerts : about
  compounds ||--o{ audit_logs : records
  compounds ||--o{ system_settings : configures
```

## Tables (key columns and constraints)
| Table | Purpose | Notable constraints |
|---|---|---|
| compounds | Compound (name ar/en, maps URL, timezone) | unique slug |
| villas | Villa number per compound | unique (compound_id, number) |
| profiles | 1:1 with `auth.users`: full name, mobile, login identifier, status (`pending`,`active`,`rejected`,`suspended`) | unique login identifier; mobile E.164 check |
| compound_memberships | user ↔ compound ↔ role (`RESIDENT`,`SECURITY_GUARD`,`ADMIN`) ↔ villa, `is_primary` | partial unique: one active primary resident per villa |
| resident_registration_requests | self-registration workflow | status enum; one pending request per profile |
| visitor_profiles | delivery workers / visitors; `id_hmac`, `id_ciphertext`, `id_last4`, `id_expiry` | unique (compound_id, id_hmac) — no duplicate profiles |
| visitor_invitations | resident invitation; `token_hash`, valid_from/valid_until, status | unique token_hash; unique (villa, visitor mobile, valid_from) to stop duplicate submissions |
| access_visits | one entry/exit: kind (`delivery`,`visitor`,`maintenance`), checked_in_at/by, checked_out_at/by, status, `client_request_id` | partial unique: one open visit per visitor profile; unique client_request_id (idempotency); check out ≥ in |
| delivery_confirmations | resident response `received` / `not_mine` | unique visit_id |
| maintenance_categories | 7 seeded categories (ar/en) | unique code |
| maintenance_requests | reference no., category, description, priority, preferred slot, status | unique reference; transition-checked status |
| maintenance_technicians | in-house/external technicians | |
| maintenance_assignments | request ↔ technician, scheduled_at | |
| maintenance_history | append-only status/notes log | insert-only via RPC |
| maintenance_attachments | storage path, mime, size | mime/size check |
| notifications | persistent in-app notifications | unique (recipient, dedupe_key) |
| push_subscriptions | Web Push endpoints per user/device | unique endpoint |
| notification_outbox | pending push deliveries, attempts, next_attempt_at | unique dedupe_key |
| security_alerts | overdue visit, rejected delivery, missing confirmation | |
| audit_logs | append-only; each row stores `prev_hash` and `row_hash` (hash chain) | no update/delete grants; trigger blocks changes |
| system_settings | per-compound JSON settings (visit thresholds, optional fields, retention) | unique (compound_id, key) |
