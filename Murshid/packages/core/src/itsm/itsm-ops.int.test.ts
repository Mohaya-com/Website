import { db, disconnectAll } from "@murshid/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ConflictError, NotFoundError, ValidationError } from "../errors";
import { createItsmFixture, testActor, type ItsmFixture } from "../testing";
import {
  createIncident,
  createProblem,
  declareMajorIncident,
  getIncident,
  getProblem,
  listArticles,
  listIncidents,
  moveIncident,
  moveProblem,
  publishKnownError,
  reportIncident,
  savePostIncidentReport,
  suggestArticles,
  sweepIncidents,
  sweepSla,
} from "./index";

let fx: ItsmFixture;
const o = () => db("owner");
const min = (n: number) => n * 60_000;
// Sunday 7 March 2027, 09:00 in Riyadh (a working day).
const T0 = new Date("2027-03-07T06:00:00Z");

async function timers(recordId: string) {
  const rows = await o().slaTimer.findMany({ where: { recordId } });
  return Object.fromEntries(rows.map((r) => [r.kind, r]));
}

async function notificationsOf(membershipId: string, type: string) {
  return o().notification.findMany({ where: { membershipId, type } });
}

beforeAll(async () => {
  fx = await createItsmFixture();
});

afterAll(async () => {
  await disconnectAll();
});

describe("SLA clocks on incidents", () => {
  it("runs a P1 incident's clocks around the clock, pauses on hold, warns and records the breach", async () => {
    const { id } = await createIncident(
      fx.agent.ctx,
      { title: "Core banking unavailable", category: "application", impact: 1, urgency: 1, groupId: fx.groups.l1 },
      T0,
    );
    let t = await timers(id);
    expect(t.response?.targetMinutes).toBe(15);
    expect(t.resolution?.targetMinutes).toBe(240);
    expect(t.resolution?.breachAt?.toISOString()).toBe(new Date(T0.getTime() + min(240)).toISOString());

    await moveIncident(fx.resolver.ctx, id, { to: "in_progress" }, new Date(T0.getTime() + min(10)));
    t = await timers(id);
    expect(t.response?.stoppedAt).not.toBeNull();
    expect(t.response?.breached).toBe(false);

    await moveIncident(fx.resolver.ctx, id, { to: "on_hold", reason: "Waiting for the vendor's engineer" }, new Date(T0.getTime() + min(20)));
    expect((await timers(id)).resolution?.pausedAt).not.toBeNull();
    await moveIncident(fx.resolver.ctx, id, { to: "in_progress" }, new Date(T0.getTime() + min(80)));
    t = await timers(id);
    expect(t.resolution?.pausedAt).toBeNull();
    expect(t.resolution?.pausedMinutes).toBe(60);
    // The hour on hold moves the deadline by an hour.
    expect(t.resolution?.breachAt?.toISOString()).toBe(new Date(T0.getTime() + min(300)).toISOString());

    // 181 of 240 minutes used (75% threshold): at risk.
    const risk = await sweepSla(fx.tenantId, new Date(T0.getTime() + min(241)));
    expect(risk.atRisk).toBeGreaterThanOrEqual(1);
    expect(await notificationsOf(fx.resolver.membershipId, "itsm.sla_at_risk")).toHaveLength(1);
    // A second sweep does not warn again.
    await sweepSla(fx.tenantId, new Date(T0.getTime() + min(250)));
    expect(await notificationsOf(fx.resolver.membershipId, "itsm.sla_at_risk")).toHaveLength(1);

    const breach = await sweepSla(fx.tenantId, new Date(T0.getTime() + min(305)));
    expect(breach.breached).toBeGreaterThanOrEqual(1);
    expect(await notificationsOf(fx.resolver.membershipId, "itsm.sla_breached")).toHaveLength(1);
    expect(await notificationsOf(fx.lead.membershipId, "itsm.sla_breached")).toHaveLength(1);

    await moveIncident(fx.resolver.ctx, id, { to: "resolved", resolutionCode: "fixed", resolutionNotes: "Restarted the database cluster" }, new Date(T0.getTime() + min(310)));
    t = await timers(id);
    expect(t.resolution?.stoppedAt).not.toBeNull();
    expect(t.resolution?.breached).toBe(true);
    expect(t.resolution?.elapsedMinutes).toBe(250);

    const detail = await getIncident(fx.agent.ctx, id, new Date(T0.getTime() + min(320)));
    expect(detail.sla.find((c) => c.kind === "resolution")?.breached).toBe(true);
    // The bridge tagged it to 3.3.8.
    expect(detail.tags.map((tag) => tag.code)).toContain("3.3.8");
  });

  it("counts a P3 incident's clocks in business hours only", async () => {
    // Thursday 11 March 2027, 15:30 in Riyadh: 30 working minutes left that day.
    const at = new Date("2027-03-11T12:30:00Z");
    const { id } = await createIncident(fx.agent.ctx, { title: "Printer queue stuck", category: "hardware", impact: 2, urgency: 2 }, at);
    const t = await timers(id);
    expect(t.response?.targetMinutes).toBe(120);
    // 30 minutes on Thursday, then 90 on Sunday from 08:00: Sunday 09:30 Riyadh.
    expect(t.response?.breachAt?.toISOString()).toBe("2027-03-14T06:30:00.000Z");
  });
});

