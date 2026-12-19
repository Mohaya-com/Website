# 0016. Task views: a custom SVG Gantt, FullCalendar's MIT build, dnd-kit for the board

**Status:** accepted, Phase 3.

## Context

The PMO plans in a Gantt, executors work from a board and a calendar, and everything must work
right to left in Arabic, on a phone, and with a screen reader (PLAN 3.3). Most Gantt libraries
are commercial, don't mirror for RTL, or both.

## Decision

- **Gantt.** The Gantt is a custom SVG component (`components/tasks/gantt.tsx`). It mirrors the
  time axis in Arabic, draws dependency arrows and marks today and overdue bars.
  - The chart itself is hidden from screen readers. Instead, a task list beside it gives each
    task's link, start date, due date and status in text, with an "overdue" badge where it
    applies.
  - It scrolls sideways inside a focusable region (`scrollLabel`). The page itself never scrolls
    sideways.
- **Calendar.** The calendar uses FullCalendar v6 (core, daygrid, react), the MIT-licensed
  standard build, pinned to v6.
  - The premium resource and timeline views are not used.
  - axe found problems in its default markup. `components/tasks/calendar.tsx` patches them:
    - visible text labels instead of icon-only buttons;
    - no `aria-labelledby` on day cells;
    - a button role on "+n more" links;
    - readable colour for other-month days.
- **Board.** The board uses `@dnd-kit/core`.
  - Moving a card asks the server for the transition, so the state machine, dependency checks
    and the evidence gate apply. A refused move stays where it was, and the reason is shown.
  - Cards move with the pointer or the keyboard (dnd-kit's keyboard sensor), with spoken
    announcements in the page language. The task page offers the same transitions as buttons.
- **List and "My work".** The list uses the shared data table. "My work" is a phone-first page
  with these sections:
  - overdue;
  - due within 7 days;
  - later;
  - no due date;
  - tasks to review;
  - evidence to review;
  - a link to waiting approvals.

## Consequences

- The Gantt is ours to maintain. It covers what PLAN 3.3 asks for (phases, dependencies, RTL) and
  not resource levelling or critical-path editing.
- A FullCalendar upgrade to v7 must re-run the axe checks in `e2e/phase3.spec.ts`. The patches
  depend on v6's markup.
- Containers that scroll sideways and hold `sr-only` text need `position: relative`. Otherwise
  the absolutely positioned text escapes and the whole page scrolls (see CLAUDE.md).
