import { withTenant, type Prisma, type Tx } from "@murshid/db";
import { templateTailoring } from "@murshid/ai/prompts";
import { lt, newId, pickText, type LocalizedText } from "@murshid/shared";
import { z } from "zod";
import { runStructured } from "../ai";
import {
  createApprovalRequest,
  latestRequestFor,
  recordDecision,
  type ApprovalRequestView,
  type DecisionInput,
  type DecisionOutcome,
} from "../approvals";
import { config } from "../config";
import { audit, membershipNames, requirePermission, withContext, type RequestContext } from "../context";
import { ConflictError, NotFoundError, ValidationError } from "../errors";
import { retrieve, toSourceDocuments } from "../knowledge";
import { nextNumbers } from "../tasks";
import { PLACEHOLDER_LABELS, TEMPLATE_LIBRARY, TEMPLATE_NOTE } from "./library";
import {
  applySectionNotes,
  cleanValues,
  diffSections,
  extractPlaceholders,
  resolveBody,
  TemplateBodySchema,
  type PlaceholderValues,
  type SectionChange,
  type TemplateBody,
} from "./placeholders";
import { renderDocument, type DocLang } from "./render";

/**
 * Template studio (PLAN 5.4). Library templates are global, versioned content. A tenant makes a
 * document from a template, fills its placeholders (by hand or with AI tailoring), and sends it
 * for approval. Every change is a new, append-only document version; approval freezes the
 * approved version, and a later revision is a new draft that leaves the approved text in force
 * until its own approval.
 */

export const TEMPLATE_KINDS = ["policy", "procedure", "raci", "committee_charter", "kpi_sheet"] as const;
export type TemplateKind = (typeof TEMPLATE_KINDS)[number];

export const KIND_LABELS: Record<TemplateKind, LocalizedText> = {
  policy: lt("سياسة", "Policy"),
  procedure: lt("إجراء", "Procedure"),
  raci: lt("مصفوفة مسؤوليات", "RACI matrix"),
  committee_charter: lt("ميثاق لجنة", "Committee charter"),
  kpi_sheet: lt("بطاقة مؤشرات أداء", "KPI sheet"),
};

export const DOCUMENT_STATUS_LABELS: Record<string, LocalizedText> = {
  draft: lt("مسودة", "Draft"),
  in_review: lt("قيد الاعتماد", "In review"),
  approved: lt("معتمدة", "Approved"),
  published: lt("منشورة", "Published"),
  retired: lt("ملغاة", "Retired"),
};

export function documentRef(number: number): string {
  return `DOC-${String(number).padStart(4, "0")}`;
}

// ---------------------------------------------------------------------------------------------
// Library sync (platform role)

/**
 * Loads the code library into the global template tables. A template whose code version is newer
 * than the stored one gets a new TemplateVersion; older versions stay, so documents made from
 * them keep their history. Idempotent.
 */
export async function syncTemplateLibrary(): Promise<{ created: number; updated: number }> {
  let created = 0;
  let updated = 0;
  await withTenant(
    { tenantId: null, actorType: "system" },
    async (tx) => {
      for (const lib of TEMPLATE_LIBRARY) {
        const body = TemplateBodySchema.parse(lib.body);
        const placeholders = extractPlaceholders(body);
        const unknown = placeholders.filter((p) => !PLACEHOLDER_LABELS[p]);
        if (unknown.length) throw new Error(`Template ${lib.key} uses unlabelled placeholders: ${unknown.join(", ")}`);
        const existing = await tx.template.findFirst({ where: { tenantId: null, key: lib.key } });
        if (!existing) {
          const id = newId();
          await tx.template.create({
            data: {
              id,
              tenantId: null,
              key: lib.key,
              kind: lib.kind,
              title: lib.title,
              description: lib.description,
              controlRefs: lib.controlRefs,
              currentVersion: lib.version,
            },
          });
          await tx.templateVersion.create({
            data: { id: newId(), tenantId: null, templateId: id, version: lib.version, body, placeholders, changeNote: lib.changeNote },
          });
          created++;
        } else if (existing.currentVersion < lib.version) {
          await tx.templateVersion.create({
            data: { id: newId(), tenantId: null, templateId: existing.id, version: lib.version, body, placeholders, changeNote: lib.changeNote },
          });
          await tx.template.update({
            where: { id: existing.id },
            data: { currentVersion: lib.version, title: lib.title, description: lib.description, controlRefs: lib.controlRefs, kind: lib.kind },
          });
          updated++;
        }
      }
    },
    { role: "platform", reason: "Template library sync" },
  );
  return { created, updated };
}

