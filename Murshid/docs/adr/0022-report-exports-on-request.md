# 0022. Reports are built on request from live records, and every download is audited

**Status:** accepted, Phase 5.

## Context

Leadership and SAMA-facing outputs (PLAN 5.2) are the SAMA-ready compliance report and the board
report, in Excel and PDF, Arabic and English. A stored report goes stale as soon as a control
changes, and storing a copy of every export would multiply sensitive files. Reports also mustn't
read as regulatory text: Murshid holds confirmed ITGF codes and only some titles (ADR 0006).

## Decision

- **One model, two renderers.** Each report is built as a neutral model of sections, facts and
  tables (`reporting/model.ts`) from live records at the moment of download. The same model
  renders:
  - an Excel workbook, right to left in Arabic, with one sheet per table;
  - an HTML page printed to PDF by the local Chromium (`PDF_CHROMIUM_PATH`), as in the Phase 4
    evidence packages. Without Chromium, only spreadsheets are offered.
- **Nothing is stored.** The download is streamed and not kept. Each one writes a
  `report.exported` audit event with the report, framework, format and language. The audit log's
  own export (CSV or Excel, at most 10,000 entries) writes `audit.exported`, and document
  downloads write `document.exported`.
- **What a report says about its sources.**
  - The SAMA report reports the bank's own records: maturity by domain and control, the
    evidence behind each level, open and overdue remediation, the KPIs and the plan.
  - Every control title carries its text status (official, working or pending), and the report
    quotes no regulatory text.
- **Permissions.** Reading the dashboard needs `report:read` tenant-wide; exporting needs
  `report:export`. By default the executor has neither, and the external consultant can read the
  dashboard but not export.

## Consequences

- Two downloads a minute apart can differ if work happened in between. The file name carries the
  as-of date, and the audit event records when each download happened.
- An auditor who wants last quarter's report reads it from the audit log's record of who
  downloaded what and when, or from the monthly evidence packages, which are stored and hashed
  (ADR 0019). There is no archive of rendered reports.
- Each PDF starts a Chromium render. That is fine on request, but a schedule that rendered every
  report for every tenant would need a queue and limits first.
