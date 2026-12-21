import { disconnectAll, withTenant } from "@murshid/db";
import { docxXml } from "@murshid/integrations";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getApprovalRequest } from "../approvals";
import { isConstraintError } from "../tasks";
import { testActor, type TestActor } from "../testing";
import { db } from "@murshid/db";
import {
  createDocument,
  decideDocument,
  documentFile,
  getDocument,
  listDocuments,
  listTemplates,
  publishDocument,
  reviseDocument,
  saveDocumentVersion,
  submitDocument,
  syncTemplateLibrary,
  tailorDocument,
} from "./index";

let pmo: TestActor;
let cio: TestActor;
let executor: TestActor;
let templateId: string;
let docId: string;
let requestId: string;

beforeAll(async () => {
  pmo = await testActor({ roles: ["pmo"], name: "PMO Lead", settings: { ai: { provider: "mock" } } });
  cio = await testActor({ tenantId: pmo.ctx.tenantId, roles: ["cio"], name: "Chief Information Officer" });
  executor = await testActor({ tenantId: pmo.ctx.tenantId, roles: ["task_executor"], name: "Executor" });
});

afterAll(() => disconnectAll());

describe("template library", () => {
  it("syncs the code library once, as global templates", async () => {
    // Another test file (provision) may have synced first: count the result, not this run's work.
    await syncTemplateLibrary();
    const second = await syncTemplateLibrary();
    expect(second).toEqual({ created: 0, updated: 0 });
    const templates = await listTemplates(executor.ctx);
    expect(templates.filter((t) => t.global).length).toBeGreaterThanOrEqual(6);
    const incident = templates.find((t) => t.key === "incident-management-procedure")!;
    expect(incident).toMatchObject({ kind: "procedure", global: true, controlRefs: ["SAMA-ITGF:3.3.8"] });
    expect(incident.placeholderCount).toBeGreaterThan(5);
    templateId = incident.id;
  });

  it("can't be changed by a tenant", async () => {
    const attempt = withTenant({ tenantId: pmo.ctx.tenantId, actorType: "user", userId: pmo.userId }, (tx) =>
      tx.template.update({ where: { id: templateId }, data: { currentVersion: 99 } }),
    );
    await expect(attempt).rejects.toThrow();
  });
});