// ---------------------------------------------------------------------------------------------
// Reading templates

export interface TemplateSummary {
  id: string;
  key: string;
  kind: TemplateKind;
  title: LocalizedText;
  description: LocalizedText;
  controlRefs: string[];
  currentVersion: number;
  placeholderCount: number;
  documentCount: number;
  global: boolean;
}

export async function listTemplates(ctx: RequestContext): Promise<TemplateSummary[]> {
  requirePermission(ctx, "template:read");
  return withContext(ctx, async (tx) => {
    const rows = await tx.template.findMany({
      orderBy: [{ kind: "asc" }, { key: "asc" }],
      include: { versions: { select: { version: true, placeholders: true } }, _count: { select: { documents: true } } },
    });
    return rows.map((r) => ({
      id: r.id,
      key: r.key,
      kind: r.kind,
      title: r.title as LocalizedText,
      description: r.description as LocalizedText,
      controlRefs: r.controlRefs,
      currentVersion: r.currentVersion,
      placeholderCount: r.versions.find((v) => v.version === r.currentVersion)?.placeholders.length ?? 0,
      documentCount: r._count.documents,
      global: r.tenantId === null,
    }));
  });
}

export interface TemplateVersionView {
  version: number;
  changeNote: string | null;
  createdAt: Date;
  placeholders: string[];
  changes: SectionChange[];
}

export interface TemplateDetail extends TemplateSummary {
  body: TemplateBody;
  placeholders: Array<{ name: string; label: LocalizedText }>;
  versions: TemplateVersionView[];
}

export async function getTemplate(ctx: RequestContext, id: string): Promise<TemplateDetail> {
  requirePermission(ctx, "template:read");
  return withContext(ctx, async (tx) => {
    const r = await tx.template.findUnique({
      where: { id },
      include: { versions: { orderBy: { version: "asc" } }, _count: { select: { documents: true } } },
    });
    if (!r) throw new NotFoundError("Template");
    const current = r.versions.find((v) => v.version === r.currentVersion) ?? r.versions[r.versions.length - 1];
    if (!current) throw new NotFoundError("Template version");
    const body = TemplateBodySchema.parse(current.body);
    const versions = r.versions.map((v, i) => ({
      version: v.version,
      changeNote: v.changeNote,
      createdAt: v.createdAt,
      placeholders: v.placeholders,
      changes: i === 0 ? [] : diffSections(TemplateBodySchema.parse(r.versions[i - 1]!.body), TemplateBodySchema.parse(v.body)),
    }));
    return {
      id: r.id,
      key: r.key,
      kind: r.kind,
      title: r.title as LocalizedText,
      description: r.description as LocalizedText,
      controlRefs: r.controlRefs,
      currentVersion: r.currentVersion,
      placeholderCount: current.placeholders.length,
      documentCount: r._count.documents,
      global: r.tenantId === null,
      body,
      placeholders: current.placeholders.map((name) => ({ name, label: PLACEHOLDER_LABELS[name] ?? lt(name, name) })),
      versions: versions.reverse(),
    };
  });
}

// ---------------------------------------------------------------------------------------------
// Documents

/** Stored in DocumentVersion.values: the placeholder values and any tailoring paragraphs. */
export const VersionInputsSchema = z.object({
  placeholders: z.record(z.string(), z.object({ ar: z.string().max(2000), en: z.string().max(2000) })).default({}),
  notes: z
    .array(z.object({ sectionKey: z.string().max(60), text: z.object({ ar: z.string().max(4000), en: z.string().max(4000) }) }))
    .max(40)
    .default([]),
});
export type VersionInputs = z.infer<typeof VersionInputsSchema>;

