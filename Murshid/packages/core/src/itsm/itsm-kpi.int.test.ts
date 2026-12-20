import { createHash } from "node:crypto";
import { db, disconnectAll } from "@murshid/db";
import { readWorkbook } from "@murshid/integrations";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ConflictError } from "../errors";
import { createItsmFixture, testActor, type ItsmFixture, type TestActor } from "../testing";
import {
  computeKpis,
  createIncident,
  createProblem,
  generateMonthlyPackages,
  generatePackages,
  getIncident,
  InMemoryItsmAdapter,
  kpiDashboard,
  listPackages,
  MANIFEST_SCHEMA,
  moveIncident,
  packageFile,
  recalculateKpis,
  recordKpiValue,
  retagAll,
  runItsmReporting,
  saveBridgeRule,
  slaReport,
  slaReportWorkbook,
  syncIncidents,
  updateIncident,
  type PackageManifest,
} from "./index";

let fx: ItsmFixture;
let pmo: TestActor;
const o = () => db("owner");
const min = (n: number) => n * 60_000;
const DAY = 86_400_000;
// Sunday 7 March 2027, 09:00 in Riyadh.
const T0 = new Date("2027-03-07T06:00:00Z");
const AFTER = new Date("2027-04-02T06:00:00Z");
const ids: Record<string, string> = {};

async function measurement(code: string, month = "2027-03-01") {
  const kpi = await o().kpiDefinition.findFirstOrThrow({ where: { tenantId: fx.tenantId, code } });
  return o().kpiMeasurement.findUnique({ where: { kpiId_periodStart: { kpiId: kpi.id, periodStart: new Date(`${month}T00:00:00Z`) } } });
}

beforeAll(async () => {
  fx = await createItsmFixture();
  pmo = await testActor({ tenantId: fx.tenantId, roles: ["pmo"], name: "pmo" });
  const incident = async (key: string, at: Date, title: string) => {
    ids[key] = (await createIncident(fx.agent.ctx, { title, category: "application", impact: 1, urgency: 1, groupId: fx.groups.l1 }, at)).id;
  };
  // A: answered in 10 minutes, resolved in an hour (within the P1 targets).
  await incident("a", T0, "Payments gateway timeouts");
  await moveIncident(fx.resolver.ctx, ids.a!, { to: "in_progress" }, new Date(T0.getTime() + min(10)));
  await moveIncident(fx.resolver.ctx, ids.a!, { to: "resolved", resolutionCode: "fixed", resolutionNotes: "Restarted the gateway pool" }, new Date(T0.getTime() + min(60)));
  // B: answered in 30 minutes, resolved after five hours (both P1 targets breached).
  const t1 = new Date(T0.getTime() + DAY);
  await incident("b", t1, "Branch network outage");
  await moveIncident(fx.resolver.ctx, ids.b!, { to: "in_progress" }, new Date(t1.getTime() + min(30)));
  await moveIncident(fx.resolver.ctx, ids.b!, { to: "resolved", resolutionCode: "fixed", resolutionNotes: "Replaced the core switch" }, new Date(t1.getTime() + min(300)));
  // C: logged by mistake and cancelled; its clocks don't count.
  const t2 = new Date(T0.getTime() + 2 * DAY);
  await incident("c", t2, "Duplicate of the network outage");
  await moveIncident(fx.resolver.ctx, ids.c!, { to: "cancelled", reason: "Duplicate of the branch network outage" }, new Date(t2.getTime() + min(5)));
});

afterAll(async () => {
  await disconnectAll();
});