describe("documents", () => {
  it("creates a draft, tailors it with AI and keeps every version", async () => {
    await expect(createDocument(executor.ctx, { templateId })).rejects.toThrow(/permission/);
    docId = await createDocument(pmo.ctx, { templateId });
    let doc = await getDocument(executor.ctx, docId);
    expect(doc).toMatchObject({ ref: "DOC-0001", status: "draft", currentVersion: 1, approvedVersion: null });
    expect(doc.missing.length).toBe(doc.placeholders.length);
    expect(JSON.stringify(doc.content)).toContain("[[organisation_name]]");

    await expect(submitDocument(pmo.ctx, docId)).rejects.toThrow(/Fill in every placeholder/);

    const v2 = await tailorDocument(pmo.ctx, docId);
    expect(v2).toBe(2);
    doc = await getDocument(executor.ctx, docId);
    expect(doc.missing).toEqual([]);
    expect(doc.versions[0]).toMatchObject({ version: 2, ai: true });
    expect(doc.versions[0]!.changes.length).toBeGreaterThan(0);
    expect(JSON.stringify(doc.content)).not.toContain("[[");

    // A person's edit wins over the AI's suggestion, and an unchanged save is refused.
    const placeholders = { ...doc.inputs.placeholders, p1_response: { ar: "10 دقائق", en: "10 minutes" } };
    expect(await saveDocumentVersion(pmo.ctx, docId, { placeholders, notes: doc.inputs.notes, changeNote: "Tighter P1 response" })).toBe(3);
    await expect(saveDocumentVersion(pmo.ctx, docId, { placeholders, notes: doc.inputs.notes })).rejects.toThrow(/Nothing has changed/);
    const v4 = await tailorDocument(pmo.ctx, docId);
    doc = await getDocument(executor.ctx, docId, v4);
    expect(doc.inputs.placeholders.p1_response).toEqual({ ar: "10 دقائق", en: "10 minutes" });
    expect((await getDocument(executor.ctx, docId, 1)).currentVersion).toBe(v4);
  });

  it("freezes the reviewed version on approval", async () => {
    requestId = await submitDocument(pmo.ctx, docId);
    const inReview = await getDocument(executor.ctx, docId);
    expect(inReview.status).toBe("in_review");
    await expect(saveDocumentVersion(pmo.ctx, docId, { placeholders: {}, notes: [] })).rejects.toThrow(/Only a draft/);

    const request = await getApprovalRequest(cio.ctx, requestId);
    expect(request.subjectType).toBe("document");
    const outcome = await decideDocument(cio.ctx, requestId, { verdict: "approve", reason: "Matches our practice" });
    expect(outcome).toMatchObject({ final: true, status: "approved" });
    const approved = await getDocument(executor.ctx, docId);
    expect(approved).toMatchObject({ status: "approved", approvedVersion: approved.currentVersion });
    expect(approved.approvedAt).not.toBeNull();

    // The database refuses to move the approved version outside a review, or to rewrite a version.
    const tenant = { tenantId: pmo.ctx.tenantId, actorType: "user" as const, userId: pmo.userId };
    const err = await withTenant(tenant, (tx) => tx.generatedDocument.update({ where: { id: docId }, data: { approvedVersion: 1 } })).catch((e: unknown) => e);
    expect(isConstraintError(err, "document_approved_version_immutable")).toBe(true);
    await expect(withTenant(tenant, (tx) => tx.documentVersion.updateMany({ where: { documentId: docId }, data: { changeNote: "rewritten" } }))).rejects.toThrow(/permission denied/);
  });

  it("publishes, revises without losing the version in force, and audits downloads", async () => {
    await publishDocument(pmo.ctx, docId);
    const published = await getDocument(executor.ctx, docId);
    expect(published.status).toBe("published");
    const approvedVersion = published.approvedVersion!;

    const revision = await reviseDocument(pmo.ctx, docId);
    expect(revision).toBe(approvedVersion + 1);
    const draft = await getDocument(executor.ctx, docId);
    expect(draft).toMatchObject({ status: "draft", approvedVersion, currentVersion: revision });

    const file = await documentFile(executor.ctx, docId, { format: "docx", lang: "ar" });
    expect(file.fileName).toMatch(/^DOC-0001-v\d+-ar\.docx$/);
    expect(file.fileName).toContain(`-v${approvedVersion}-`);
    const xml = await docxXml(file.bytes);
    expect(xml).toContain("<w:bidi/>");
    expect(xml).toContain("إجراء إدارة حوادث تقنية المعلومات");

    const log = await db("owner").auditLog.findFirst({ where: { tenantId: pmo.ctx.tenantId, action: "document.exported", entityId: docId } });
    expect(log?.metadata).toMatchObject({ format: "docx", lang: "ar", version: approvedVersion });

    const list = await listDocuments(executor.ctx);
    expect(list.map((d) => d.ref)).toEqual(["DOC-0001"]);
  });

  it("returns a rejected document to draft", async () => {
    const second = await createDocument(pmo.ctx, { templateId, title: { ar: "إجراء تجريبي", en: "Trial procedure" } });
    await tailorDocument(pmo.ctx, second);
    const request = await submitDocument(pmo.ctx, second);
    await decideDocument(cio.ctx, request, { verdict: "reject", reason: "Escalation times are too long" });
    expect(await getDocument(executor.ctx, second)).toMatchObject({ status: "draft", approvedVersion: null, title: { ar: "إجراء تجريبي", en: "Trial procedure" } });
  });
});