async function templateBodyAt(tx: Tx, templateId: string, version: number): Promise<TemplateBody> {
  const v = await tx.templateVersion.findUnique({ where: { templateId_version: { templateId, version } } });
  if (!v) throw new NotFoundError("Template version");
  return TemplateBodySchema.parse(v.body);
}

/** The text of a version: the template body with tailoring paragraphs added, then resolved. */
export function composeContent(body: TemplateBody, inputs: VersionInputs): { content: TemplateBody; missing: string[] } {
  const notes = inputs.notes.filter((n) => n.text.ar.trim() || n.text.en.trim());
  return resolveBody(applySectionNotes(body, notes), cleanValues(body, inputs.placeholders));
}

async function addVersion(
  tx: Tx,
  ctx: RequestContext,
  doc: { id: string; templateId: string; templateVersion: number; currentVersion: number },
  inputs: VersionInputs,
  meta: { changeNote: string; aiInteractionId?: string | null; first?: boolean },
): Promise<number> {
  const body = await templateBodyAt(tx, doc.templateId, doc.templateVersion);
  const { content } = composeContent(body, inputs);
  const version = meta.first ? 1 : doc.currentVersion + 1;
  await tx.documentVersion.create({
    data: {
      id: newId(),
      tenantId: ctx.tenantId,
      documentId: doc.id,
      version,
      values: inputs as unknown as Prisma.InputJsonValue,
      content: content as unknown as Prisma.InputJsonValue,
      aiInteractionId: meta.aiInteractionId ?? null,
      changeNote: meta.changeNote,
      createdById: ctx.membershipId,
    },
  });
  if (!meta.first) await tx.generatedDocument.update({ where: { id: doc.id }, data: { currentVersion: version } });
  return version;
}

export const CreateDocumentSchema = z.object({
  templateId: z.uuid(),
  title: z.object({ ar: z.string().trim().max(300), en: z.string().trim().max(300) }).optional(),
});

export async function createDocument(ctx: RequestContext, raw: z.input<typeof CreateDocumentSchema>): Promise<string> {
  requirePermission(ctx, "template:manage");
  const input = CreateDocumentSchema.parse(raw);
  return withContext(ctx, async (tx) => {
    const template = await tx.template.findUnique({ where: { id: input.templateId } });
    if (!template) throw new NotFoundError("Template");
    const number = await nextNumbers(tx, ctx.tenantId, "document");
    const id = newId();
    const title = input.title?.ar || input.title?.en ? { ar: input.title.ar || input.title.en, en: input.title.en || input.title.ar } : (template.title as LocalizedText);
    await tx.generatedDocument.create({
      data: {
        id,
        tenantId: ctx.tenantId,
        number,
        templateId: template.id,
        templateVersion: template.currentVersion,
        title,
        ownerId: ctx.membershipId,
        createdById: ctx.membershipId,
      },
    });
    await addVersion(
      tx,
      ctx,
      { id, templateId: template.id, templateVersion: template.currentVersion, currentVersion: 0 },
      { placeholders: {}, notes: [] },
      { changeNote: "Created from the template", first: true },
    );
    return id;
  });
}

async function loadDraft(tx: Tx, id: string) {
  const doc = await tx.generatedDocument.findUnique({ where: { id } });
  if (!doc) throw new NotFoundError("Document");
  if (doc.status !== "draft") throw new ConflictError("Only a draft document can be edited");
  return doc;
}

async function currentInputs(tx: Tx, documentId: string, version: number): Promise<VersionInputs> {
  const v = await tx.documentVersion.findUnique({ where: { documentId_version: { documentId, version } } });
  if (!v) throw new NotFoundError("Document version");
  return VersionInputsSchema.parse(v.values);
}

export const SaveDocumentSchema = VersionInputsSchema.extend({
  changeNote: z.string().trim().max(500).default(""),
});