describe("incidents", () => {
  it("recomputes priority from the matrix and refuses moves the state machine forbids", async () => {
    const { id } = await createIncident(fx.agent.ctx, { title: "Slow intranet", category: "network", impact: 3, urgency: 2 }, T0);
    const row = await o().incident.findUniqueOrThrow({ where: { id } });
    expect(row.priority).toBe(4);
    await expect(moveIncident(fx.agent.ctx, id, { to: "closed" })).rejects.toBeInstanceOf(ConflictError);
    await expect(moveIncident(fx.agent.ctx, id, { to: "resolved", resolutionCode: "fixed" })).rejects.toBeInstanceOf(ValidationError);
    await expect(moveIncident(fx.agent.ctx, id, { to: "cancelled", reason: "short" })).rejects.toBeInstanceOf(ValidationError);
  });

  it("lets an employee report an incident and reopen it, but not see other tenants' incidents", async () => {
    const { id } = await reportIncident(fx.employee.ctx, { title: "Cannot open payroll app", description: "Error 500 since this morning" }, T0);
    const mine = await getIncident(fx.employee.ctx, id);
    expect(mine.caller?.id).toBe(fx.employee.membershipId);
    expect(mine.isCaller).toBe(true);
    expect(mine.group?.code).toBe("AG-SD-L1");
    // Their own list holds only their incidents.
    const list = await listIncidents(fx.employee.ctx);
    expect(list.items.map((i) => i.id)).toEqual([id]);

    await moveIncident(fx.resolver.ctx, id, { to: "resolved", resolutionCode: "user_error", resolutionNotes: "Cleared the browser cache" }, T0);
    expect(await notificationsOf(fx.employee.membershipId, "itsm.incident_resolved")).toHaveLength(1);
    await moveIncident(fx.employee.ctx, id, { to: "in_progress", reason: "It is failing again after lunch" }, T0);
    expect((await o().incident.findUniqueOrThrow({ where: { id } })).status).toBe("in_progress");

    const outsider = await testActor({ roles: ["service_desk_agent"], name: "other-bank" });
    await expect(getIncident(outsider.ctx, id)).rejects.toBeInstanceOf(NotFoundError);
    expect((await listIncidents(outsider.ctx)).total).toBe(0);
  });

  it("closes the resolved incidents after the grace period, but not a major one without its report", async () => {
    const { id } = await createIncident(fx.agent.ctx, { title: "Mail delay", category: "application", impact: 2, urgency: 2 }, T0);
    await moveIncident(fx.resolver.ctx, id, { to: "resolved", resolutionCode: "fixed", resolutionNotes: "Queue drained" }, T0);
    await sweepIncidents(fx.tenantId, new Date(T0.getTime() + 4 * 86_400_000));
    expect((await o().incident.findUniqueOrThrow({ where: { id } })).status).toBe("closed");
  });
});

