import { db, disconnectAll } from "@murshid/db";
import { newId, SodViolationError } from "@murshid/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ZodError } from "zod";
import { withContext } from "../context";
import { ConflictError, ForbiddenError, ValidationError } from "../errors";
import { isConstraintError } from "../tasks";
import { createItsmFixture, grantCustomRole, grantRoles, refreshContext, testActor, type ItsmFixture, type TestActor } from "../testing";
import {
  addRelationship,
  applyReconciliation,
  cmdbHealth,
  createChange,
  createPatch,
  decideChange,
  decidePatchException,
  decideServiceRequest,
  deleteFreezeWindow,
  dependencyMap,
  getChange,
  getPatch,
  getRequest,
  InvalidAnswersError,
  moveChange,
  moveRelease,
  moveRequest,
  patchCoverageReport,
  recordDeployment,
  requestPatchException,
  reviewChangeSecurity,
  runReconciliation,
  saveCatalogItem,
  saveChangeReview,
  saveCi,
  saveFreezeWindow,
  saveRelease,
  saveTemplate,
  scheduleMeeting,
  setChangeRelease,
  submitRequest,
  sweepPatches,
} from "./index";

let fx: ItsmFixture;
let admin: TestActor;
const ci: Record<string, string> = {};
const o = () => db("owner");
const T0 = new Date("2027-03-07T06:00:00Z");
const day = (n: number) => new Date(T0.getTime() + n * 86_400_000);

const LOW_RISK = {
  scope: "single_ci",
  outage: "within_window",
  complexity: "routine",
  testing: "tested_like_production",
  rollback: "tested",
  experience: "done_before",
  security: "none",
};
const PLANS = { implementationPlan: "Apply the update with the vendor runbook", testPlan: "Smoke tests on the DR copy", rollbackPlan: "Restore the snapshot taken before" };

async function notificationsOf(membershipId: string, type: string) {
  return o().notification.findMany({ where: { membershipId, type } });
}

async function approvalRequestOf(subjectId: string) {
  return o().approvalRequest.findFirstOrThrow({ where: { subjectId, status: { not: "cancelled" } }, orderBy: { createdAt: "desc" } });
}

beforeAll(async () => {
  fx = await createItsmFixture();
  admin = await testActor({ tenantId: fx.tenantId, roles: ["tenant_admin"], name: "admin" });
  const save = async (key: string, input: Parameters<typeof saveCi>[2]) => (ci[key] = (await saveCi(fx.changeManager.ctx, null, input)).id);
  await save("service", { name: "Internet Banking", ciClass: "business_service", criticality: "critical" });
  await save("app", { name: "IB Web App", ciClass: "application", criticality: "critical" });
  await save("srv1", { name: "srv-ib-01", ciClass: "server", securityRelevant: true, attributes: { ip: "10.0.0.1", os: "RHEL 9" } });
  await save("srv2", { name: "srv-ib-02", ciClass: "server", attributes: { ip: "10.0.0.2" } });
  await save("db", { name: "db-ib-01", ciClass: "database", ownerId: fx.resolver.membershipId });
});

afterAll(async () => {
  await disconnectAll();
});