/** Saves the placeholder values and tailoring paragraphs as a new version of a draft. */
export async function saveDocumentVersion(ctx: RequestContext, id: string, raw: z.input<typeof SaveDocumentSchema>): Promise<number> {
  requirePermission(ctx, "template:manage");
  const input = SaveDocumentSchema.parse(raw);
  return withContext(ctx, async (tx) => {
    const doc = await loadDraft(tx, id);
    const body = await templateBodyAt(tx, doc.templateId, doc.templateVersion);
    const keys = new Set(body.sections.map((s) => s.key));
    const inputs: VersionInputs = {
      placeholders: cleanValues(body, input.placeholders),
      notes: input.notes.filter((n) => keys.has(n.sectionKey) && (n.text.ar.trim() || n.text.en.trim())),
    };
    const previous = await currentInputs(tx, id, doc.currentVersion);
    if (JSON.stringify(previous) === JSON.stringify(inputs)) throw new ConflictError("Nothing has changed since the last version");
    return addVersion(tx, ctx, doc, inputs, { changeNote: input.changeNote || "Edited" });
  });
}

function formatDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function minutesText(minutes: number): LocalizedText {
  if (minutes % 60 === 0) {
    const h = minutes / 60;
    return lt(h === 1 ? "ساعة واحدة" : h === 2 ? "ساعتين" : `${h} ساعات`, `${h} hour${h === 1 ? "" : "s"}`);
  }
  return lt(`${minutes} دقيقة`, `${minutes} minutes`);
}

/**
 * Asks the AI to fill the draft's placeholders from the tenant's context (name, departments,
 * support groups, size, SLA targets). Values the author already entered are kept; the AI only
 * fills what is empty and may add tailoring paragraphs. The result is a new version for a human
 * to review: nothing is approved by tailoring.
 */
export async function tailorDocument(ctx: RequestContext, id: string, now: Date = new Date()): Promise<number> {
  requirePermission(ctx, "template:manage");
  const prep = await withContext(ctx, async (tx) => {
    const doc = await loadDraft(tx, id);
    const template = await tx.template.findUniqueOrThrow({ where: { id: doc.templateId } });
    const body = await templateBodyAt(tx, doc.templateId, doc.templateVersion);
    const [departments, groups, members, p1, chunks] = await Promise.all([
      tx.department.findMany({ select: { name: true }, orderBy: { name: "asc" } }),
      tx.group.findMany({ where: { kind: { in: ["assignment_group", "team"] } }, select: { code: true, name: true }, orderBy: { code: "asc" } }),
      tx.tenantMembership.count({ where: { status: "active" } }),
      tx.slaPolicy.findFirst({
        where: { recordType: "incident", isActive: true, priorities: { has: 1 } },
        orderBy: { position: "asc" },
      }),
      retrieve(tx, { text: `${pickText(template.title as LocalizedText, "en")} procedure policy roles`, limit: 4 }),
    ]);
    const inputs = await currentInputs(tx, id, doc.currentVersion);
    return { doc, template, body, departments, groups, members, p1, chunks, inputs };
  });
  const names = extractPlaceholders(prep.body);
  const run = await runStructured(
    ctx,
    templateTailoring,
    {
      template: {
        title: pickText(prep.template.title as LocalizedText, "en"),
        kind: prep.template.kind,
        sections: prep.body.sections.map((s) => ({ key: s.key, heading: s.heading.en })),
      },
      placeholders: names.map((n) => ({ name: n, label: PLACEHOLDER_LABELS[n]?.en ?? n })),
      organisation: {
        name: ctx.tenant.name,
        members: prep.members,
        departments: prep.departments.map((d) => pickText(d.name as LocalizedText, "ar")),
        groups: prep.groups.map((g) => ({ code: g.code, name: g.name as LocalizedText })),
        p1Targets: prep.p1
          ? {
              response: prep.p1.responseMinutes ? minutesText(prep.p1.responseMinutes).en : minutesText(prep.p1.resolutionMinutes).en,
              resolution: minutesText(prep.p1.resolutionMinutes).en,
            }
          : null,
      },
      effectiveDate: formatDate(new Date(now.getTime() + 14 * 86_400_000)),
      documents: toSourceDocuments(prep.chunks),
    },
    (out) => {
      const keys = new Set(prep.body.sections.map((s) => s.key));
      return [
        ...out.values.filter((v) => !names.includes(v.name)).map((v) => `Unknown placeholder ${v.name}`),
        ...out.sectionNotes.filter((n) => !keys.has(n.sectionKey)).map((n) => `Unknown section ${n.sectionKey}`),
      ];
    },
  );
  // The mock writes English durations; give Arabic ones for the SLA values it took from policy.
  const arabicDurations: Record<string, LocalizedText> = {};
  if (prep.p1) {
    arabicDurations.p1_resolution = minutesText(prep.p1.resolutionMinutes);
    if (prep.p1.responseMinutes) arabicDurations.p1_response = minutesText(prep.p1.responseMinutes);
  }
  const proposed: PlaceholderValues = {};
  for (const v of run.data.values) {
    const fix = arabicDurations[v.name];
    proposed[v.name] = fix && v.value.en === fix.en ? fix : v.value;
  }
  const merged: PlaceholderValues = { ...proposed };
  for (const [k, v] of Object.entries(prep.inputs.placeholders)) if (v.ar.trim() || v.en.trim()) merged[k] = v;
  const inputs: VersionInputs = {
    placeholders: cleanValues(prep.body, merged),
    notes: [...prep.inputs.notes, ...run.data.sectionNotes.filter((n) => !prep.inputs.notes.some((o) => o.sectionKey === n.sectionKey && o.text.en === n.text.en))],
  };
  return withContext(ctx, async (tx) => {
    const doc = await loadDraft(tx, id);
    const version = await addVersion(tx, ctx, doc, inputs, { changeNote: "AI tailoring", aiInteractionId: run.interactionId });
    return version;
  });
}

