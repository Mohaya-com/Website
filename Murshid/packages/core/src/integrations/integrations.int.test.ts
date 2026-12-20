import { db, disconnectAll } from "@murshid/db";
import { demoJiraIssues, startIntegrationMocks, type IntegrationMocks, type MockIncident } from "@murshid/integrations/mocks";
import { newId } from "@murshid/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setChannelsForTesting, teamsChannelFor } from "../channels";
import { resetConfig } from "../config";
import { getIncident } from "../itsm";
import { resetKeyRing } from "../secrets";
import { createItsmFixture, testActor, type ItsmFixture, type TestActor } from "../testing";
import { getIntegrations, listSyncRuns, saveConnection, syncCalendars, syncDueConnections, syncNow, testConnection } from "./index";
import { SERVICENOW_DEFAULT_MAPPING } from "./settings";

/**
 * Integrations end to end against local stand-ins for ServiceNow, Jira, Graph and Teams (the
 * real services are out of reach in tests): real HTTP, real encryption, real database.
 */

const SECRET = "mock-test-secret-123";
const o = () => db("owner");
let mocks: IntegrationMocks;
let fx: ItsmFixture;
let admin: TestActor;
const saved: Record<string, string | undefined> = {};

const stamp = (d: Date) => d.toISOString().slice(0, 19).replace("T", " ");
const incident = (n: number, state: string, updated: Date, extra: Partial<MockIncident> = {}): MockIncident => ({
  sys_id: `sys-${n}`,
  number: `INC00${10000 + n}`,
  short_description: `Mock incident ${n}`,
  category: "network",
  impact: "1",
  urgency: "1",
  state,
  opened_at: stamp(new Date(updated.getTime() - 3600_000)),
  resolved_at: ["6", "7"].includes(state) ? stamp(updated) : "",
  closed_at: state === "7" ? stamp(updated) : "",
  close_code: ["6", "7"].includes(state) ? "Solved (Permanently)" : "",
  assignment_group: "Service Desk",
  sys_updated_on: stamp(updated),
  ...extra,
});

beforeAll(async () => {
  for (const k of ["SECRETS_KEYRING", "SECRETS_ACTIVE_KEY", "INTEGRATIONS_ALLOW_HTTP", "TEAMS_MODE", "INTEGRATIONS_ALLOWED_HOSTS"]) saved[k] = process.env[k];
  process.env.SECRETS_KEYRING = `t1:${Buffer.alloc(32, 7).toString("base64")}`;
  delete process.env.SECRETS_ACTIVE_KEY;
  process.env.INTEGRATIONS_ALLOW_HTTP = "true";
  process.env.INTEGRATIONS_ALLOWED_HOSTS = "127.0.0.1";
  process.env.TEAMS_MODE = "webhook";
  resetConfig();
  resetKeyRing();
  setChannelsForTesting({ teams: undefined });
  mocks = await startIntegrationMocks({ secret: SECRET });
  fx = await createItsmFixture();
  admin = await testActor({ tenantId: fx.tenantId, roles: ["tenant_admin"], name: "admin" });
});