describe("CMDB", () => {
  it("keeps names unique, refuses loops and maps dependencies both ways", async () => {
    await expect(saveCi(fx.changeManager.ctx, null, { name: "SRV-IB-01", ciClass: "server" })).rejects.toBeInstanceOf(ConflictError);
    await expect(saveCi(fx.resolver.ctx, null, { name: "x-1", ciClass: "server" })).rejects.toBeInstanceOf(ForbiddenError);

    await addRelationship(fx.changeManager.ctx, { fromId: ci.service!, toId: ci.app!, type: "depends_on" });
    await addRelationship(fx.changeManager.ctx, { fromId: ci.app!, toId: ci.srv1!, type: "runs_on" });
    await addRelationship(fx.changeManager.ctx, { fromId: ci.app!, toId: ci.db!, type: "depends_on" });
    await expect(addRelationship(fx.changeManager.ctx, { fromId: ci.srv1!, toId: ci.service!, type: "depends_on" })).rejects.toBeInstanceOf(ConflictError);
    // connects_to may loop (two servers talking to each other).
    await addRelationship(fx.changeManager.ctx, { fromId: ci.srv1!, toId: ci.srv2!, type: "connects_to" });
    await addRelationship(fx.changeManager.ctx, { fromId: ci.srv2!, toId: ci.srv1!, type: "connects_to" });

    const map = await dependencyMap(fx.resolver.ctx, ci.srv1!, 3);
    const level = Object.fromEntries(map.nodes.map((n) => [n.name, n.level]));
    expect(level["srv-ib-01"]).toBe(0);
    expect(level["IB Web App"]).toBe(1);
    expect(level["Internet Banking"]).toBe(2);
    expect(Math.abs(level["srv-ib-02"]!)).toBe(1);
    expect(map.edges.length).toBeGreaterThanOrEqual(4);
  });

  it("reconciles a discovery export and applies the drift", async () => {
    const csv = ["name,ci_class,ip,os", "srv-ib-01,server,10.0.0.10,RHEL 9", "srv-ib-02,server,10.0.0.2,", "db-ib-01,database,,", "srv-ghost,server,10.9.9.9,"].join("\n");
    const run = await runReconciliation(fx.changeManager.ctx, { source: "discovery", fileName: "export.csv", csv });
    expect(run.matched).toBe(2);
    expect(run.drifted).toBe(1);
    expect(run.unknown).toBe(1);
    // Business services and applications are not expected in a discovery export.
    expect(run.missing).toBe(0);

    const applied = await applyReconciliation(fx.changeManager.ctx, run.id);
    expect(applied.updated).toBe(1);
    expect(applied.stamped).toBe(3);
    const srv1 = await o().configurationItem.findUniqueOrThrow({ where: { id: ci.srv1! } });
    expect((srv1.attributes as Record<string, unknown>).ip).toBe("10.0.0.10");
    expect(srv1.lastReconciledAt).not.toBeNull();
    await expect(applyReconciliation(fx.changeManager.ctx, run.id)).rejects.toBeInstanceOf(ConflictError);

    const health = await cmdbHealth(fx.resolver.ctx);
    expect(health.discoverable).toBe(3);
    expect(health.reconciled).toBe(3);
    expect(health.servicesMapped).toBe(1);
  });
});

