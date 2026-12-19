import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { db, disconnectAll } from "@murshid/db";
import { FsFileStore, sha256Hex } from "@murshid/integrations";
import { newId, SodViolationError } from "@murshid/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setChannelsForTesting } from "../channels";
import { withContext } from "../context";
import { ForbiddenError, NotFoundError, ValidationError } from "../errors";
import { closeLive } from "../notifications";
import { createTask, getTask, isConstraintError, setAssignee, taskHelp, transitionTask } from "../tasks";
import { createItgfFixture, grantCustomRole, refreshContext, testActor, textFile, type ItgfFixture, type TestActor } from "../testing";
import {
  createEvidence,
  evidenceFile,
  EvidenceIntegrityError,
  expireEvidence,
  getEvidence,
  listEvidence,
  reviewEvidence,
  runCoach,
  submitEvidence,
  updateEvidenceDraft,
  type CoachReport,
} from "./index";

let pmo: TestActor;
let executor: TestActor;
let reviewer: TestActor;
let domainOwner: TestActor;
let controlOwner: TestActor;
let outsider: TestActor;
let fx: ItgfFixture;
let tenantId: string;
let taskId: string;
let storeRoot: string;
const ids: Record<string, string> = {};

const o = () => db("owner");
const t = (en: string) => ({ ar: en, en });

const PROCEDURE = `Incident procedure, version 2.1, owner: IT Operations. Approved by the CIO on 3 March 2026.
Formal controls are defined and implemented for every incident, from logging to closure.`;
const KPI_REPORT = `Monthly incident KPI report, November 2026, owner: Service Desk. Approved by the IT Operations head.
Key performance indicators are measured monthly: resolution time, reopen rate and breaches of the resolution target.`;

const notified = (membershipId: string, type: string) => o().notification.count({ where: { membershipId, type } });
const statusOf = (controlCode: string) => o().controlStatus.findFirst({ where: { tenantId, controlId: fx.controls[controlCode]! } });

beforeAll(async () => {
  storeRoot = await mkdtemp(path.join(tmpdir(), "murshid-evidence-"));
  setChannelsForTesting({ store: new FsFileStore(storeRoot) });
  pmo = await testActor({ roles: ["pmo"], name: "Reem PMO", settings: { ai: { provider: "mock" } } });
  tenantId = pmo.ctx.tenantId;
  fx = await createItgfFixture(tenantId);
  executor = await testActor({ tenantId, roles: ["task_executor"], name: "Lama Executor" });
  reviewer = await testActor({ tenantId, roles: ["reviewer"], name: "Huda Reviewer" });
  domainOwner = await testActor({ tenantId, roles: [{ role: "domain_owner", scopeType: "domain", scopeId: fx.domains["3.3"]! }], name: "Dana Domain 3.3" });
  controlOwner = await testActor({ tenantId, roles: ["control_owner"], name: "Sami Control Owner" });
  outsider = await testActor({ tenantId, roles: [], name: "Nora Outsider" });
  // Dana owns control 3.3.8 and is a domain owner who approves evidence: a control-owner conflict.
  await o().controlStatus.create({
    data: { id: newId(), tenantId, controlId: fx.controls["3.3.8"]!, frameworkId: fx.frameworkId, assessedLevel: 2, targetLevel: 3, ownerId: domainOwner.membershipId },
  });

  taskId = await createTask(pmo.ctx, {
    title: t("Document the incident procedure"),
    controlId: fx.controls["3.3.8"]!,
    targetLevel: 3,
    dueDate: "2027-03-02",
    requiredEvidence: [t("Approved procedure"), t("KPI report")],
  });
  await withContext(pmo.ctx, async (tx) => {
    await setAssignee(tx, pmo.ctx, taskId, "owner", executor.membershipId);
    await setAssignee(tx, pmo.ctx, taskId, "reviewer", reviewer.membershipId);
  });
});

afterAll(async () => {
  setChannelsForTesting({ store: undefined });
  await rm(storeRoot, { recursive: true, force: true });
  await closeLive();
  await disconnectAll();
});