describe("KPI measurements", () => {
  it("computes a month's incident KPIs with their numerators and denominators", async () => {
    const out = await computeKpis(fx.tenantId, "2027-03", AFTER);
    const byCode = Object.fromEntries(out.map((k) => [k.code, k]));
    expect(byCode.inc_mtta?.value).toBe(20);
    expect(byCode.inc_mttr?.value).toBe(3);
    expect(byCode.inc_sla_met?.value).toBe(50);
    expect(byCode.inc_sla_met?.status).toBe("missed");
    expect(byCode.inc_major_pir?.value).toBeNull();
    expect(byCode.inc_major_pir?.status).toBe("no_data");

    const sla = await measurement("inc_sla_met");
    expect(sla).toMatchObject({ value: 50, numerator: 1, denominator: 2, source: "auto" });
    expect(sla?.periodEnd.toISOString().slice(0, 10)).toBe("2027-03-31");
    // P1/P2 incidents linked to a problem: two counted (the cancelled one is not), none linked.
    expect(await measurement("prb_p12_linked")).toMatchObject({ value: 0, numerator: 0, denominator: 2 });
  });

  it("counts a problem that is still open in the average age of open problems", async () => {
    await createProblem(fx.problemManager.ctx, { title: "Recurring gateway timeouts", description: "Three timeouts in a week", priority: 2, groupId: fx.groups.l1 }, T0);
    const out = await computeKpis(fx.tenantId, "2027-03", AFTER);
    // Opened on 7 March at 09:00 and open at the end of the month: about 24.6 days old.
    const age = out.find((k) => k.code === "prb_open_age")?.value;
    expect(age).toBeGreaterThan(24);
    expect(age).toBeLessThan(25);
  });

  it("keeps a value entered by hand through recalculations, and needs a note for it", async () => {
    const kpi = await o().kpiDefinition.findFirstOrThrow({ where: { tenantId: fx.tenantId, code: "chg_success_rate" } });
    await expect(recordKpiValue(pmo.ctx, kpi.id, "2027-03", 97, "short")).rejects.toThrow();
    await expect(recordKpiValue(fx.agent.ctx, kpi.id, "2027-03", 97, "From the change tool's monthly export")).rejects.toThrow();
    await recordKpiValue(pmo.ctx, kpi.id, "2027-03", 97, "From the change tool's monthly export");
    const out = await recalculateKpis(pmo.ctx, "2027-03", AFTER);
    expect(out.find((k) => k.code === "chg_success_rate")?.value).toBe(97);
    expect(await measurement("chg_success_rate")).toMatchObject({ value: 97, source: "manual" });
  });

  it("shows the dashboard with each KPI's trend and linked controls", async () => {
    const views = await kpiDashboard(fx.cio.ctx, "2027-03", 3);
    const sla = views.find((v) => v.code === "inc_sla_met");
    expect(sla?.series.map((p) => p.month)).toEqual(["2027-01", "2027-02", "2027-03"]);
    expect(sla?.current.value).toBe(50);
    expect(sla?.controls.map((c) => c.code)).toContain("3.3.8");
    await expect(kpiDashboard(fx.employee.ctx, "2027-03")).rejects.toThrow();
  });
});