describe("normal changes and the CAB", () => {
  it("needs a security review for security-relevant items, and two CAB approvals from people other than the requester", async () => {
    const { id } = await createChange(
      fx.resolver.ctx,
      {
        title: "Upgrade the IB web server",
        type: "normal",
        category: "infrastructure",
        riskAnswers: LOW_RISK,
        ...PLANS,
        plannedStart: day(7),
        plannedEnd: new Date(day(7).getTime() + 2 * 3_600_000),
        serviceId: ci.service!,
        ciIds: [ci.srv1!],
      },
      T0,
    );
    let row = await o().changeRequest.findUniqueOrThrow({ where: { id } });
    expect(row.riskLevel).toBe("low");
    expect(row.securityReviewRequired).toBe(true);

    await moveChange(fx.resolver.ctx, id, { to: "submitted" }, T0);
    expect(await notificationsOf(fx.changeManager.membershipId, "itsm.change_review")).toHaveLength(1);
    await expect(moveChange(fx.resolver.ctx, id, { to: "assessment" })).rejects.toBeInstanceOf(ForbiddenError);
    await moveChange(fx.changeManager.ctx, id, { to: "assessment" }, T0);
    await expect(moveChange(fx.changeManager.ctx, id, { to: "cab_review" })).rejects.toBeInstanceOf(ConflictError);

    // The requester is in the security group but can't review their own change.
    await expect(reviewChangeSecurity(fx.resolver.ctx, id, { decision: "approve", notes: "Looks fine to me" })).rejects.toBeInstanceOf(SodViolationError);
    await reviewChangeSecurity(fx.security.ctx, id, { decision: "approve", notes: "Hardening baseline kept; logging unchanged" }, T0);
    await moveChange(fx.changeManager.ctx, id, { to: "cab_review" }, T0);
    expect(await notificationsOf(fx.cab1.membershipId, "itsm.change_review")).toHaveLength(1);

    // Even the database refuses an approval recorded under the requester's name.
    const error = await withContext(fx.resolver.ctx, (tx) =>
      tx.changeApproval.create({ data: { id: newId(), tenantId: fx.tenantId, changeId: id, approverId: fx.resolver.membershipId, role: "cab", decision: "approve" } }),
    ).catch((e: unknown) => e);
    expect(isConstraintError(error, "change_approval_not_requester")).toBe(true);

    expect(await decideChange(fx.cab1.ctx, id, { decision: "approve" }, T0)).toBe("cab_review");
    await expect(decideChange(fx.cab1.ctx, id, { decision: "approve" })).rejects.toBeInstanceOf(ConflictError);
    await expect(decideChange(fx.cio.ctx, id, { decision: "approve" })).rejects.toBeInstanceOf(ForbiddenError);
    expect(await decideChange(fx.cab2.ctx, id, { decision: "approve" }, T0)).toBe("approved");
    expect(await notificationsOf(fx.resolver.membershipId, "itsm.change_decided")).toHaveLength(1);

    // A freeze on servers blocks scheduling until it is lifted.
    const freeze = await saveFreezeWindow(fx.changeManager.ctx, null, { name: { ar: "تجميد نهاية الربع", en: "Quarter-end freeze" }, startsAt: day(6), endsAt: day(9), ciClasses: ["server"] });
    await expect(moveChange(fx.changeManager.ctx, id, { to: "scheduled" })).rejects.toBeInstanceOf(ConflictError);
    await deleteFreezeWindow(fx.changeManager.ctx, freeze);
    await moveChange(fx.changeManager.ctx, id, { to: "scheduled" }, T0);

    await moveChange(fx.resolver.ctx, id, { to: "implementing" }, day(7));
    await expect(moveChange(fx.resolver.ctx, id, { to: "review" })).rejects.toBeInstanceOf(ValidationError);
    await moveChange(fx.resolver.ctx, id, { to: "review", outcome: "successful" }, day(7));
    await expect(moveChange(fx.changeManager.ctx, id, { to: "closed" })).rejects.toBeInstanceOf(ConflictError);
    await saveChangeReview(fx.changeManager.ctx, id, { objectivesMet: true, notes: "Upgrade done in the window, no incidents" }, day(8));
    await moveChange(fx.changeManager.ctx, id, { to: "closed" }, day(8));
    row = await o().changeRequest.findUniqueOrThrow({ where: { id } });
    expect(row.status).toBe("closed");
    expect(row.outcome).toBe("successful");

    const detail = await getChange(fx.changeManager.ctx, id);
    expect(detail.approvals.filter((a) => a.role === "cab").length).toBe(2);
    expect(detail.tags.map((t) => t.code)).toEqual(expect.arrayContaining(["3.4.1"]));
  });

  it("rejects a change on any CAB rejection", async () => {
    const { id } = await createChange(fx.resolver.ctx, { title: "Swap DB storage", type: "normal", category: "database", riskAnswers: LOW_RISK, ...PLANS, plannedStart: day(20), plannedEnd: day(21), ciIds: [ci.db!] }, T0);
    await moveChange(fx.resolver.ctx, id, { to: "submitted" }, T0);
    await moveChange(fx.changeManager.ctx, id, { to: "assessment" }, T0);
    await moveChange(fx.changeManager.ctx, id, { to: "cab_review" }, T0);
    await expect(decideChange(fx.cab1.ctx, id, { decision: "reject" })).rejects.toBeInstanceOf(ZodError);
    expect(await decideChange(fx.cab1.ctx, id, { decision: "reject", reason: "No storage vendor support booked" }, T0)).toBe("rejected");
  });

  it("approves an emergency change with one ECAB vote and a standard change from its template", async () => {
    const { id } = await createChange(fx.resolver.ctx, { title: "Hotfix TLS config", type: "emergency", category: "security", riskAnswers: LOW_RISK, ...PLANS, ciIds: [ci.srv2!] }, T0);
    await moveChange(fx.resolver.ctx, id, { to: "submitted" }, T0);
    await moveChange(fx.changeManager.ctx, id, { to: "cab_review" }, T0);
    await expect(decideChange(fx.cab2.ctx, id, { decision: "approve" })).rejects.toBeInstanceOf(ForbiddenError);
    expect(await decideChange(fx.cab1.ctx, id, { decision: "approve" }, T0)).toBe("approved");

    const templateId = await saveTemplate(fx.changeManager.ctx, null, {
      code: "STD-RESTART",
      name: { ar: "إعادة تشغيل خادم تطبيقات", en: "Restart an application server" },
      category: "infrastructure",
      implementationPlan: "Drain, restart, verify health checks",
      rollbackPlan: "Start the previous instance",
      ciClasses: ["server"],
    });
    await expect(createChange(fx.resolver.ctx, { title: "Restart srv-ib-01", type: "standard", category: "infrastructure", templateId, ciIds: [ci.srv1!] })).rejects.toBeInstanceOf(ValidationError);
    const std = await createChange(fx.resolver.ctx, { title: "Restart srv-ib-02", type: "standard", category: "infrastructure", templateId, ciIds: [ci.srv2!], plannedStart: day(3), plannedEnd: day(3.1) }, T0);
    expect(await moveChange(fx.resolver.ctx, std.id, { to: "scheduled" }, T0)).toBe("scheduled");
  });

  it("schedules a CAB meeting and invites the members", async () => {
    const { id } = await createChange(fx.resolver.ctx, { title: "Network ACL update", type: "normal", category: "network", riskAnswers: LOW_RISK, ...PLANS, plannedStart: day(30), plannedEnd: day(30.1), ciIds: [ci.srv2!] }, T0);
    await moveChange(fx.resolver.ctx, id, { to: "submitted" }, T0);
    const meeting = await scheduleMeeting(fx.changeManager.ctx, { groupId: fx.groups.cab, scheduledAt: day(2), location: "Board room", changeIds: [id] }, T0);
    expect(meeting.number).toBeGreaterThan(0);
    expect(await notificationsOf(fx.cab2.membershipId, "itsm.cab_scheduled")).toHaveLength(1);
    await expect(scheduleMeeting(fx.changeManager.ctx, { groupId: fx.groups.l1, scheduledAt: day(2) })).rejects.toBeInstanceOf(ValidationError);
  });

  it("deploys a release only when its changes are closed", async () => {
    const { id } = await saveRelease(fx.changeManager.ctx, null, { name: "IB spring release", version: "2027.1", plannedDate: "2027-04-01" });
    const change = await createChange(fx.resolver.ctx, { title: "IB release bundle", type: "normal", category: "application", riskAnswers: LOW_RISK, ...PLANS, ciIds: [ci.app!] }, T0);
    await setChangeRelease(fx.changeManager.ctx, change.id, id);
    await moveRelease(fx.changeManager.ctx, id, { to: "in_progress" });
    await expect(moveRelease(fx.changeManager.ctx, id, { to: "deployed" })).rejects.toBeInstanceOf(ConflictError);
    await moveChange(fx.resolver.ctx, change.id, { to: "cancelled", reason: "Bundled into the summer release instead" });
    await moveRelease(fx.changeManager.ctx, id, { to: "deployed" });
    expect((await o().release.findUniqueOrThrow({ where: { id } })).status).toBe("deployed");
  });
});