afterAll(async () => {
  await mocks?.close();
  for (const [k, v] of Object.entries(saved)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  resetConfig();
  resetKeyRing();
  await disconnectAll();
});

describe("integration connections", () => {
  it("are for Tenant Admins only, and keep the secret sealed out of the row and the audit log", async () => {
    await expect(getIntegrations(fx.agent.ctx)).rejects.toThrow();
    await expect(
      saveConnection(fx.cio.ctx, { kind: "servicenow", name: "x", baseUrl: `${mocks.url}/sn`, settings: {}, secret: SECRET }),
    ).rejects.toThrow();
    const view = await saveConnection(admin.ctx, {
      kind: "servicenow",
      name: "ServiceNow (test)",
      baseUrl: `${mocks.url}/sn`,
      settings: { username: mocks.credentials.username, mapping: { ...SERVICENOW_DEFAULT_MAPPING, group: { "Service Desk": "AG-SD-L1" } } },
      secret: SECRET,
    });
    expect(view).toMatchObject({ kind: "servicenow", hasSecret: true, enabled: true });
    expect(JSON.stringify(view)).not.toContain(SECRET);
    const row = await o().integrationConnection.findFirstOrThrow({ where: { tenantId: fx.tenantId, kind: "servicenow" } });
    expect(row.secretKeyId).toBe("t1");
    expect(JSON.stringify(row.secret)).not.toContain(SECRET);
    const audit = await o().auditLog.findMany({ where: { tenantId: fx.tenantId, entityType: "integration_connection" } });
    expect(audit.length).toBeGreaterThan(0);
    expect(JSON.stringify(audit, (_k, v: unknown) => (typeof v === "bigint" ? String(v) : v))).not.toContain(SECRET);
    expect(audit.every((a) => !JSON.stringify(a.after ?? {}).includes('"secret"'))).toBe(true);
  });

  it("refuses URLs outside the allowed hosts", async () => {
    await expect(
      saveConnection(admin.ctx, { kind: "jira_sm", name: "Jira", baseUrl: "http://169.254.169.254/", settings: {}, secret: "x" }),
    ).rejects.toThrow(/not allowed/);
  });

  it("tests the connection and reports a wrong password as unauthorized", async () => {
    expect(await testConnection(admin.ctx, "servicenow")).toMatchObject({ ok: true, code: "ok" });
    await saveConnection(admin.ctx, { kind: "servicenow", name: "ServiceNow (test)", baseUrl: `${mocks.url}/sn`, settings: { username: mocks.credentials.username }, secret: "wrong" });
    expect(await testConnection(admin.ctx, "servicenow")).toMatchObject({ ok: false, code: "unauthorized" });
    const view = (await getIntegrations(admin.ctx)).connections.servicenow!;
    expect(view.lastTestOk).toBe(false);
    expect(view.lastTestMessage).toMatch(/^unauthorized: /);
    // Put the right secret and the group mapping back.
    await saveConnection(admin.ctx, {
      kind: "servicenow",
      name: "ServiceNow (test)",
      baseUrl: `${mocks.url}/sn`,
      settings: { username: mocks.credentials.username, pageSize: 10, mapping: { ...SERVICENOW_DEFAULT_MAPPING, group: { "Service Desk": "AG-SD-L1" } } },
      secret: SECRET,
    });
  });
});

describe("ServiceNow sync", () => {
  const t0 = new Date(Date.now() - 3 * 24 * 3600_000);

  it("imports, pages, names unmapped values, and links back to ServiceNow", async () => {
    for (let n = 1; n <= 12; n++) mocks.servicenow.incidents.push(incident(n, n % 2 ? "7" : "2", new Date(t0.getTime() + n * 60_000)));
    mocks.servicenow.incidents.push(incident(13, "42", new Date(t0.getTime() + 13 * 60_000)));
    const r = await syncNow(admin.ctx, "servicenow");
    expect(r).toMatchObject({ created: 12, updated: 0, failed: 1, error: null });
    expect(r.errors[0]).toMatchObject({ externalId: "INC0010013", message: expect.stringContaining('"42"') });
    // Two pages of 10 plus the empty tail were not needed: 13 records = pages of 10 and 3.
    expect(mocks.servicenow.requests.filter((q) => q.includes("sysparm_offset")).length).toBe(2);

    const ref = await o().externalRecordRef.findFirstOrThrow({ where: { tenantId: fx.tenantId, externalId: "sys-1" } });
    expect(ref).toMatchObject({ source: "servicenow", externalKey: "INC0010001" });
    const inc = await getIncident(fx.resolver.ctx, ref.recordId);
    expect(inc).toMatchObject({ source: "servicenow", externalKey: "INC0010001", status: "closed", canManage: false });
    expect(inc.externalUrl).toContain("nav_to.do");
    expect(inc.group?.code).toBe("AG-SD-L1");

    const runs = await listSyncRuns(admin.ctx, "servicenow");
    expect(runs[0]).toMatchObject({ trigger: "manual", created: 12, failed: 1 });
  });

  it("retries a failed record after the mapping is fixed, then reads only what changed", async () => {
    await saveConnection(admin.ctx, {
      kind: "servicenow",
      name: "ServiceNow (test)",
      baseUrl: `${mocks.url}/sn`,
      settings: {
        username: mocks.credentials.username,
        pageSize: 10,
        mapping: { ...SERVICENOW_DEFAULT_MAPPING, status: { ...SERVICENOW_DEFAULT_MAPPING.status, "42": "on_hold" }, group: { "Service Desk": "AG-SD-L1" } },
      },
    });
    // The last run had a failure, so the watermark did not move: everything is read again.
    const second = await syncNow(admin.ctx, "servicenow");
    expect(second).toMatchObject({ created: 1, unchanged: 12, failed: 0 });

    const changed = mocks.servicenow.incidents.find((i) => i.sys_id === "sys-2")!;
    Object.assign(changed, { state: "6", resolved_at: stamp(new Date()), close_code: "Solved (Work Around)", sys_updated_on: stamp(new Date()) });
    mocks.servicenow.requests.length = 0;
    const third = await syncNow(admin.ctx, "servicenow");
    expect(third).toMatchObject({ created: 0, updated: 1, unchanged: 0, failed: 0 });
    expect(decodeURIComponent(mocks.servicenow.requests[0]!)).toContain("sys_updated_on>=");
  });

  it("records a run that could not reach the tool, without moving the watermark", async () => {
    mocks.fail("/sn/", 500, 1); // 500 is not retried; 502, 503, 504 and 429 are
    const r = await syncNow(admin.ctx, "servicenow");
    expect(r.error).toMatch(/500/);
    const runs = await listSyncRuns(admin.ctx, "servicenow");
    expect(runs[0]!.error).toMatch(/500/);
    const ok = await syncNow(admin.ctx, "servicenow");
    expect(ok).toMatchObject({ error: null, failed: 0 });
  });

  it("runs on the worker's schedule only when due", async () => {
    expect(await syncDueConnections(fx.tenantId)).toBe(0);
    const later = new Date(Date.now() + 16 * 60_000);
    expect(await syncDueConnections(fx.tenantId, later)).toBe(1);
    const runs = await listSyncRuns(admin.ctx, "servicenow");
    expect(runs[0]!.trigger).toBe("schedule");
  });
});

describe("Jira Service Management sync", () => {
  it("tests Data Center with a token, then imports from Cloud with paging and ADF", async () => {
    await saveConnection(admin.ctx, {
      kind: "jira_sm",
      name: "Jira (test)",
      baseUrl: `${mocks.url}/jira`,
      settings: { deployment: "datacenter", authType: "bearer", projectKey: "ITSM" },
      secret: SECRET,
    });
    expect(await testConnection(admin.ctx, "jira_sm")).toMatchObject({ ok: true, detail: expect.stringContaining("ITSM") });

    mocks.jira.issues.push(...demoJiraIssues(new Date(), 12));
    await saveConnection(admin.ctx, {
      kind: "jira_sm",
      name: "Jira (test)",
      baseUrl: `${mocks.url}/jira`,
      settings: { deployment: "cloud", authType: "basic", email: "integration@demobank.example", projectKey: "ITSM", pageSize: 10, groupField: "customfield_10010" },
      secret: SECRET,
    });
    const r = await syncNow(admin.ctx, "jira_sm");
    expect(r).toMatchObject({ created: 12, failed: 0, error: null });
    expect(mocks.jira.requests.filter((x) => x.includes("search/jql")).length).toBe(2);
    const ref = await o().externalRecordRef.findFirstOrThrow({ where: { tenantId: fx.tenantId, source: "jira_sm", externalKey: "ITSM-101" } });
    const inc = await getIncident(fx.resolver.ctx, ref.recordId);
    expect(inc.description).toContain("Jira");
    expect(inc.externalUrl).toMatch(/\/browse\/ITSM-101$/);
  });
});

describe("Microsoft 365", () => {
  it("posts Teams notifications to the tenant's Workflows webhook", async () => {
    await saveConnection(admin.ctx, { kind: "teams_webhook", name: "Teams", settings: {}, secret: `${mocks.url}/teams/abc-123` });
    expect(await testConnection(admin.ctx, "teams_webhook")).toMatchObject({ ok: true });
    expect(mocks.teams.posts.at(-1)?.hook).toBe("abc-123");
    const ch = await db("owner").$transaction((tx) => teamsChannelFor(tx as never, fx.tenantId));
    expect(ch?.channel.mode).toBe("webhook");
  });

  it("keeps Outlook events in step with task due dates and CAB meetings", async () => {
    await saveConnection(admin.ctx, {
      kind: "microsoft_graph",
      name: "Microsoft 365",
      settings: {
        directoryId: "demo-bank",
        clientId: mocks.credentials.clientId,
        authorityUrl: `${mocks.url}/login`,
        graphUrl: `${mocks.url}/graph`,
        testMailbox: "lama@demobank.example",
      },
      secret: SECRET,
    });
    expect(await testConnection(admin.ctx, "microsoft_graph")).toMatchObject({ ok: true, detail: expect.stringContaining("Calendar") });

    const taskId = newId();
    await o().task.create({
      data: { id: taskId, tenantId: fx.tenantId, number: 9001, title: { ar: "مراجعة الصلاحيات", en: "Access review" }, status: "todo", ownerId: fx.resolver.membershipId, dueDate: new Date("2099-01-15") },
    });
    await o().cabMeeting.create({
      data: { id: newId(), tenantId: fx.tenantId, number: 901, groupId: fx.groups.cab, scheduledAt: new Date(Date.now() + 3 * 24 * 3600_000), durationMinutes: 90, location: "Room 4" },
    });

    const first = await syncCalendars(fx.tenantId);
    expect(first).toMatchObject({ created: 5, failed: 0 }); // the task's owner and the 4 CAB members
    expect(mocks.graph.events.size).toBe(5);
    const taskEvent = [...mocks.graph.events.values()].find((e) => String(e.body.subject).startsWith("T-9001"))!;
    expect(taskEvent.body).toMatchObject({ isAllDay: true, showAs: "free", start: { dateTime: "2099-01-15T00:00:00" } });

    expect(await syncCalendars(fx.tenantId)).toMatchObject({ created: 0, updated: 0, unchanged: 5 });

    await o().task.update({ where: { id: taskId }, data: { dueDate: new Date("2099-01-20") } });
    expect(await syncCalendars(fx.tenantId)).toMatchObject({ updated: 1 });
    expect((mocks.graph.events.get(taskEvent.id)!.body.start as { dateTime: string }).dateTime).toBe("2099-01-20T00:00:00");

    // Deleted in Outlook by its owner, and changed in Murshid: created again.
    mocks.graph.events.delete(taskEvent.id);
    await o().task.update({ where: { id: taskId }, data: { dueDate: new Date("2099-01-22") } });
    expect(await syncCalendars(fx.tenantId)).toMatchObject({ created: 1 });

    await o().task.update({ where: { id: taskId }, data: { status: "done" } });
    expect(await syncCalendars(fx.tenantId)).toMatchObject({ deleted: 1 });
    expect(mocks.graph.events.size).toBe(4);
    expect(await o().calendarEventLink.count({ where: { tenantId: fx.tenantId, sourceType: "task" } })).toBe(0);
  });
});