/** Sends a draft for approval. Every placeholder must have a value in both languages. */
export async function submitDocument(ctx: RequestContext, id: string): Promise<string> {
  requirePermission(ctx, "template:manage");
  return withContext(ctx, async (tx) => {
    const doc = await loadDraft(tx, id);
    const body = await templateBodyAt(tx, doc.templateId, doc.templateVersion);
    const inputs = await currentInputs(tx, id, doc.currentVersion);
    const { missing } = composeContent(body, inputs);
    if (missing.length) throw new ValidationError(`Fill in every placeholder before sending for approval: ${missing.join(", ")}`);
    const request = await createApprovalRequest(tx, ctx, {
      subjectType: "document",
      subjectId: doc.id,
      title: lt(
        `اعتماد ${documentRef(doc.number)}: ${(doc.title as LocalizedText).ar} (الإصدار ${doc.currentVersion})`,
        `Approve ${documentRef(doc.number)}: ${(doc.title as LocalizedText).en} (version ${doc.currentVersion})`,
      ),
    });
    await tx.generatedDocument.update({ where: { id }, data: { status: "in_review", approvalRequestId: request.id } });
    return request.id;
  });
}

/** Records an approval decision on a document; approval freezes the version that was reviewed. */
export async function decideDocument(ctx: RequestContext, requestId: string, input: DecisionInput): Promise<DecisionOutcome> {
  return withContext(ctx, async (tx) => {
    const approval = await tx.approvalRequest.findUnique({ where: { id: requestId } });
    if (!approval || approval.subjectType !== "document") throw new NotFoundError("Approval request");
    const outcome = await recordDecision(tx, ctx, requestId, input);
    if (outcome.final) {
      const doc = await tx.generatedDocument.findUniqueOrThrow({ where: { id: outcome.subjectId } });
      if (outcome.status === "approved") {
        await tx.generatedDocument.update({
          where: { id: doc.id },
          data: { status: "approved", approvedVersion: doc.currentVersion, approvedAt: new Date() },
        });
      } else {
        await tx.generatedDocument.update({ where: { id: doc.id }, data: { status: "draft" } });
      }
    }
    return outcome;
  });
}

/** Publishes an approved document (the approved version becomes the one in force). */
export async function publishDocument(ctx: RequestContext, id: string): Promise<void> {
  requirePermission(ctx, "template:manage");
  await withContext(ctx, async (tx) => {
    const doc = await tx.generatedDocument.findUnique({ where: { id } });
    if (!doc) throw new NotFoundError("Document");
    if (doc.status !== "approved") throw new ConflictError("Only an approved document can be published");
    await tx.generatedDocument.update({ where: { id }, data: { status: "published", publishedAt: new Date() } });
  });
}

