import { db, disconnectAll } from "@murshid/db";
import { readWorkbook } from "@murshid/integrations";
import { addDays, localDate, newId } from "@murshid/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { testActor, type TestActor } from "../testing";
import { auditFilterOptions, exportAuditEntries, listAuditEntries, recordHistory, verifyAuditChain } from "./index";

/** The audit trail viewer (PLAN 5.3): filters, a record's history, chain status and export. */

const o = () => db("owner");

let auditor: TestActor;
let admin: TestActor;
let executor: TestActor;
let tenantId: string;
let deptId: string;

beforeAll(async () => {
  auditor = await testActor({ roles: ["internal_auditor"], name: "Internal Auditor" });
  tenantId = auditor.ctx.tenantId;
  admin = await testActor({ tenantId, roles: ["tenant_admin"], name: "Tenant Admin" });
  executor = await testActor({ tenantId, roles: ["task_executor"], name: "Executor" });
  // Row audit triggers record these as the admin (the session settings come from withTenant).
  const { withTenant } = await import("@murshid/db");
  deptId = newId();
  const as = { tenantId, userId: admin.userId, actorType: "user" as const };
  await withTenant(as, (tx) => tx.department.create({ data: { id: deptId, tenantId, code: "OPS", name: { ar: "العمليات", en: "Operations" } } }));
  await withTenant(as, (tx) => tx.department.update({ where: { id: deptId }, data: { name: { ar: "العمليات التقنية", en: "=HYPERLINK(\"http://x.example\")" } } }), { reason: "Renamed" });
});

afterAll(() => disconnectAll());

describe("audit viewer", () => {
  it("filters by record, actor, action and period", async () => {
    await expect(listAuditEntries(executor.ctx)).rejects.toThrow(/permission/);
    const byRecord = await listAuditEntries(auditor.ctx, { entityType: "department", entityId: deptId });
    expect(byRecord.entries.map((e) => e.action)).toEqual(["department.update", "department.insert"]);
    expect(byRecord.entries[0]).toMatchObject({ actor: { id: admin.userId, name: "Tenant Admin" }, reason: "Renamed", changedFields: ["name"] });

    const byActor = await listAuditEntries(auditor.ctx, { actorId: admin.userId, action: "department." });
    expect(byActor.entries).toHaveLength(2);
    // Periods are whole local days, both ends included. (Entries can't be back-dated to test
    // this: the time is part of the hash chain, and verifyAllAuditChains checks every tenant.)
    const today = localDate(new Date(), auditor.ctx.settings.timeZone);
    const period = (from: string, to: string) => listAuditEntries(auditor.ctx, { entityId: deptId, from, to });
    expect((await period(today, today)).entries).toHaveLength(2);
    expect((await period(addDays(today, -30), addDays(today, -1))).entries).toHaveLength(0);
    expect((await period(addDays(today, 1), addDays(today, 30))).entries).toHaveLength(0);
  });

  it("shows a record's history oldest first, and the filter options", async () => {
    const history = await recordHistory(auditor.ctx, "department", deptId);
    expect(history.map((e) => e.action)).toEqual(["department.insert", "department.update"]);
    expect(history[1]!.before).toMatchObject({ name: { en: "Operations" } });
    const options = await auditFilterOptions(auditor.ctx);
    expect(options.entityTypes).toContain("department");
    expect(options.actors.map((a) => a.name)).toEqual(expect.arrayContaining(["Internal Auditor", "Tenant Admin", "Executor"]));
  });

  it("exports the filtered log, neutralises formulas and audits the export", async () => {
    await expect(exportAuditEntries(executor.ctx, {}, { format: "csv", lang: "en" })).rejects.toThrow(/permission/);
    const csv = await exportAuditEntries(auditor.ctx, { entityId: deptId }, { format: "csv", lang: "ar" });
    expect(csv).toMatchObject({ rows: 2, truncated: false });
    const text = new TextDecoder().decode(csv.bytes);
    expect([...csv.bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(text.split("\r\n")[0]).toContain('"الإجراء"');
    expect(text).toContain("department.update");
    expect(text).not.toMatch(/(^|,)"=HYPERLINK/m);

    const xlsx = await exportAuditEntries(auditor.ctx, { entityType: "department" }, { format: "xlsx", lang: "en" });
    const sheet = (await readWorkbook(xlsx.bytes))["Audit log"]!;
    expect(sheet[0]![0]).toBe("ID");
    expect(sheet).toHaveLength(3);

    const log = await o().auditLog.findMany({ where: { tenantId, action: "audit.exported" }, orderBy: { id: "asc" } });
    expect(log.map((l) => (l.metadata as { format: string }).format)).toEqual(["csv", "xlsx"]);
    expect(log[0]!.metadata).toMatchObject({ rows: 2, filter: { entityId: deptId } });
  });

  it("verifies the hash chain, including the export entries", async () => {
    const chain = await verifyAuditChain(auditor.ctx);
    expect(chain.checked).toBeGreaterThan(3);
    expect(chain.firstBrokenId).toBeNull();
  });
});
