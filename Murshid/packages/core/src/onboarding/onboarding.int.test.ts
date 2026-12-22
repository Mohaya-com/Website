import { db, disconnectAll } from "@murshid/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ForbiddenError } from "../errors";
import { createEvidence, getEvidence } from "../evidence";
import { getTask } from "../tasks";
import { createItgfFixture, refreshContext, testActor, textFile, type ItgfFixture, type TestActor } from "../testing";
import {
  assignGaps,
  chooseFrameworks,
  classifyUpload,
  completeSetup,
  createTeam,
  documentChecklist,
  domainResponsibilities,
  frameworkChoices,
  needsSetup,
  proposeTasks,
  recordManualEntry,
  removeExemption,
  reopenSetup,
  saveResponsibilities,
  setupState,
  uploadDocument,
} from "./index";

let admin: TestActor;
let owner: TestActor;
let outsider: TestActor;
let fixture: ItgfFixture;

const file = (text: string, name: string) => {
  const f = textFile(text, name);
  return { bytes: f.bytes, fileName: f.fileName };
};

beforeAll(async () => {
  admin = await testActor({ roles: ["tenant_admin"], settings: { ai: { provider: "mock" }, setup: { status: "pending" } } });
  owner = await testActor({ tenantId: admin.ctx.tenantId, roles: ["task_executor"], name: "owner" });
  outsider = await testActor({ tenantId: admin.ctx.tenantId, roles: ["control_owner"], name: "outsider" });
  fixture = await createItgfFixture(admin.ctx.tenantId);
  const o = db("owner");
  // Newest version of the code, ahead of any global pack another test imported.
  await o.framework.update({ where: { id: fixture.frameworkId }, data: { version: "99.0" } });
  await o.maturityCriterion.update({
    where: { id: fixture.criteria["L3-FORMAL-CONTROLS"]! },
    data: { evidenceTypes: ["policy", "procedure", "approval-record"] },
  });
  await o.maturityCriterion.update({ where: { id: fixture.criteria["L3-KPIS"]! }, data: { evidenceTypes: ["kpi-report"] } });
});

afterAll(() => disconnectAll());