/**
 * Starts a revision of an approved or published document: a new draft version copied from the
 * current one. The approved version stays in force (and downloadable) until the revision is
 * approved.
 */
export async function reviseDocument(ctx: RequestContext, id: string): Promise<number> {
  requirePermission(ctx, "template:manage");
  return withContext(ctx, async (tx) => {
    const doc = await tx.generatedDocument.findUnique({ where: { id } });
    if (!doc) throw new NotFoundError("Document");
    if (doc.status !== "approved" && doc.status !== "published") throw new ConflictError("Only an approved or published document can be revised");
    const inputs = await currentInputs(tx, id, doc.currentVersion);
    await tx.generatedDocument.update({ where: { id }, data: { status: "draft" } });
    return addVersion(tx, ctx, doc, inputs, { changeNote: "Revision started" });
  });
}

// ---------------------------------------------------------------------------------------------
// Reading documents

export interface DocumentSummary {
  id: string;
  ref: string;
  title: LocalizedText;
  kind: TemplateKind;
  templateTitle: LocalizedText;
  status: string;
  currentVersion: number;
  approvedVersion: number | null;
  ownerName: string | null;
  updatedAt: Date;
}

export async function listDocuments(ctx: RequestContext): Promise<DocumentSummary[]> {
  requirePermission(ctx, "template:read");
  return withContext(ctx, async (tx) => {
    const rows = await tx.generatedDocument.findMany({
      orderBy: { number: "desc" },
      include: { template: { select: { kind: true, title: true } } },
    });
    const names = await membershipNames(tx, rows.map((r) => r.ownerId));
    return rows.map((r) => ({
      id: r.id,
      ref: documentRef(r.number),
      title: r.title as LocalizedText,
      kind: r.template.kind,
      templateTitle: r.template.title as LocalizedText,
      status: r.status,
      currentVersion: r.currentVersion,
      approvedVersion: r.approvedVersion,
      ownerName: r.ownerId ? (names.get(r.ownerId) ?? null) : null,
      updatedAt: r.updatedAt,
    }));
  });
}

export interface DocumentVersionView {
  version: number;
  changeNote: string | null;
  createdAt: Date;
  createdByName: string | null;
  ai: boolean;
  changes: SectionChange[];
}

export interface DocumentDetail extends DocumentSummary {
  templateId: string;
  templateVersion: number;
  controlRefs: string[];
  content: TemplateBody;
  inputs: VersionInputs;
  /** The template body (unresolved), for the editor. */
  body: TemplateBody;
  placeholders: Array<{ name: string; label: LocalizedText }>;
  missing: string[];
  versions: DocumentVersionView[];
  approval: ApprovalRequestView | null;
  approvedAt: Date | null;
  publishedAt: Date | null;
}

export async function getDocument(ctx: RequestContext, id: string, version?: number): Promise<DocumentDetail> {
  requirePermission(ctx, "template:read");
  return withContext(ctx, async (tx) => {
    const doc = await tx.generatedDocument.findUnique({
      where: { id },
      include: { template: true, versions: { orderBy: { version: "asc" } } },
    });
    if (!doc) throw new NotFoundError("Document");
    const shown = doc.versions.find((v) => v.version === (version ?? doc.currentVersion));
    if (!shown) throw new NotFoundError("Document version");
    const body = await templateBodyAt(tx, doc.templateId, doc.templateVersion);
    const inputs = VersionInputsSchema.parse(shown.values);
    const { missing } = composeContent(body, inputs);
    const names = await membershipNames(tx, [doc.ownerId, ...doc.versions.map((v) => v.createdById)]);
    const contents = doc.versions.map((v) => TemplateBodySchema.parse(v.content));
    const approval = await latestRequestFor(tx, ctx, "document", doc.id);
    return {
      id: doc.id,
      ref: documentRef(doc.number),
      title: doc.title as LocalizedText,
      kind: doc.template.kind,
      templateTitle: doc.template.title as LocalizedText,
      templateId: doc.templateId,
      templateVersion: doc.templateVersion,
      controlRefs: doc.template.controlRefs,
      status: doc.status,
      currentVersion: doc.currentVersion,
      approvedVersion: doc.approvedVersion,
      ownerName: doc.ownerId ? (names.get(doc.ownerId) ?? null) : null,
      updatedAt: doc.updatedAt,
      content: TemplateBodySchema.parse(shown.content),
      inputs,
      body,
      placeholders: extractPlaceholders(body).map((name) => ({ name, label: PLACEHOLDER_LABELS[name] ?? lt(name, name) })),
      missing,
      versions: doc.versions
        .map((v, i) => ({
          version: v.version,
          changeNote: v.changeNote,
          createdAt: v.createdAt,
          createdByName: v.createdById ? (names.get(v.createdById) ?? null) : null,
          ai: !!v.aiInteractionId,
          changes: i === 0 ? [] : diffSections(contents[i - 1]!, contents[i]!),
        }))
        .reverse(),
      approval,
      approvedAt: doc.approvedAt,
      publishedAt: doc.publishedAt,
    };
  });
}

