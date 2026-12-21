import { db, withTenant, type Tx } from "@murshid/db";
import { fullAuditCheck } from "../audit";
import { rebuildRollup } from "../reporting";

/**
 * Load-test data (PLAN 6.5): grows Demo Bank, in a copy of the database made for load tests, to
 * the volumes a large bank reaches. It copies Demo Bank's own records, with new ids and numbers
 * and dates spread over two years, so every reference stays valid and the mix of statuses,
 * priorities and controls stays realistic. Copies of open records are mostly closed, so the open
 * queues stay a realistic size. A team of fictional members takes over the copied tasks.
 *
 * Writes go through the audit trigger like any other write (reason "load test data").
 * It refuses to run on a database whose name doesn't say it is for load tests.
 */

export interface LoadTargets {
  tasks: number;
  incidents: number;
  requests: number;
  changes: number;
  members: number;
}

export const DEFAULT_TARGETS: LoadTargets = { tasks: 50_000, incidents: 86_000, requests: 12_000, changes: 2_000, members: 200 };

export interface LoadReport {
  database: string;
  tenantId: string;
  counts: Record<string, number>;
  seconds: Record<string, number>;
}

const REASON = "load test data";

async function timed<T>(
  seconds: Record<string, number>,
  log: (line: string) => void,
  step: string,
  fn: () => Promise<T>,
): Promise<T> {
  const t0 = performance.now();
  const r = await fn();
  seconds[step] = Math.round((performance.now() - t0) / 100) / 10;
  log(`  ${step}: ${seconds[step]}s`);
  return r;
}

/** How many copies of `have` rows make `want` rows in all. */
const copiesFor = (have: number, want: number) => (have > 0 && want > have ? Math.ceil((want - have) / have) : 0);

async function count(tx: Tx, table: "task" | "incident" | "service_request" | "change_request", tenantId: string): Promise<number> {
  const rows =
    table === "task"
      ? await tx.$queryRaw<[{ n: bigint }]>`SELECT count(*) AS n FROM app.task WHERE tenant_id = ${tenantId}::uuid`
      : table === "incident"
        ? await tx.$queryRaw<[{ n: bigint }]>`SELECT count(*) AS n FROM app.incident WHERE tenant_id = ${tenantId}::uuid`
        : table === "service_request"
          ? await tx.$queryRaw<[{ n: bigint }]>`SELECT count(*) AS n FROM app.service_request WHERE tenant_id = ${tenantId}::uuid`
          : await tx.$queryRaw<[{ n: bigint }]>`SELECT count(*) AS n FROM app.change_request WHERE tenant_id = ${tenantId}::uuid`;
  return Number(rows[0].n);
}