describe("service requests", () => {
  let itemId: string;
  let openItemId: string;

  beforeAll(async () => {
    itemId = (
      await saveCatalogItem(admin.ctx, null, {
        code: "ACC-VPN",
        name: { ar: "صلاحية الشبكة الافتراضية", en: "VPN access" },
        description: { ar: "وصول عن بعد", en: "Remote access" },
        category: "access",
        form: [
          { key: "justification", type: "textarea", label: { ar: "المبرر", en: "Justification" }, required: true },
          { key: "days", type: "number", label: { ar: "المدة بالأيام", en: "Days" }, required: true, min: 1, max: 90 },
        ],
        approvalSteps: [{ key: "it", name: { ar: "اعتماد التقنية", en: "IT approval" }, roleKeys: ["cio"] }],
        fulfilmentGroupId: fx.groups.l1,
        expectedDays: 2,
      })
    ).id;
    openItemId = (
      await saveCatalogItem(admin.ctx, null, {
        code: "HW-MOUSE",
        name: { ar: "فأرة", en: "Mouse" },
        description: { ar: "", en: "" },
        category: "hardware",
        fulfilmentGroupId: fx.groups.l1,
      })
    ).id;
  });

  it("checks answers, waits for approval with the clock paused, then fulfils", async () => {
    const bad = await submitRequest(fx.employee.ctx, { itemId, answers: { days: 200, color: "red" } }).catch((e: unknown) => e);
    expect(bad).toBeInstanceOf(InvalidAnswersError);
    expect((bad as InvalidAnswersError).fields).toEqual({ justification: "required", days: "too_large", color: "unknown_field" });

    const { id } = await submitRequest(fx.employee.ctx, { itemId, answers: { justification: "Working from the DR site next month", days: "30" } }, T0);
    let req = await o().serviceRequest.findUniqueOrThrow({ where: { id } });
    expect(req.status).toBe("pending_approval");
    expect(req.answers).toEqual({ justification: "Working from the DR site next month", days: 30 });
    const timer = await o().slaTimer.findFirstOrThrow({ where: { recordId: id } });
    expect(timer.pausedAt).not.toBeNull();
    expect(await notificationsOf(fx.cio.membershipId, "approval.requested")).toHaveLength(1);

    const approval = await approvalRequestOf(id);
    await expect(decideServiceRequest(fx.employee.ctx, approval.id, { verdict: "approve" })).rejects.toThrow();
    const outcome = await decideServiceRequest(fx.cio.ctx, approval.id, { verdict: "approve" }, new Date(T0.getTime() + 3_600_000));
    expect(outcome.status).toBe("approved");
    req = await o().serviceRequest.findUniqueOrThrow({ where: { id } });
    expect(req.status).toBe("approved");
    expect((await o().slaTimer.findFirstOrThrow({ where: { recordId: id } })).pausedAt).toBeNull();
    expect(await notificationsOf(fx.employee.membershipId, "itsm.request_update")).toHaveLength(1);
    expect(await notificationsOf(fx.lead.membershipId, "itsm.request_assigned")).toHaveLength(1);

    await expect(moveRequest(fx.employee.ctx, id, { to: "in_fulfilment" })).rejects.toBeInstanceOf(ForbiddenError);
    await moveRequest(fx.resolver.ctx, id, { to: "in_fulfilment" }, T0);
    await expect(moveRequest(fx.resolver.ctx, id, { to: "fulfilled" })).rejects.toBeInstanceOf(ValidationError);
    await moveRequest(fx.resolver.ctx, id, { to: "fulfilled", notes: "VPN profile issued for 30 days" }, T0);
    expect((await o().slaTimer.findFirstOrThrow({ where: { recordId: id } })).stoppedAt).not.toBeNull();

    const detail = await getRequest(fx.employee.ctx, id);
    expect(detail.status).toBe("fulfilled");
    expect(detail.approval?.status).toBe("approved");
    expect(detail.activity.some((a) => a.kind === "work_note")).toBe(false);
  });

  it("closes a rejected request and lets the requester cancel their own", async () => {
    const { id } = await submitRequest(fx.employee.ctx, { itemId, answers: { justification: "Testing", days: 1 } }, T0);
    const approval = await approvalRequestOf(id);
    await decideServiceRequest(fx.cio.ctx, approval.id, { verdict: "reject", reason: "Use the virtual desktop instead" }, T0);
    const req = await o().serviceRequest.findUniqueOrThrow({ where: { id } });
    expect(req.status).toBe("rejected");
    expect(req.closedAt).not.toBeNull();

    const open = await submitRequest(fx.employee.ctx, { itemId: openItemId }, T0);
    expect((await o().serviceRequest.findUniqueOrThrow({ where: { id: open.id } })).status).toBe("submitted");
    await moveRequest(fx.employee.ctx, open.id, { to: "cancelled", reason: "Found a spare one in the office" }, T0);
    expect((await o().serviceRequest.findUniqueOrThrow({ where: { id: open.id } })).status).toBe("cancelled");
  });

  it("never lets the requester approve their own request", async () => {
    await grantRoles(fx.tenantId, fx.cio.membershipId, ["task_executor"]);
    await refreshContext(fx.cio);
    const { id } = await submitRequest(fx.cio.ctx, { itemId, answers: { justification: "Travelling to the regional office", days: 5 } }, T0);
    const approval = await approvalRequestOf(id);
    await expect(decideServiceRequest(fx.cio.ctx, approval.id, { verdict: "approve" })).rejects.toBeInstanceOf(SodViolationError);
  });
});