export interface DocumentFile {
  bytes: Uint8Array;
  fileName: string;
  mimeType: string;
}

const DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

/**
 * Renders a version as DOCX or PDF in one language. By default the approved version when there
 * is one (the text in force), otherwise the current draft. Every download is audited.
 */
export async function documentFile(
  ctx: RequestContext,
  id: string,
  opts: { format: "docx" | "pdf"; lang: DocLang; version?: number },
): Promise<DocumentFile> {
  requirePermission(ctx, "template:read");
  const chromium = config().PDF_CHROMIUM_PATH;
  if (opts.format === "pdf" && !chromium) throw new ConflictError("PDF rendering is not available on this server");
  const data = await withContext(ctx, async (tx) => {
    const doc = await tx.generatedDocument.findUnique({ where: { id }, include: { template: true } });
    if (!doc) throw new NotFoundError("Document");
    const versionNo = opts.version ?? doc.approvedVersion ?? doc.currentVersion;
    const v = await tx.documentVersion.findUnique({ where: { documentId_version: { documentId: id, version: versionNo } } });
    if (!v) throw new NotFoundError("Document version");
    const approval = doc.approvalRequestId ? await tx.approvalDecision.findFirst({ where: { requestId: doc.approvalRequestId, verdict: "approve" }, orderBy: { createdAt: "desc" } }) : null;
    const names = await membershipNames(tx, [doc.ownerId, approval?.approverId]);
    const isApproved = doc.approvedVersion === versionNo;
    await audit(tx, ctx, {
      action: "document.exported",
      entityType: "generated_document",
      entityId: id,
      metadata: { format: opts.format, lang: opts.lang, version: versionNo },
    });
    return { doc, v, names, approval, isApproved, versionNo };
  });
  const { doc, v, names, approval, isApproved, versionNo } = data;
  const status = isApproved ? DOCUMENT_STATUS_LABELS[doc.status === "published" ? "published" : "approved"]! : DOCUMENT_STATUS_LABELS.draft!;
  const ref = documentRef(doc.number);
  const bytes = await renderDocument(
    {
      lang: opts.lang,
      organisation: ctx.tenant.name,
      ref,
      title: doc.title as LocalizedText,
      kind: KIND_LABELS[doc.template.kind],
      version: versionNo,
      status,
      owner: doc.ownerId ? (names.get(doc.ownerId) ?? null) : null,
      approvedBy: isApproved && approval ? (names.get(approval.approverId) ?? null) : null,
      approvedAt: isApproved && doc.approvedAt ? formatDate(doc.approvedAt) : null,
      controlRefs: doc.template.controlRefs,
      content: TemplateBodySchema.parse(v.content),
      note: TEMPLATE_NOTE,
    },
    opts.format,
    chromium,
  );
  if (!bytes) throw new ConflictError("PDF rendering is not available on this server");
  return {
    bytes,
    fileName: `${ref}-v${versionNo}-${opts.lang}.${opts.format}`,
    mimeType: opts.format === "docx" ? DOCX_MIME : "application/pdf",
  };
}