describe("Evidence packages", () => {
  let manifest: PackageManifest;
  let packageId: string;

  it("builds a package per covered control and submits it as evidence against the KPI criterion", async () => {
    const results = await generatePackages(pmo.ctx, "2027-03", {}, AFTER);
    const byCode = Object.fromEntries(results.map((r) => [r.controlCode, r]));
    expect(byCode["3.3.8"]).toMatchObject({ status: "created", version: 1 });
    expect(byCode["3.4.9"]?.status).toBe("empty");
    packageId = byCode["3.3.8"]!.packageId!;

    const pkg = await o().evidencePackage.findUniqueOrThrow({ where: { id: packageId } });
    manifest = pkg.manifest as unknown as PackageManifest;
    expect(manifest.schema).toBe(MANIFEST_SCHEMA);
    expect(manifest.counts).toEqual({ incident: 3 });
    expect(manifest.records.map((r) => r.ref).sort()).toHaveLength(3);
    expect(manifest.kpis.find((k) => k.code === "inc_sla_met")).toMatchObject({ value: 50, status: "missed" });
    expect(manifest.control).toMatchObject({ frameworkCode: "SAMA-ITGF", code: "3.3.8" });

    const evidence = await o().evidence.findUniqueOrThrow({ where: { id: pkg.evidenceId! }, include: { controls: true } });
    expect(evidence).toMatchObject({ kind: "itsm_package", status: "submitted", createdById: pmo.membershipId, externalRef: `package:${packageId}` });
    expect(evidence.controls).toEqual([expect.objectContaining({ controlId: fx.itgf.controls["3.3.8"], criterionId: fx.itgf.criteria["L3-KPIS"] })]);
  });

  it("stores write-once files whose hashes match the manifest", async () => {
    const m = await packageFile(fx.cio.ctx, packageId, "manifest");
    expect(createHash("sha256").update(m.bytes).digest("hex")).toBe(m.sha256);
    const stored = JSON.parse(m.bytes.toString("utf8")) as PackageManifest;
    expect(stored.contentSha256).toBe(manifest.contentSha256);

    const xlsx = await packageFile(fx.cio.ctx, packageId, "xlsx");
    expect(stored.files.find((f) => f.name.endsWith(".xlsx"))?.sha256).toBe(xlsx.sha256);
    const sheets = Object.values(await readWorkbook(xlsx.bytes));
    expect(sheets).toHaveLength(3);
    // The records sheet: a header row and the three incidents.
    expect(sheets[2]).toHaveLength(4);

    const pdf = stored.files.find((f) => f.name.endsWith(".pdf"));
    if (pdf) {
      const file = await packageFile(fx.cio.ctx, packageId, "pdf");
      expect(file.bytes.subarray(0, 4).toString()).toBe("%PDF");
      expect(file.sha256).toBe(pdf.sha256);
    }
  });

  it("skips a control whose records did not change, and versions it when they did", async () => {
    const again = await generatePackages(pmo.ctx, "2027-03", { controlIds: [fx.itgf.controls["3.3.8"]!] }, AFTER);
    expect(again).toEqual([expect.objectContaining({ status: "unchanged", version: 1, packageId })]);

    await createIncident(fx.agent.ctx, { title: "Late-logged ATM fault", category: "hardware", impact: 2, urgency: 2, groupId: fx.groups.l1 }, new Date(T0.getTime() + 10 * DAY));
    const next = await generatePackages(pmo.ctx, "2027-03", { controlIds: [fx.itgf.controls["3.3.8"]!] }, new Date(AFTER.getTime() + DAY));
    expect(next[0]).toMatchObject({ status: "created", version: 2 });
    const forced = await generatePackages(pmo.ctx, "2027-03", { controlIds: [fx.itgf.controls["3.3.8"]!], force: true }, new Date(AFTER.getTime() + DAY));
    expect(forced[0]).toMatchObject({ status: "created", version: 3 });

    const list = await listPackages(fx.cio.ctx, { controlId: fx.itgf.controls["3.3.8"], month: "2027-03" });
    expect(list.map((p) => p.version)).toEqual([3, 2, 1]);
    await expect(generatePackages(fx.cio.ctx, "2027-03")).rejects.toThrow();
  });

  it("approves a package automatically when the tenant allows it and no KPI misses its target", async () => {
    const tenant = await o().tenant.findUniqueOrThrow({ where: { id: fx.tenantId } });
    const settings = (tenant.settings ?? {}) as Record<string, Record<string, unknown>>;
    await o().tenant.update({ where: { id: fx.tenantId }, data: { settings: { ...settings, itsm: { ...settings.itsm, packages: { autoApprove: true } } } } });
    await o().kpiDefinition.updateMany({ where: { tenantId: fx.tenantId, code: { startsWith: "prb_" } }, data: { target: null, warning: null } });
    // The worker has no actor: the package is filed by the control owner or, failing that, an administrator.
    const admin = await testActor({ tenantId: fx.tenantId, roles: ["tenant_admin"], name: "admin" });

    const results = await generateMonthlyPackages(fx.tenantId, "2027-03", new Date(AFTER.getTime() + 2 * DAY));
    const problems = results.find((r) => r.controlCode === "3.3.9");
    expect(problems).toMatchObject({ status: "created", autoApproved: true });
    expect(await o().evidence.findUniqueOrThrow({ where: { id: problems!.evidenceId! } })).toMatchObject({ status: "approved", createdById: admin.membershipId });
    // The incidents package misses the SLA target, so it waits for a reviewer.
    const incidents = results.find((r) => r.controlCode === "3.3.8");
    expect(incidents?.status).toBe("unchanged");

    // The daily job: on the package day (the 2nd by default) nothing has changed since, so no new package.
    const daily = await runItsmReporting(fx.tenantId, new Date("2027-04-02T05:00:00Z"));
    expect(daily.kpis).toBeGreaterThan(10);
    expect(daily.packages).toBe(0);
    expect(await o().kpiMeasurement.count({ where: { tenantId: fx.tenantId, periodStart: new Date("2027-04-01T00:00:00Z") } })).toBeGreaterThan(10);
  });
});

describe("Monthly SLA report", () => {
  it("counts the clocks stopped in the month per policy, leaving out cancelled records", async () => {
    const report = await slaReport(fx.cio.ctx, "2027-03");
    const resolution = report.rows.find((r) => r.recordType === "incident" && r.kind === "resolution" && r.policyCode.includes("P1"));
    expect(resolution).toMatchObject({ stopped: 2, met: 1, breached: 1, compliance: 50 });
    const response = report.rows.find((r) => r.recordType === "incident" && r.kind === "response" && r.policyCode.includes("P1"));
    expect(response).toMatchObject({ stopped: 2, met: 1, breached: 1 });
    expect(report.breaches.filter((b) => b.recordId === ids.b)).toHaveLength(2);
    expect(report.breaches.some((b) => b.recordId === ids.c)).toBe(false);

    const book = await readWorkbook(await slaReportWorkbook(fx.cio.ctx, "2027-03", "ar"));
    expect(Object.keys(book)).toEqual(["الملخص", "التجاوزات"]);
    await expect(slaReport(fx.employee.ctx, "2027-03")).rejects.toThrow();
  });
});