export async function amplifyDemoBank(targets: LoadTargets = DEFAULT_TARGETS, options: { force?: boolean; log?: (line: string) => void } = {}): Promise<LoadReport> {
  const log = options.log ?? (() => {});
  const owner = db("owner");
  const [{ name }] = await owner.$queryRaw<[{ name: string }]>`SELECT current_database() AS name`;
  if (!/load|perf/.test(name) && !options.force) {
    throw new Error(`Refusing to add load-test data to database "${name}": use a copy whose name contains "load" (docs/load/README.md).`);
  }
  const tenant = await owner.tenant.findFirst({ where: { slug: "demo-bank" }, select: { id: true } });
  if (!tenant) throw new Error("Demo Bank is not in this database; restore a seeded backup first.");
  const tenantId = tenant.id;
  const seconds: Record<string, number> = {};
  const run = <T>(fn: (tx: Tx) => Promise<T>) =>
    withTenant({ tenantId, actorType: "system" }, fn, { reason: REASON, role: "owner", timeoutMs: 1_800_000 });

  await timed(seconds, log, "members", () =>
    run(async (tx) => {
      const have = await tx.$queryRaw<[{ n: bigint }]>`
        SELECT count(*) AS n FROM app.tenant_membership m JOIN auth."user" u ON u.id = m.user_id
         WHERE m.tenant_id = ${tenantId}::uuid AND u.email LIKE 'load.member.%'`;
      const missing = targets.members - Number(have[0].n);
      if (missing <= 0) return;
      const start = Number(have[0].n) + 1;
      await tx.$executeRaw`
        INSERT INTO auth."user" (id, name, email, email_verified, two_factor_enabled, locale, created_at, updated_at)
        SELECT gen_random_uuid(), 'عضو اختبار الحمل ' || n, 'load.member.' || lpad(n::text, 4, '0') || '@demobank.example', true, false, 'ar', now(), now()
          FROM generate_series(${start}::int, ${start + missing - 1}::int) n`;
      await tx.$executeRaw`
        INSERT INTO app.tenant_membership (id, tenant_id, user_id, status, created_at, updated_at)
        SELECT gen_random_uuid(), ${tenantId}::uuid, u.id, 'active', now(), now()
          FROM auth."user" u
         WHERE u.email LIKE 'load.member.%'
           AND NOT EXISTS (SELECT 1 FROM app.tenant_membership m WHERE m.tenant_id = ${tenantId}::uuid AND m.user_id = u.id)`;
      await tx.$executeRaw`
        INSERT INTO app.role_assignment (id, tenant_id, membership_id, role_id, scope_type, source, created_at)
        SELECT gen_random_uuid(), ${tenantId}::uuid, m.id, r.id, 'tenant', 'manual', now()
          FROM app.tenant_membership m
          JOIN auth."user" u ON u.id = m.user_id AND u.email LIKE 'load.member.%'
          JOIN app.role r ON r.key = 'task_executor' AND r.tenant_id IS NULL
         WHERE m.tenant_id = ${tenantId}::uuid
           AND NOT EXISTS (SELECT 1 FROM app.role_assignment a WHERE a.membership_id = m.id)`;
    }),
  );

  await timed(seconds, log, "tasks", () =>
    run(async (tx) => {
      const have = await count(tx, "task", tenantId);
      const copies = copiesFor(have, targets.tasks);
      if (!copies) return;
      const needed = targets.tasks - have;
      // Copied tasks go to the load members in turn; dates move by up to six months either way,
      // and nothing completes in the future.
      await tx.$executeRaw`
        WITH members AS (
          SELECT array_agg(m.id ORDER BY u.email) AS ids
            FROM app.tenant_membership m JOIN auth."user" u ON u.id = m.user_id
           WHERE m.tenant_id = ${tenantId}::uuid AND u.email LIKE 'load.member.%'),
        top AS (SELECT coalesce(max(number), 0) AS n FROM app.task WHERE tenant_id = ${tenantId}::uuid),
        gen AS (
          SELECT t.*, c AS copy_no, row_number() OVER (ORDER BY c, t.number) AS seq
            FROM app.task t CROSS JOIN generate_series(1, ${copies}::int) c
           WHERE t.tenant_id = ${tenantId}::uuid)
        INSERT INTO app.task (id, tenant_id, number, title, description, framework_id, control_id, target_level, roadmap_id,
          roadmap_item_id, milestone_id, owner_id, reviewer_id, group_id, status, priority, start_date, due_date, estimate_hours,
          required_evidence, blocked_reason, rank, completed_at, created_by_id, created_at, updated_at)
        SELECT gen_random_uuid(), g.tenant_id, top.n + g.seq, g.title, g.description, g.framework_id, g.control_id, g.target_level,
          g.roadmap_id, g.roadmap_item_id, g.milestone_id,
          CASE WHEN g.owner_id IS NULL THEN NULL ELSE members.ids[1 + (g.seq % array_length(members.ids, 1))::int] END,
          g.reviewer_id, g.group_id, g.status, g.priority,
          g.start_date + s.days, g.due_date + s.days, g.estimate_hours, g.required_evidence, g.blocked_reason, g.rank + g.copy_no,
          least(g.completed_at + s.days * interval '1 day', now()), g.created_by_id,
          least(g.created_at + s.days * interval '1 day', now()), now()
          FROM gen g CROSS JOIN members CROSS JOIN top
          CROSS JOIN LATERAL (SELECT (((g.copy_no % 13) - 6) * 30 + (g.seq % 17))::int AS days) s
         WHERE g.seq <= ${needed}::int`;
    }),
  );

  await timed(seconds, log, "incidents", () =>
    run(async (tx) => {
      const have = await count(tx, "incident", tenantId);
      const copies = copiesFor(have, targets.incidents);
      if (!copies) return;
      const needed = targets.incidents - have;
      // Each copy is placed up to two years back. Copies of open incidents are closed, except
      // the first two copies, so a few dozen stay open as in a real queue.
      await tx.$executeRaw`
        CREATE TEMP TABLE load_map (new_id uuid, old_id uuid, copy_no int, seq bigint, back interval, close_it boolean) ON COMMIT DROP`;
      await tx.$executeRaw`
        INSERT INTO load_map
        SELECT gen_random_uuid(), i.id, c,
               row_number() OVER (ORDER BY c, i.number),
               ((c % 2) * 365 + (row_number() OVER (ORDER BY c, i.number) % 23)) * interval '1 day',
               (i.resolved_at IS NULL AND c > 2)
          FROM app.incident i CROSS JOIN generate_series(1, ${copies}::int) c
         WHERE i.tenant_id = ${tenantId}::uuid`;
      await tx.$executeRaw`DELETE FROM load_map WHERE seq > ${needed}::int`;
      await tx.$executeRaw`
        WITH top AS (SELECT coalesce(max(number), 0) AS n FROM app.incident WHERE tenant_id = ${tenantId}::uuid)
        INSERT INTO app.incident (id, tenant_id, number, title, description, category, subcategory, impact, urgency, priority, status,
          channel, caller_id, group_id, assignee_id, service_id, problem_id, caused_by_change_id, on_hold_reason, major,
          resolution_code, resolution_notes, opened_at, responded_at, resolved_at, closed_at, created_by_id, created_at, updated_at)
        SELECT m.new_id, i.tenant_id, top.n + m.seq, i.title, i.description, i.category, i.subcategory, i.impact, i.urgency, i.priority,
          CASE WHEN m.close_it THEN 'closed'::app."IncidentStatus" ELSE i.status END,
          i.channel, i.caller_id, i.group_id, i.assignee_id, i.service_id, i.problem_id, i.caused_by_change_id,
          CASE WHEN m.close_it THEN NULL ELSE i.on_hold_reason END, false,
          CASE WHEN m.close_it THEN 'fixed' ELSE i.resolution_code END, i.resolution_notes,
          i.opened_at - m.back,
          CASE WHEN m.close_it THEN i.opened_at - m.back + interval '20 minutes' ELSE i.responded_at - m.back END,
          CASE WHEN m.close_it THEN least(i.opened_at - m.back + (1 + m.seq % 30) * interval '1 hour', now()) ELSE i.resolved_at - m.back END,
          CASE WHEN m.close_it THEN least(i.opened_at - m.back + (1 + m.seq % 30) * interval '1 hour' + interval '3 days', now()) ELSE i.closed_at - m.back END,
          i.created_by_id, i.created_at - m.back, now()
          FROM load_map m JOIN app.incident i ON i.id = m.old_id CROSS JOIN top`;
      await tx.$executeRaw`
        INSERT INTO app.sla_timer (id, tenant_id, record_type, record_id, policy_id, kind, target_minutes, started_at, paused_minutes,
          paused_at, breach_at, stopped_at, elapsed_minutes, at_risk, at_risk_at, breached, breached_at, created_at, updated_at)
        SELECT gen_random_uuid(), s.tenant_id, s.record_type, m.new_id, s.policy_id, s.kind, s.target_minutes, s.started_at - m.back,
          CASE WHEN m.close_it THEN 0 ELSE s.paused_minutes END,
          CASE WHEN m.close_it THEN NULL ELSE s.paused_at - m.back END,
          s.breach_at - m.back,
          CASE WHEN m.close_it THEN least(s.started_at - m.back + ((1 + m.seq % 9) * s.target_minutes / 10) * interval '1 minute', now())
               ELSE s.stopped_at - m.back END,
          CASE WHEN m.close_it THEN (1 + m.seq % 9) * s.target_minutes / 10 ELSE s.elapsed_minutes END,
          CASE WHEN m.close_it THEN false ELSE s.at_risk END,
          CASE WHEN m.close_it THEN NULL ELSE s.at_risk_at - m.back END,
          CASE WHEN m.close_it THEN false ELSE s.breached END,
          CASE WHEN m.close_it THEN NULL ELSE s.breached_at - m.back END,
          s.created_at - m.back, now()
          FROM load_map m JOIN app.sla_timer s ON s.record_type = 'incident' AND s.record_id = m.old_id`;
      await tx.$executeRaw`
        INSERT INTO app.incident_ci (tenant_id, incident_id, ci_id)
        SELECT c.tenant_id, m.new_id, c.ci_id FROM load_map m JOIN app.incident_ci c ON c.incident_id = m.old_id`;
    }),
  );

  await timed(seconds, log, "requests", () =>
    run(async (tx) => {
      const have = await count(tx, "service_request", tenantId);
      const copies = copiesFor(have, targets.requests);
      if (!copies) return;
      const needed = targets.requests - have;
      await tx.$executeRaw`
        CREATE TEMP TABLE load_map (new_id uuid, old_id uuid, copy_no int, seq bigint, back interval, close_it boolean) ON COMMIT DROP`;
      await tx.$executeRaw`
        INSERT INTO load_map
        SELECT gen_random_uuid(), r.id, c,
               row_number() OVER (ORDER BY c, r.number),
               ((c % 2) * 365 + (row_number() OVER (ORDER BY c, r.number) % 23)) * interval '1 day',
               (r.closed_at IS NULL AND c > 2)
          FROM app.service_request r CROSS JOIN generate_series(1, ${copies}::int) c
         WHERE r.tenant_id = ${tenantId}::uuid`;
      await tx.$executeRaw`DELETE FROM load_map WHERE seq > ${needed}::int`;
      await tx.$executeRaw`
        WITH top AS (SELECT coalesce(max(number), 0) AS n FROM app.service_request WHERE tenant_id = ${tenantId}::uuid)
        INSERT INTO app.service_request (id, tenant_id, number, item_id, requester_id, for_id, answers, status, approval_request_id,
          group_id, assignee_id, fulfilment_notes, fulfilled_at, closed_at, created_at, updated_at)
        SELECT m.new_id, r.tenant_id, top.n + m.seq, r.item_id, r.requester_id, r.for_id, r.answers,
          CASE WHEN m.close_it THEN 'closed'::app."RequestStatus" ELSE r.status END,
          NULL, r.group_id, r.assignee_id, r.fulfilment_notes,
          CASE WHEN m.close_it THEN least(r.created_at - m.back + interval '1 day', now()) ELSE r.fulfilled_at - m.back END,
          CASE WHEN m.close_it THEN least(r.created_at - m.back + interval '2 days', now()) ELSE r.closed_at - m.back END,
          r.created_at - m.back, now()
          FROM load_map m JOIN app.service_request r ON r.id = m.old_id CROSS JOIN top`;
      await tx.$executeRaw`
        INSERT INTO app.sla_timer (id, tenant_id, record_type, record_id, policy_id, kind, target_minutes, started_at, paused_minutes,
          paused_at, breach_at, stopped_at, elapsed_minutes, at_risk, at_risk_at, breached, breached_at, created_at, updated_at)
        SELECT gen_random_uuid(), s.tenant_id, s.record_type, m.new_id, s.policy_id, s.kind, s.target_minutes, s.started_at - m.back,
          s.paused_minutes, CASE WHEN m.close_it THEN NULL ELSE s.paused_at - m.back END, s.breach_at - m.back,
          CASE WHEN m.close_it THEN least(s.started_at - m.back + interval '1 day', now()) ELSE s.stopped_at - m.back END,
          CASE WHEN m.close_it THEN s.target_minutes / 2 ELSE s.elapsed_minutes END,
          false, NULL, CASE WHEN m.close_it THEN false ELSE s.breached END, CASE WHEN m.close_it THEN NULL ELSE s.breached_at - m.back END,
          s.created_at - m.back, now()
          FROM load_map m JOIN app.sla_timer s ON s.record_type = 'request' AND s.record_id = m.old_id`;
    }),
  );

  await timed(seconds, log, "changes", () =>
    run(async (tx) => {
      const have = await count(tx, "change_request", tenantId);
      // Only closed changes are copied: open ones carry CAB and approval state of their own.
      const closed = await tx.$queryRaw<[{ n: bigint }]>`
        SELECT count(*) AS n FROM app.change_request WHERE tenant_id = ${tenantId}::uuid AND status = 'closed'`;
      const copies = copiesFor(Number(closed[0].n), targets.changes - have + Number(closed[0].n));
      if (!copies || targets.changes <= have) return;
      const needed = targets.changes - have;
      await tx.$executeRaw`
        WITH top AS (SELECT coalesce(max(number), 0) AS n FROM app.change_request WHERE tenant_id = ${tenantId}::uuid),
        gen AS (
          SELECT ch.*, c AS copy_no, row_number() OVER (ORDER BY c, ch.number) AS seq
            FROM app.change_request ch CROSS JOIN generate_series(1, ${copies}::int) c
           WHERE ch.tenant_id = ${tenantId}::uuid AND ch.status = 'closed')
        INSERT INTO app.change_request (id, tenant_id, number, title, description, type, category, justification, impact_assessment,
          risk_answers, risk_score, risk_level, implementation_plan, test_plan, rollback_plan, security_review_required,
          security_review_status, security_reviewer_id, security_reviewed_at, security_review_notes, planned_start, planned_end,
          actual_start, actual_end, status, requester_id, change_manager_id, implementer_id, group_id, service_id, template_id,
          release_id, conflicts, outcome, submitted_at, approved_at, closed_at, created_at, updated_at)
        SELECT gen_random_uuid(), g.tenant_id, top.n + g.seq, g.title, g.description, g.type, g.category, g.justification,
          g.impact_assessment, g.risk_answers, g.risk_score, g.risk_level, g.implementation_plan, g.test_plan, g.rollback_plan,
          g.security_review_required, g.security_review_status, g.security_reviewer_id, g.security_reviewed_at - b.back,
          g.security_review_notes, g.planned_start - b.back, g.planned_end - b.back, g.actual_start - b.back, g.actual_end - b.back,
          g.status, g.requester_id, g.change_manager_id, g.implementer_id, g.group_id, g.service_id, g.template_id, NULL,
          g.conflicts, g.outcome, g.submitted_at - b.back, g.approved_at - b.back, g.closed_at - b.back, g.created_at - b.back, now()
          FROM gen g CROSS JOIN top
          CROSS JOIN LATERAL (SELECT ((g.copy_no % 2) * 365 + (g.seq % 23) + 30) * interval '1 day' AS back) b
         WHERE g.seq <= ${needed}::int`;
    }),
  );

  await timed(seconds, log, "counters", () =>
    run(async (tx) => {
      await tx.$executeRaw`
        INSERT INTO app.tenant_counter (tenant_id, key, value)
        SELECT ${tenantId}::uuid, k, n FROM (
          SELECT 'task' AS k, max(number) AS n FROM app.task WHERE tenant_id = ${tenantId}::uuid
          UNION ALL SELECT 'incident', max(number) FROM app.incident WHERE tenant_id = ${tenantId}::uuid
          UNION ALL SELECT 'request', max(number) FROM app.service_request WHERE tenant_id = ${tenantId}::uuid
          UNION ALL SELECT 'change', max(number) FROM app.change_request WHERE tenant_id = ${tenantId}::uuid) s
        WHERE n IS NOT NULL
        ON CONFLICT (tenant_id, key) DO UPDATE SET value = greatest(app.tenant_counter.value, excluded.value)`;
    }),
  );

  await timed(seconds, log, "analyze", async () => {
    await owner.$executeRaw`ANALYZE`;
  });
  // Today's dashboard figures, as the worker's 15-minute rollup would rebuild them.
  await timed(seconds, log, "rollup", () => rebuildRollup(tenantId));
  // The nightly full audit-chain check, so the audit viewer starts from a checkpoint as it would in production.
  await timed(seconds, log, "audit checkpoint", () =>
    withTenant({ tenantId, actorType: "system" }, (tx) => fullAuditCheck(tx), { timeoutMs: 600_000 }),
  );

  const counts: Record<string, number> = {};
  await run(async (tx) => {
    for (const t of ["task", "incident", "service_request", "change_request"] as const) counts[t] = await count(tx, t, tenantId);
    const sla = await tx.$queryRaw<[{ n: bigint }]>`SELECT count(*) AS n FROM app.sla_timer WHERE tenant_id = ${tenantId}::uuid`;
    counts.sla_timer = Number(sla[0].n);
    const members = await tx.$queryRaw<[{ n: bigint }]>`SELECT count(*) AS n FROM app.tenant_membership WHERE tenant_id = ${tenantId}::uuid`;
    counts.members = Number(members[0].n);
  });
  return { database: name, tenantId, counts, seconds };
}