describe("setup wizard", () => {
  it("is for the Tenant Admin of a tenant that is not set up", async () => {
    expect(needsSetup(admin.ctx)).toBe(true);
    expect(needsSetup(outsider.ctx)).toBe(false);
    await expect(setupState(outsider.ctx)).rejects.toBeInstanceOf(ForbiddenError);
    expect((await setupState(admin.ctx)).status).toBe("pending");
  });

  it("chooses frameworks that exist", async () => {
    const choices = await frameworkChoices(admin.ctx);
    const itgf = choices.find((c) => c.code === "SAMA-ITGF")!;
    expect(itgf).toMatchObject({ version: "99.0", isStub: false, controlCount: 4, selected: false });
    await expect(chooseFrameworks(admin.ctx, { codes: ["NOT-A-PACK"] })).rejects.toThrow("Unknown framework");
    await expect(chooseFrameworks(admin.ctx, { codes: [] })).rejects.toThrow();
    await chooseFrameworks(admin.ctx, { codes: ["SAMA-ITGF"] });
    expect(await setupState(admin.ctx)).toMatchObject({ status: "in_progress", frameworks: ["SAMA-ITGF"], reached: "teams" });
  });

  it("works to the version the admin picks, else the newest", async () => {
    const o = db("owner");
    const version = (v: string, status: "published" | "retired") => ({
      id: crypto.randomUUID(),
      tenantId: admin.ctx.tenantId,
      code: "SAMA-ITGF",
      version: v,
      name: { ar: "إصدار سابق للاختبار", en: "Earlier test version" },
      issuer: { ar: "اختبار", en: "Test" },
      status,
      isStub: true,
      packHash: `test-${v}`,
    });
    await o.framework.createMany({ data: [version("98.0", "published"), version("97.0", "retired")] });

    const before = (await frameworkChoices(admin.ctx)).find((c) => c.code === "SAMA-ITGF")!;
    expect(before.versions[0]).toMatchObject({ version: "99.0", isStub: false, controlCount: 4 });
    expect(before.versions.map((v) => v.version)).toContain("98.0");
    expect(before.versions.map((v) => v.version)).not.toContain("97.0");

    await expect(chooseFrameworks(admin.ctx, { codes: ["SAMA-ITGF"], versions: { "SAMA-ITGF": "97.0" } })).rejects.toThrow(
      "Unknown framework version",
    );
    await chooseFrameworks(admin.ctx, { codes: ["SAMA-ITGF"], versions: { "SAMA-ITGF": "98.0" } });
    const pinned = (await frameworkChoices(admin.ctx)).find((c) => c.code === "SAMA-ITGF")!;
    expect(pinned).toMatchObject({ version: "98.0", versionChosen: true, isStub: true, selected: true });
    expect(await domainResponsibilities(admin.ctx)).toEqual([]);

    // Without a version the newest is followed again.
    await chooseFrameworks(admin.ctx, { codes: ["SAMA-ITGF"] });
    expect((await frameworkChoices(admin.ctx)).find((c) => c.code === "SAMA-ITGF")).toMatchObject({ version: "99.0", versionChosen: false });
  });

  it("names a team and an owner for each domain", async () => {
    const domains = await domainResponsibilities(admin.ctx);
    expect(domains.map((d) => d.domainCode)).toEqual(["3.3", "3.4"]);
    const teamId = await createTeam(admin.ctx, { name: { ar: "فريق العمليات", en: "Operations team" }, memberIds: [owner.membershipId], leadId: owner.membershipId });
    await saveResponsibilities(admin.ctx, {
      rows: [
        { frameworkCode: "SAMA-ITGF", domainCode: "3.3", groupId: teamId, ownerId: owner.membershipId },
        { frameworkCode: "SAMA-ITGF", domainCode: "3.4", groupId: null, ownerId: null },
      ],
    });
    const saved = await domainResponsibilities(admin.ctx);
    expect(saved[0]).toMatchObject({ groupId: teamId, ownerId: owner.membershipId });
    expect(saved[1]).toMatchObject({ groupId: null, ownerId: null });
    expect((await setupState(admin.ctx)).reached).toBe("documents");
  });

  it("works out the documents each control needs from its criteria", async () => {
    const list = await documentChecklist(admin.ctx);
    expect(list.targetLevel).toBe(3);
    expect(list.documentTypes).toEqual(["policy", "procedure", "approval-record", "kpi-report"]);
    expect(list.summary).toMatchObject({ required: 16, missing: 16, percent: 0 });
    expect(list.domains[0]!.controls.map((c) => c.code)).toEqual(["3.3.8", "3.3.9"]);
    // Each document carries the criteria that ask for it, for the step's guidance.
    const policy = list.domains[0]!.controls[0]!.items.find((i) => i.documentType === "policy")!;
    expect(policy.criteria.map((c) => [c.code, c.level])).toEqual([["L3-FORMAL-CONTROLS", 3]]);
    expect(list.domains[0]!.controls[0]!.parent).toBeNull();
  });

  it("suggests the control and type of an uploaded file, and stores it under review", async () => {
    const policy = file("Incident policy. Approved by the IT committee, version 2, 2026.", "ITGF 3.3.8 Incident Policy.md");
    const suggestion = await classifyUpload(admin.ctx, policy);
    expect(suggestion).toMatchObject({ controlId: fixture.controls["3.3.8"], documentType: "policy", confidence: "high" });

    const id = await uploadDocument(admin.ctx, { controlId: fixture.controls["3.3.8"]!, documentType: "policy" }, policy);
    const evidence = await getEvidence(admin.ctx, id);
    expect(evidence.status).toBe("submitted");
    const row = await db("owner").evidence.findUniqueOrThrow({ where: { id } });
    expect(row.documentType).toBe("policy");
    const links = await db("owner").evidenceControl.findMany({ where: { evidenceId: id } });
    expect(links.map((l) => l.criterionId)).toEqual([fixture.criteria["L3-FORMAL-CONTROLS"]]);

    const list = await documentChecklist(admin.ctx);
    const item = list.domains[0]!.controls[0]!.items.find((i) => i.documentType === "policy")!;
    expect(item).toMatchObject({ state: "submitted", evidence: { id, status: "submitted" } });
  });

  it("refuses a type the control doesn't ask for, and anyone without setup:run", async () => {
    const f = file("text", "x.md");
    await expect(uploadDocument(admin.ctx, { controlId: fixture.controls["3.3.8"]!, documentType: "audit-report" }, f)).rejects.toThrow(
      "This control does not ask for that document type",
    );
    await expect(uploadDocument(outsider.ctx, { controlId: fixture.controls["3.3.8"]!, documentType: "policy" }, f)).rejects.toBeInstanceOf(
      ForbiddenError,
    );
  });

  it("records links, records in other systems and documents that do not apply", async () => {
    const c = fixture.controls["3.3.9"]!;
    await recordManualEntry(admin.ctx, { mode: "link", controlId: c, documentType: "policy", url: "https://intranet.example/policies/problem" });
    await recordManualEntry(admin.ctx, { mode: "record", controlId: c, documentType: "procedure", reference: "GRC-PRC-0042" });
    await expect(recordManualEntry(admin.ctx, { mode: "exempt", controlId: c, documentType: "kpi-report", reason: "short" })).rejects.toThrow();
    await recordManualEntry(admin.ctx, {
      mode: "exempt",
      controlId: c,
      documentType: "kpi-report",
      reason: "Problem KPIs are reported in the incident pack",
    });
    let items = (await documentChecklist(admin.ctx)).domains[0]!.controls[1]!.items;
    expect(Object.fromEntries(items.map((i) => [i.documentType, i.state]))).toEqual({
      policy: "submitted",
      procedure: "submitted",
      "approval-record": "missing",
      "kpi-report": "exempt",
    });
    await removeExemption(admin.ctx, { controlId: c, documentType: "kpi-report" });
    items = (await documentChecklist(admin.ctx)).domains[0]!.controls[1]!.items;
    expect(items.find((i) => i.documentType === "kpi-report")!.state).toBe("missing");
  });

  it("turns what is still missing into tasks for the chosen team and person", async () => {
    const proposals = proposeTasks(await documentChecklist(admin.ctx));
    expect(proposals.map((p) => p.controlCode)).toEqual(["3.3.8", "3.3.9", "3.4.1", "3.4.9"]);
    const first = proposals[0]!;
    expect(first).toMatchObject({ documentTypes: ["procedure", "approval-record", "kpi-report"], ownerId: owner.membershipId });

    const ids = await assignGaps(admin.ctx, {
      tasks: [{ controlId: first.controlId, documentTypes: first.documentTypes, groupId: first.groupId, ownerId: first.ownerId, dueDate: "2027-03-31" }],
    });
    expect(ids).toHaveLength(1);
    const task = await getTask(owner.ctx, ids[0]!);
    expect(task).toMatchObject({ owner: { id: owner.membershipId }, group: { id: first.groupId }, control: { id: first.controlId }, status: "todo" });
    expect(task.requiredEvidence.map((r) => r.documentType)).toEqual(["procedure", "approval-record", "kpi-report"]);
    expect(task.requiredEvidence[0]!.criterionIds).toEqual([fixture.criteria["L3-FORMAL-CONTROLS"]]);

    const list = await documentChecklist(admin.ctx);
    expect(list.domains[0]!.controls[0]!.items.filter((i) => i.state === "assigned")).toHaveLength(3);
    await expect(
      assignGaps(admin.ctx, { tasks: [{ controlId: first.controlId, documentTypes: first.documentTypes, groupId: null, ownerId: null, dueDate: null }] }),
    ).rejects.toThrow("Every chosen document already has a task");

    // The owner's evidence for a required item takes its document type, so the checklist sees it.
    await createEvidence(owner.ctx, { taskId: ids[0]!, requiredKey: "d1", title: "Incident procedure", kind: "link", externalUrl: "https://intranet.example/prc" });
    const after = (await documentChecklist(admin.ctx)).domains[0]!.controls[0]!.items.find((i) => i.documentType === "procedure")!;
    expect(after.state).toBe("draft");
  });

  it("finishes, and can be opened again", async () => {
    await completeSetup(admin.ctx);
    expect(needsSetup(await refreshContext(admin))).toBe(false);
    await reopenSetup(admin.ctx);
    expect(needsSetup(await refreshContext(admin))).toBe(true);
    expect((await setupState(admin.ctx)).frameworks).toEqual(["SAMA-ITGF"]);
  });
});
