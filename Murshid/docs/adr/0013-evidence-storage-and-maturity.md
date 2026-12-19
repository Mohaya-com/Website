# 0013. Evidence is content-addressed, immutable once decided, and moves maturity only through criteria

**Status:** accepted, Phase 3.

## Context

Evidence is what an examiner asks for (PLAN 3.6). It must be shown to be unchanged since it was
approved. Each version and each decision must be traceable to a named person. The maturity level
it supports must follow the framework's criteria, not a reviewer's impression.

## Decision

**Storage**

- Files are stored under `tenants/<tenant>/evidence/<sha256>` through a small `FileStore`
  interface (`packages/integrations/src/storage`). It has two drivers: the local filesystem
  (`STORAGE_DRIVER=fs`, the default in development) and S3-compatible storage (MinIO in
  `docker-compose.yml`).
- A key is written once. `putIfAbsent` is a no-op if the key exists, so stored bytes are never
  overwritten:
  - On disk, it writes a temporary file read-only, then hard-links it into place. `link()` fails
    if the target exists.
  - On S3, it uses `If-None-Match: *`, and a 412 response means the object was already there.
- Every download is hashed again and refused if it no longer matches the stored SHA-256.
- Allowed types and the size limit (20 MB) are checked before storing. Evidence can also be a
  link or an external reference (a ticket number, for example) instead of a file.

**Records and versions**

- An evidence record is `draft → submitted → approved | rejected`, and `approved → expired` when
  its valid-until date passes.
- A correction is a new version: the same evidence number and links, with `previousId` pointing at
  the record it replaces.
- A database trigger (`evidence_guard`) enforces three rules:
  - A stored file can't be swapped, even in a draft.
  - A record's identity (kind, number, version) can't change.
  - Approved, rejected and expired records are frozen. The only change allowed is approved →
    expired.

  So history can't be rewritten, even through SQL run as the app role.

**The coach is advisory**

- Deterministic checks (`core/evidence/checks.ts`) look at the file and its metadata only:
  - whether the text is readable;
  - empty files;
  - links;
  - a duplicate of evidence already stored;
  - which required item it answers;
  - the period it covers;
  - its valid-until date.
- The AI coach reads up to 8,000 characters of extracted text and compares it with the linked
  criteria. It gives a verdict (`likely_sufficient`, `needs_work`, `insufficient`), findings and
  suggestions.
- The coach runs through the AI gateway, so the mock provider can demo it without a key. It never
  approves anything: the UI says a reviewer decides.

**Review**

- A reviewer approves or rejects with a reason.
- Segregation of duties:
  - The submitter can never approve their own evidence.
  - A task's owner can't be its reviewer.
  - A control's owner reviewing that control's evidence needs `sod:override` and a reason.

**Maturity**

- Evidence links to maturity criteria.
- A control's evidence-backed level is cumulative: the highest level whose criteria, and those of
  every level below, are all met by approved, unexpired evidence.
- Live level:
  - in `auto` mode (the default), `max(assessed, evidence-backed)`;
  - in `confirm` mode, evidence changes nothing until an assessor confirms a new level.
- Expiry never pushes the live level below the assessed level. A gap between the two shows as
  drift.

**Closure gate:** a task can move to done only when every evidence item it requires is approved.

## Consequences

- The same file uploaded twice is stored once. Deleting a file would break the evidence trail, so
  files are never deleted by the app.
- Only the ITGF pack's level 3 criteria exist (working text). Until levels 1, 2, 4 and 5 are
  supplied, evidence can raise a control only to level 3, and only when its level 1 and 2 have no
  criteria to fail. Tasks targeting level 2 carry no criteria.
- S3 Object Lock (WORM) is the production recommendation. It is a bucket setting, outside the app,
  and untested here because only the filesystem driver was exercised in this environment.