describe("major incidents", () => {
  it("declares, notifies the CIO and the major incident group, and closes only after the post-incident report", async () => {
    const { id } = await createIncident(
      fx.agent.ctx,
      { title: "Card payments failing", category: "service", impact: 2, urgency: 1, groupId: fx.groups.l1, assigneeId: fx.resolver.membershipId },
      T0,
    );
    await declareMajorIncident(fx.agent.ctx, id, { reason: "Customers cannot pay by card at any branch", managerId: fx.lead.membershipId }, T0);
    const row = await o().incident.findUniqueOrThrow({ where: { id } });
    expect(row.major).toBe(true);
    expect(row.priority).toBe(1);
    expect(await notificationsOf(fx.cio.membershipId, "itsm.major_incident")).toHaveLength(1);
    expect(await notificationsOf(fx.lead.membershipId, "itsm.major_incident")).toHaveLength(1);

    await moveIncident(fx.resolver.ctx, id, { to: "resolved", resolutionCode: "fixed", resolutionNotes: "Failed over the payment switch" }, T0);
    await expect(moveIncident(fx.resolver.ctx, id, { to: "closed" })).rejects.toBeInstanceOf(ConflictError);
    await sweepIncidents(fx.tenantId, new Date(T0.getTime() + 10 * 86_400_000));
    expect((await o().incident.findUniqueOrThrow({ where: { id } })).status).toBe("resolved");

    const { problemId } = await savePostIncidentReport(
      fx.agent.ctx,
      id,
      {
        summary: "The primary payment switch stopped accepting connections.",
        impact: "Card payments failed for 47 minutes.",
        timeline: [{ at: "09:00", text: "Monitoring alert" }, { at: "09:47", text: "Failover completed" }],
        rootCause: "Certificate expiry on the switch.",
        actions: [{ text: "Monitor certificate expiry", ownerId: fx.lead.membershipId, due: "2027-04-01" }],
      },
      { openProblem: true },
      T0,
    );
    expect(problemId).toBeTruthy();
    expect((await o().incident.findUniqueOrThrow({ where: { id } })).problemId).toBe(problemId);
    await moveIncident(fx.resolver.ctx, id, { to: "closed" }, T0);
    expect((await o().incident.findUniqueOrThrow({ where: { id } })).status).toBe("closed");
  });
});

describe("problems, known errors and knowledge", () => {
  it("drafts a known error from the workaround and publishes it as a knowledge article", async () => {
    const { id: incidentId } = await createIncident(fx.agent.ctx, { title: "VPN drops every hour", category: "network", impact: 2, urgency: 2 }, T0);
    const { id: problemId } = await createProblem(fx.problemManager.ctx, { title: "Hourly VPN disconnections", incidentIds: [incidentId] }, T0);
    expect((await o().incident.findUniqueOrThrow({ where: { id: incidentId } })).problemId).toBe(problemId);

    await expect(moveProblem(fx.problemManager.ctx, problemId, { to: "resolved" })).rejects.toBeInstanceOf(ConflictError);
    await moveProblem(fx.problemManager.ctx, problemId, { to: "investigating" }, T0);
    await expect(moveProblem(fx.problemManager.ctx, problemId, { to: "known_error" })).rejects.toBeInstanceOf(ValidationError);
    await moveProblem(fx.problemManager.ctx, problemId, { to: "known_error", workaround: "Reconnect with the backup gateway vpn2.demo-bank.example" }, T0);

    const problem = await getProblem(fx.problemManager.ctx, problemId);
    expect(problem.assignee?.id).toBe(fx.problemManager.membershipId);
    const ke = problem.knownErrors[0]!;
    expect(ke.status).toBe("draft");
    expect(ke.workaround).toContain("vpn2");

    const { articleId } = await publishKnownError(fx.problemManager.ctx, ke.id, T0);
    const article = await o().kbArticle.findUniqueOrThrow({ where: { id: articleId } });
    expect(article.status).toBe("published");
    expect(await o().kbLink.count({ where: { articleId, recordType: "problem", recordId: problemId } })).toBe(1);

    const visible = await listArticles(fx.resolver.ctx, { q: "VPN" });
    expect(visible.map((a) => a.id)).toContain(articleId);
    expect((await suggestArticles(fx.agent.ctx, "VPN disconnections every hour")).map((a) => a.id)).toContain(articleId);
  });
});