describe("Compliance bridge re-tagging", () => {
  it("re-applies changed rules to existing records", async () => {
    const rule = await o().bridgeRule.findFirstOrThrow({ where: { tenantId: fx.tenantId, code: "ITGF-INCIDENTS" } });
    const tagged = () => o().itsmControlTag.count({ where: { tenantId: fx.tenantId, recordType: "incident", controlId: fx.itgf.controls["3.3.8"] } });
    expect(await tagged()).toBe(4);
    await saveBridgeRule(pmo.ctx, rule.id, {
      name: rule.name as { ar: string; en: string },
      recordType: "incident",
      filter: { priority: [1] },
      controlRefs: rule.controlRefs,
      kpiCodes: rule.kpiCodes,
      packages: true,
      isActive: true,
    });
    expect(await retagAll(pmo.ctx, ["incident"])).toBe(4);
    expect(await tagged()).toBe(3);
    await expect(retagAll(fx.agent.ctx)).rejects.toThrow();
  });
});

describe("External ITSM sync", () => {
  const OPENED = new Date("2027-04-05T07:00:00Z");
  const adapter = new InMemoryItsmAdapter("fake");

  it("imports incidents once, skips unchanged ones, and keeps them read-only", async () => {
    adapter.put({ externalId: "EXT-1", title: "Card switch latency", impact: 1, urgency: 1, status: "in_progress", openedAt: OPENED, respondedAt: new Date(OPENED.getTime() + min(5)), groupCode: "AG-SD-L1" });
    adapter.put({ externalId: "EXT-2", title: "Printer queue stuck", impact: 3, urgency: 3, status: "new", openedAt: OPENED });
    adapter.put({ externalId: "EXT-BAD", title: "", impact: 9, urgency: 1, status: "new", openedAt: OPENED });

    const first = await syncIncidents(fx.tenantId, adapter, { now: new Date(OPENED.getTime() + min(30)) });
    expect(first).toMatchObject({ created: 2, updated: 0, unchanged: 0, failed: 1 });
    expect(first.errors[0]?.externalId).toBe("EXT-BAD");

    const ref = await o().externalRecordRef.findFirstOrThrow({ where: { tenantId: fx.tenantId, externalId: "EXT-1" } });
    const imported = await getIncident(fx.resolver.ctx, ref.recordId);
    expect(imported).toMatchObject({ source: "fake", canManage: false, priority: 1, status: "in_progress", channel: "monitoring" });
    expect(imported.group?.code).toBe("AG-SD-L1");
    expect(imported.sla.find((c) => c.kind === "response")?.stopped).toBe(true);
    await expect(moveIncident(fx.resolver.ctx, ref.recordId, { to: "on_hold", reason: "Waiting for the vendor" })).rejects.toBeInstanceOf(ConflictError);
    await expect(updateIncident(fx.resolver.ctx, ref.recordId, { title: "Renamed here" })).rejects.toBeInstanceOf(ConflictError);

    adapter.put({ externalId: "EXT-1", title: "Card switch latency", impact: 1, urgency: 1, status: "resolved", openedAt: OPENED, respondedAt: new Date(OPENED.getTime() + min(5)), resolvedAt: new Date(OPENED.getTime() + min(90)), resolutionCode: "fixed", groupCode: "AG-SD-L1" });
    const second = await syncIncidents(fx.tenantId, adapter, { now: new Date(OPENED.getTime() + min(120)) });
    expect(second).toMatchObject({ created: 0, updated: 1, unchanged: 1, failed: 1 });
    const resolved = await getIncident(fx.resolver.ctx, ref.recordId);
    expect(resolved.status).toBe("resolved");
    expect(resolved.sla.every((c) => c.stopped)).toBe(true);
    // Tagged by the (now P1-only) incidents rule; the P4 printer incident is not.
    expect(await o().itsmControlTag.count({ where: { recordType: "incident", recordId: ref.recordId } })).toBe(1);
    const printer = await o().externalRecordRef.findFirstOrThrow({ where: { tenantId: fx.tenantId, externalId: "EXT-2" } });
    expect(await o().itsmControlTag.count({ where: { recordType: "incident", recordId: printer.recordId } })).toBe(0);
    expect(await o().syncRun.count({ where: { tenantId: fx.tenantId, source: "fake" } })).toBe(2);
  });
});