describe("uploading evidence", () => {
  it("stores the file by its SHA-256, links it to the task's criteria and runs the coach", async () => {
    const file = textFile(PROCEDURE, "incident-procedure.md");
    await expect(
      createEvidence(outsider.ctx, { taskId, requiredKey: "e1", title: "Incident procedure" }, file),
    ).rejects.toBeInstanceOf(NotFoundError);
    await expect(
      createEvidence(executor.ctx, { taskId, requiredKey: "e1", title: "Installer" }, textFile("x", "setup.exe")),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(createEvidence(executor.ctx, { taskId, requiredKey: "e9", title: "Unknown item" }, file)).rejects.toBeInstanceOf(
      ValidationError,
    );

    ids.v1 = await createEvidence(
      executor.ctx,
      { taskId, requiredKey: "e1", title: "Incident procedure", periodStart: "2026-03-01", periodEnd: "2026-11-30" },
      file,
    );
    const row = await o().evidence.findUniqueOrThrow({ where: { id: ids.v1 }, include: { controls: true, tasks: true } });
    expect(row).toMatchObject({ number: 1, version: 1, status: "draft", kind: "file", mimeType: "text/markdown", sha256: sha256Hex(file.bytes) });
    expect(row.storageKey).toBe(`tenants/${tenantId}/evidence/${row.sha256}`);
    expect(row.controls.map((c) => [c.controlId, c.criterionId])).toEqual([[fx.controls["3.3.8"], fx.criteria["L3-FORMAL-CONTROLS"]]]);
    expect(row.tasks.map((l) => l.requiredKey)).toEqual(["e1"]);

    const report = row.coachReport as unknown as CoachReport;
    expect(report.checks.map((c) => [c.key, c.severity])).toEqual([
      ["readable", "ok"],
      ["period", "ok"],
      ["valid_until", "info"],
    ]);
    expect(report.ai?.verdict).toBe("likely_sufficient");
    expect(report.ai?.criteria.map((c) => [c.code, c.status])).toEqual([["L3-FORMAL-CONTROLS", "covered"]]);
    expect(row.aiInteractionId).not.toBeNull();

    const detail = await getEvidence(executor.ctx, ids.v1);
    expect(detail).toMatchObject({ ref: "E-0001", can: { submit: true, review: false, coach: true, download: true } });
    expect(detail.links[0]!.requirement).toEqual(t("Approved procedure"));
    expect((await getTask(executor.ctx, taskId)).can.submitEvidence).toBe(true);
  });

  it("edits a draft and reruns the coach; the stored file never changes", async () => {
    await updateEvidenceDraft(executor.ctx, ids.v1!, { title: "Incident procedure v2.1", periodEnd: "2026-11-30", validUntil: "2027-12-31" });
    const report = await runCoach(executor.ctx, ids.v1!);
    expect(report.checks.find((c) => c.key === "valid_until")!.severity).toBe("ok");

    const error = await withContext(executor.ctx, (tx) =>
      tx.evidence.update({ where: { id: ids.v1! }, data: { sha256: "0".repeat(64) } }),
    ).catch((e: unknown) => e);
    expect(isConstraintError(error, "evidence_file_immutable")).toBe(true);
  });

  it("warns when the same file was uploaded before", async () => {
    ids.copy = await createEvidence(controlOwner.ctx, { controlId: fx.controls["3.3.9"]!, title: "Same procedure" }, textFile(PROCEDURE, "copy.md"));
    const copy = await getEvidence(controlOwner.ctx, ids.copy);
    expect(copy.coach!.checks.find((c) => c.key === "duplicate")?.text.en).toContain("E-0001");
    expect(copy.coach!.checks.find((c) => c.key === "requirement")?.severity).toBe("info");
  });
});

describe("review", () => {
  it("notifies the task's reviewer and keeps submitters and owners out of the decision", async () => {
    await transitionTask(executor.ctx, taskId, { to: "in_progress" });
    await submitEvidence(executor.ctx, ids.v1!);
    expect(await notified(reviewer.membershipId, "evidence.submitted")).toBe(1);
    await expect(submitEvidence(executor.ctx, ids.v1!)).rejects.toMatchObject({ details: { code: "not_draft" } });

    await expect(reviewEvidence(executor.ctx, ids.v1!, { verdict: "approve" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(reviewEvidence(pmo.ctx, ids.v1!, { verdict: "approve" })).rejects.toBeInstanceOf(ForbiddenError);
    // The control owner may not approve without an override.
    await expect(reviewEvidence(domainOwner.ctx, ids.v1!, { verdict: "approve" })).rejects.toBeInstanceOf(SodViolationError);
    expect((await getEvidence(domainOwner.ctx, ids.v1!)).needsSodOverride).toBe(true);

    const queue = await listEvidence(reviewer.ctx, { queue: "review" });
    expect(queue.map((r) => r.ref)).toEqual(["E-0001"]);
    expect(await listEvidence(executor.ctx, { queue: "review" })).toEqual([]);
  });

  it("rejects with a reason and sends the task back; a new version keeps the number", async () => {
    await transitionTask(executor.ctx, taskId, { to: "in_review" });
    await expect(reviewEvidence(reviewer.ctx, ids.v1!, { verdict: "reject", reason: "short" })).rejects.toBeInstanceOf(ValidationError);
    const rejected = await reviewEvidence(reviewer.ctx, ids.v1!, { verdict: "reject", reason: "The approval signature page is missing." });
    expect(rejected).toEqual({ status: "rejected", levelChanges: [], taskMoves: [{ taskId, to: "in_progress" }] });
    expect(await notified(executor.membershipId, "evidence.rejected")).toBe(1);
    expect((await getTask(executor.ctx, taskId)).status).toBe("in_progress");

    ids.v2 = await createEvidence(
      executor.ctx,
      { previousId: ids.v1!, title: "Incident procedure v2.1 (signed)", periodEnd: "2026-11-30", validUntil: "2027-12-31" },
      textFile(`${PROCEDURE}\nSigned: CIO.`, "incident-procedure-signed.md"),
    );
    const v2 = await getEvidence(executor.ctx, ids.v2);
    expect(v2).toMatchObject({ ref: "E-0001", version: 2, superseded: false });
    expect(v2.versions.map((v) => [v.version, v.status])).toEqual([
      [1, "rejected"],
      [2, "draft"],
    ]);
    expect(v2.links.map((l) => l.requiredKey)).toEqual(["e1"]);
    expect((await getEvidence(executor.ctx, ids.v1!)).superseded).toBe(true);
    await expect(createEvidence(executor.ctx, { previousId: ids.v1!, kind: "link", title: "Again", externalUrl: "https://intranet.example/x" })).rejects.toMatchObject({
      details: { code: "not_latest_version" },
    });
    expect((await listEvidence(executor.ctx, { queue: "mine" })).map((r) => [r.ref, r.version])).toEqual([["E-0001", 2]]);
  });

  it("approval raises the evidence-backed level once every criterion of the level is met, and closes the task", async () => {
    await submitEvidence(executor.ctx, ids.v2!);
    await transitionTask(executor.ctx, taskId, { to: "in_review" });
    const first = await reviewEvidence(reviewer.ctx, ids.v2!, { verdict: "approve" });
    // One of two level 3 criteria: evidence exists but no level is proven yet; the task stays in review.
    expect(first).toMatchObject({ status: "approved", taskMoves: [] });
    expect(first.levelChanges).toEqual([{ controlId: fx.controls["3.3.8"], before: null, after: 0 }]);
    expect((await getTask(executor.ctx, taskId)).status).toBe("in_review");

    ids.kpi = await createEvidence(
      executor.ctx,
      { taskId, requiredKey: "e2", title: "Incident KPI report", periodEnd: "2026-11-30", validUntil: "2028-06-30" },
      textFile(KPI_REPORT, "kpi-report.md"),
    );
    await submitEvidence(executor.ctx, ids.kpi);
    const second = await reviewEvidence(reviewer.ctx, ids.kpi, { verdict: "approve" });
    expect(second.levelChanges).toEqual([{ controlId: fx.controls["3.3.8"], before: 0, after: 3 }]);
    expect(second.taskMoves).toEqual([{ taskId, to: "done" }]);
    expect((await getTask(executor.ctx, taskId)).status).toBe("done");

    expect(await statusOf("3.3.8")).toMatchObject({ assessedLevel: 2, evidenceBackedLevel: 3 });
    const snapshot = await o().maturitySnapshot.findFirst({
      where: { tenantId, scope: "control", scopeId: fx.controls["3.3.8"]!, source: "evidence" },
      orderBy: { takenAt: "desc" },
    });
    expect(snapshot).toMatchObject({ level: 3, target: 3, atTarget: 1 });
    expect(await notified(executor.membershipId, "evidence.approved")).toBe(2);

    // Decided evidence is frozen.
    const error = await withContext(executor.ctx, (tx) => tx.evidence.update({ where: { id: ids.kpi! }, data: { title: "Changed" } })).catch((e: unknown) => e);
    expect(isConstraintError(error, "evidence_decided_immutable")).toBe(true);
  });

  it("lets a control owner approve only with sod:override and a written reason", async () => {
    ids.direct = await createEvidence(controlOwner.ctx, { controlId: fx.controls["3.3.8"]!, criterionIds: [fx.criteria["L3-KPIS"]!], title: "KPI dashboard", kind: "link", externalUrl: "https://bi.example/incidents" });
    await submitEvidence(controlOwner.ctx, ids.direct);
    await expect(
      reviewEvidence(domainOwner.ctx, ids.direct, { verdict: "approve", sodOverrideReason: "Only approver available this week." }),
    ).rejects.toBeInstanceOf(SodViolationError);
    await grantCustomRole(tenantId, domainOwner.membershipId, "sod_officer", ["sod:override"]);
    await refreshContext(domainOwner);
    await reviewEvidence(domainOwner.ctx, ids.direct, { verdict: "approve", sodOverrideReason: "Only approver available this week." });
    const review = await o().evidenceReview.findFirstOrThrow({ where: { evidenceId: ids.direct } });
    expect(review.sodOverrideReason).toBe("Only approver available this week.");
    const override = await o().auditLog.findFirst({ where: { tenantId, action: "sod.override", entityId: ids.direct } });
    expect(override?.reason).toBe("Only approver available this week.");
  });
});

describe("files", () => {
  it("serves the stored file after checking its hash, and audits the download", async () => {
    const file = await evidenceFile(reviewer.ctx, ids.v2!);
    expect(file.fileName).toBe("incident-procedure-signed.md");
    expect(file.bytes.toString("utf8")).toContain("Signed: CIO.");
    await expect(evidenceFile(outsider.ctx, ids.v2!)).rejects.toBeInstanceOf(NotFoundError);
    expect(await o().auditLog.count({ where: { tenantId, action: "evidence.download", entityId: ids.v2! } })).toBe(1);

    // Someone edits the file on disk behind the application's back.
    const target = path.join(storeRoot, "tenants", tenantId, "evidence", file.sha256);
    await chmod(target, 0o640);
    await writeFile(target, "tampered");
    await expect(evidenceFile(reviewer.ctx, ids.v2!)).rejects.toBeInstanceOf(EvidenceIntegrityError);
  });
});

describe("expiry", () => {
  it("warns before the valid-until date, once", async () => {
    const first = await expireEvidence(tenantId, new Date("2027-12-20T06:00:00Z"));
    expect(first).toMatchObject({ expired: 0, levelChanges: 0 });
    expect(first.warned).toBeGreaterThan(0);
    expect(await notified(executor.membershipId, "evidence.expiring")).toBe(1);
    expect((await expireEvidence(tenantId, new Date("2027-12-21T06:00:00Z"))).warned).toBe(0);
  });

  it("expires lapsed evidence and lowers the evidence-backed level it proved", async () => {
    // 2027-12-31 is the last valid day: still valid at 23:00 in Riyadh (20:00 UTC), gone at 00:30.
    expect((await expireEvidence(tenantId, new Date("2027-12-31T20:00:00Z"))).expired).toBe(0);
    expect((await expireEvidence(tenantId, new Date("2027-12-31T21:30:00Z"))).expired).toBe(1);
    const v2 = await o().evidence.findUniqueOrThrow({ where: { id: ids.v2! } });
    expect(v2.status).toBe("expired");
    // The KPI report alone no longer proves level 3.
    expect(await statusOf("3.3.8")).toMatchObject({ evidenceBackedLevel: 0 });
    expect(await notified(executor.membershipId, "evidence.expired")).toBe(1);
    expect(await notified(domainOwner.membershipId, "evidence.expired")).toBe(1);
  });
});

describe("in-task help", () => {
  it("explains the task and its evidence, logged like any AI call", async () => {
    const result = await taskHelp(executor.ctx, taskId, "What should the KPI report contain?");
    expect(result.help.steps.length).toBeGreaterThanOrEqual(2);
    expect(result.grounding).toBe("general");
    const log = await o().aiInteraction.findUniqueOrThrow({ where: { id: result.interactionId } });
    expect(log).toMatchObject({ feature: "task.help", promptId: "task.help", outcome: "ok" });
    await expect(taskHelp(outsider.ctx, taskId)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(taskHelp(reviewer.ctx, taskId)).rejects.toBeInstanceOf(ForbiddenError);
  });
});