describe("patches", () => {
  it("sets the target from the severity policy and completes when every in-scope CI is patched", async () => {
    await expect(
      createPatch(fx.changeManager.ctx, { reference: "CVE-2027-0001", title: "OpenSSL fix", vendor: "OpenSSL", severity: "critical", releasedAt: "2027-03-01", targetDate: "2027-04-30" }),
    ).rejects.toBeInstanceOf(ValidationError);
    const { id } = await createPatch(
      fx.changeManager.ctx,
      { reference: "CVE-2027-0001", title: "OpenSSL fix", vendor: "OpenSSL", severity: "critical", releasedAt: "2027-03-01", ciIds: [ci.srv1!, ci.srv2!] },
      T0,
    );
    let patch = await getPatch(fx.resolver.ctx, id, T0);
    expect(patch.targetDate).toBe("2027-03-15");
    expect(patch.inScope).toBe(2);

    expect(await recordDeployment(fx.changeManager.ctx, id, ci.srv1!, { status: "deployed" }, day(1))).toBe("in_progress");
    expect(await recordDeployment(fx.changeManager.ctx, id, ci.srv2!, { status: "not_applicable", notes: "Uses the system library" }, day(2))).toBe("completed");
    patch = await getPatch(fx.resolver.ctx, id, day(20));
    expect(patch.overdue).toBe(false);
    expect(patch.tags.map((t) => t.code)).toContain("3.4.9");

    const report = await patchCoverageReport(fx.resolver.ctx, "2027-03-01", "2027-03-31", day(20));
    const critical = report.find((r) => r.severity === "critical")!;
    expect(critical.completed).toBe(1);
    expect(critical.withinTarget).toBe(1);
    expect(critical.coverage).toBe(1);
  });

  it("needs a different person with approval rights to grant an exception, which lapses on its expiry", async () => {
    const { id } = await createPatch(
      fx.changeManager.ctx,
      { reference: "VSA-2027-17", title: "Hypervisor update", vendor: "Vendor X", severity: "high", releasedAt: "2027-03-01", ciIds: [ci.srv1!] },
      T0,
    );
    await requestPatchException(fx.resolver.ctx, id, { reason: "The vendor build breaks the HSM driver", expiresAt: "2027-04-15" }, T0);
    await expect(decidePatchException(fx.resolver.ctx, id, { approve: true })).rejects.toBeInstanceOf(ForbiddenError);

    // Someone holding both rights still can't approve their own request.
    await grantCustomRole(fx.tenantId, fx.cab2.membershipId, "patch_lead", ["itsm.change:manage", "itsm.change:read"]);
    await refreshContext(fx.cab2);
    const other = await createPatch(fx.changeManager.ctx, { reference: "VSA-2027-18", title: "Firmware", vendor: "Vendor X", severity: "low", releasedAt: "2027-03-01", ciIds: [ci.srv2!] }, T0);
    await requestPatchException(fx.cab2.ctx, other.id, { reason: "Firmware needs a site visit next quarter", expiresAt: "2027-05-01" }, T0);
    await expect(decidePatchException(fx.cab2.ctx, other.id, { approve: true })).rejects.toBeInstanceOf(SodViolationError);

    await decidePatchException(fx.cab1.ctx, id, { approve: true }, T0);
    let row = await o().patch.findUniqueOrThrow({ where: { id }, include: { deployments: true } });
    expect(row.status).toBe("exception");
    expect(row.deployments.map((d) => d.status)).toEqual(["excepted"]);

    expect(await sweepPatches(fx.tenantId, new Date("2027-04-10T06:00:00Z"))).toBe(0);
    expect(await sweepPatches(fx.tenantId, new Date("2027-04-16T06:00:00Z"))).toBe(1);
    row = await o().patch.findUniqueOrThrow({ where: { id }, include: { deployments: true } });
    expect(row.status).toBe("open");
    expect(row.deployments.map((d) => d.status)).toEqual(["pending"]);
  });
});
