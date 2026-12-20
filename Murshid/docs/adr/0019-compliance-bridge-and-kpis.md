# 0019. The compliance bridge tags records to controls; KPIs are monthly, with snapshot KPIs frozen once a month ends; packages are evidence

**Status:** accepted, Phase 4.

## Context

The point of the ITSM module is that operating it produces compliance evidence without anyone
assembling it by hand. ITGF controls on incident, problem, change, patch and configuration
management expect proof that the control operates: measured KPIs and the records behind them,
month after month (PLAN 4.9).

## Decision

- **Bridge rules.** A rule matches records of one type (with optional filters, such as change type
  or priority) and tags them with controls.
  - Tags are written when a record is saved, and re-tagging runs when a rule changes.
  - A tag from a rule can't be removed by hand; the rule is changed instead.
  - Every new tenant gets the default ITGF rules and KPI definitions (`ensureBridge`) in the
    transaction that creates it. The tenant then edits its own copy.
- **KPI periods.** A measurement covers one local calendar month. Each value stores its numerator
  and denominator, so a reviewer can redo the arithmetic.
  - For the current month the period ends now, not at month end: a patch that isn't due yet
    doesn't count as missed.
  - Most KPIs are about the month (incidents resolved in it, changes closed in it) and are
    recomputed until it closes.
  - **Snapshot KPIs** (`SNAPSHOT_KPIS`: CMDB ownership, reconciliation, mapped services) describe
    the state on the day they are measured. Once a month has ended, a recalculation keeps the
    value measured during the month and doesn't compute one from today's data.
  - A value entered by hand, with a note, is never overwritten by a recalculation.
- **Packages.** On the tenant's package day, the previous month is closed. For each control the
  rules cover, a package gathers the month's tagged records and KPIs into an Excel workbook, a PDF
  (when Chromium is available, `PDF_CHROMIUM_PATH`) and a JSON manifest with the SHA-256 of each
  file.
  - Files are write-once. A regeneration after late changes is a new version.
  - The package is submitted as evidence (kind `itsm_package`) against the control's level 3
    "compliance monitored" and "KPIs" criteria. It goes through the normal evidence review
    (ADR 0013), so an approved package moves maturity like any other evidence.
- **External tools.** Records imported through an `ItsmAdapter` (ServiceNow and Jira in Phase 6;
  an in-memory fake now) are tagged and measured the same way. They are read-only here apart from
  analysis (post-incident reports, problem links).

## Consequences

- A tenant that changes a rule or a KPI target sees the effect from then on. Past packages keep the
  version they were generated with.
- Past snapshot KPIs can't be rebuilt from later data. That is the honest answer, because the CMDB
  of last March no longer exists.
- Prisma's `NOT: { col: { lt: x } }` drops rows where the column is NULL. The KPI loaders spell out
  `OR: [{ col: null }, { col: { gte: x } }]` instead, and a test covers an open problem.
