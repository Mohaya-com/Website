"use server";
import { AppError, type RequestContext } from "@murshid/core";
import {
  addPatchTargets,
  addRelationship,
  applyReconciliation,
  assignIncident,
  assignRequest,
  cancelMeeting,
  cancelPatch,
  commentOnChange,
  commentOnIncident,
  commentOnRequest,
  createChange,
  createIncident,
  createPatch,
  createProblem,
  decideChange,
  decidePatchException,
  declareMajorIncident,
  deleteFreezeWindow,
  generatePackages,
  linkIncidentToProblem,
  moveChange,
  moveIncident,
  moveProblem,
  moveRelease,
  moveRequest,
  postMajorUpdate,
  publishKnownError,
  publishMinutes,
  recalculateKpis,
  recordDeployment,
  recordKpiValue,
  removeRelationship,
  reportIncident,
  requestPatchException,
  retagAll,
  reviewChangeSecurity,
  runReconciliation,
  saveArticle,
  saveBridgeRule,
  saveCatalogItem,
  saveChangeReview,
  saveCi,
  saveFreezeWindow,
  savePolicy,
  savePostIncidentReport,
  saveRelease,
  scheduleMeeting,
  setChangeRelease,
  submitRequest,
  updateAgenda,
  updateChange,
  updateIncident,
  updateKnownError,
  updateProblem,
  type ChangeInput,
} from "@murshid/core/itsm";
import type { ItsmRecordType } from "@murshid/shared";
import { revalidatePath } from "next/cache";
import { runAction, uploadedFile, type ActionResult } from "@/lib/action";
import { bool, csv, list, localInstant, num, opt, str, und } from "@/lib/form";

/** Runs an ITSM action and refreshes every ITSM page (they share counts and lists). */
function run<T>(fn: (ctx: RequestContext) => Promise<T>): Promise<ActionResult<T>> {
  return runAction(async (ctx) => {
    const result = await fn(ctx);
    revalidatePath("/itsm", "layout");
    return result;
  });
}
const lines = (value: string) =>
  value
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);

// ─── Incidents ───────────────────────────────────────────────────────────────

export async function createIncidentAction(form: FormData) {
  return run(async (ctx) => {
    const { id } = await createIncident(ctx, {
      title: str(form, "title"),
      description: opt(form, "description"),
      category: str(form, "category") as never,
      impact: Number(str(form, "impact") || 3),
      urgency: Number(str(form, "urgency") || 3),
      channel: (und(form, "channel") ?? "phone") as never,
      callerId: opt(form, "callerId"),
      serviceId: opt(form, "serviceId"),
      groupId: opt(form, "groupId"),
      assigneeId: opt(form, "assigneeId"),
    });
    return { href: `/itsm/incidents/${id}` };
  });
}

export async function reportIncidentAction(form: FormData) {
  return run(async (ctx) => {
    const { id } = await reportIncident(ctx, {
      title: str(form, "title"),
      description: str(form, "description"),
      category: (und(form, "category") ?? "service") as never,
      urgency: Number(str(form, "urgency") || 3),
      serviceId: opt(form, "serviceId"),
    });
    return { href: `/itsm/incidents/${id}` };
  });
}

export async function updateIncidentAction(id: string, form: FormData) {
  return run(async (ctx) => {
    await updateIncident(ctx, id, {
      title: str(form, "title"),
      description: opt(form, "description"),
      category: str(form, "category") as never,
      impact: Number(str(form, "impact")),
      urgency: Number(str(form, "urgency")),
      serviceId: opt(form, "serviceId"),
    });
    return null;
  });
}

export async function assignIncidentAction(id: string, form: FormData) {
  return run(async (ctx) => {
    await assignIncident(ctx, id, { groupId: opt(form, "groupId"), assigneeId: opt(form, "assigneeId") });
    return null;
  });
}

export async function moveIncidentAction(id: string, form: FormData) {
  return run(async (ctx) => {
    await moveIncident(ctx, id, {
      to: str(form, "to") as never,
      reason: und(form, "reason"),
      resolutionCode: und(form, "resolutionCode") as never,
      resolutionNotes: und(form, "resolutionNotes"),
    });
    return null;
  });
}

export async function commentIncidentAction(id: string, form: FormData) {
  return run(async (ctx) => {
    await commentOnIncident(ctx, id, { body: str(form, "body"), internal: bool(form, "internal") });
    return null;
  });
}

export async function declareMajorAction(id: string, form: FormData) {
  return run(async (ctx) => {
    await declareMajorIncident(ctx, id, { reason: str(form, "reason"), managerId: opt(form, "managerId") });
    return null;
  });
}

export async function majorUpdateAction(id: string, form: FormData) {
  return run(async (ctx) => {
    await postMajorUpdate(ctx, id, str(form, "body"));
    return null;
  });
}

/** Timeline lines are "time | what happened"; action lines are "what | YYYY-MM-DD". */
export async function pirAction(id: string, form: FormData) {
  return run(async (ctx) => {
    const timeline = lines(str(form, "timeline")).map((l) => {
      const [at, ...rest] = l.split("|");
      return rest.length ? { at: at!.trim(), text: rest.join("|").trim() } : { at: "—", text: l };
    });
    const actions = lines(str(form, "actions")).map((l) => {
      const [text, due] = l.split("|").map((s) => s.trim());
      return { text: text!, ownerId: null, due: due && /^\d{4}-\d{2}-\d{2}$/.test(due) ? due : null };
    });
    const result = await savePostIncidentReport(
      ctx,
      id,
      { summary: str(form, "summary"), impact: str(form, "impact"), timeline, rootCause: str(form, "rootCause"), actions, lessons: str(form, "lessons") },
      { openProblem: bool(form, "openProblem") },
    );
    return result.problemId ? { href: `/itsm/problems/${result.problemId}` } : null;
  });
}

export async function linkProblemAction(id: string, form: FormData) {
  return run(async (ctx) => {
    await linkIncidentToProblem(ctx, id, opt(form, "problemId"));
    return null;
  });
}

// ─── Problems ────────────────────────────────────────────────────────────────

export async function createProblemAction(form: FormData) {
  return run(async (ctx) => {
    const { id } = await createProblem(ctx, {
      title: str(form, "title"),
      description: opt(form, "description"),
      priority: Number(str(form, "priority") || 3),
      groupId: opt(form, "groupId"),
      assigneeId: opt(form, "assigneeId"),
      serviceId: opt(form, "serviceId"),
      incidentIds: list(form, "incidentIds"),
    });
    return { href: `/itsm/problems/${id}` };
  });
}

export async function moveProblemAction(id: string, form: FormData) {
  return run(async (ctx) => {
    await moveProblem(ctx, id, { to: str(form, "to") as never, reason: und(form, "reason"), workaround: und(form, "workaround"), rootCause: und(form, "rootCause") });
    return null;
  });
}

export async function updateProblemAction(id: string, form: FormData) {
  return run(async (ctx) => {
    const whys = lines(str(form, "whys"));
    await updateProblem(ctx, id, {
      groupId: opt(form, "groupId"),
      assigneeId: opt(form, "assigneeId"),
      priority: Number(str(form, "priority") || 3),
      rca: whys.length ? { method: "five_whys", whys } : null,
      rootCause: opt(form, "rootCause"),
      workaround: opt(form, "workaround"),
    });
    return null;
  });
}

export async function updateKnownErrorAction(id: string, form: FormData) {
  return run(async (ctx) => {
    await updateKnownError(ctx, id, { title: str(form, "title"), symptoms: str(form, "symptoms"), workaround: str(form, "workaround") });
    return null;
  });
}

export async function publishKnownErrorAction(id: string) {
  return run(async (ctx) => {
    const { articleId } = await publishKnownError(ctx, id);
    return { href: `/itsm/kb/${articleId}` };
  });
}

// ─── Changes ─────────────────────────────────────────────────────────────────

function changeFields(form: FormData, timeZone: string): Omit<ChangeInput, "type"> {
  const risk: Record<string, string> = {};
  for (const [key, value] of form.entries()) if (key.startsWith("risk_") && typeof value === "string" && value) risk[key.slice(5)] = value;
  const start = str(form, "plannedStart");
  const end = str(form, "plannedEnd");
  return {
    title: str(form, "title"),
    description: opt(form, "description"),
    category: str(form, "category") as never,
    justification: opt(form, "justification"),
    impactAssessment: opt(form, "impactAssessment"),
    riskAnswers: risk,
    implementationPlan: opt(form, "implementationPlan"),
    testPlan: opt(form, "testPlan"),
    rollbackPlan: opt(form, "rollbackPlan"),
    plannedStart: start ? localInstant(start, timeZone) : null,
    plannedEnd: end ? localInstant(end, timeZone) : null,
    serviceId: opt(form, "serviceId"),
    ciIds: list(form, "ciIds"),
    groupId: opt(form, "groupId"),
    implementerId: opt(form, "implementerId"),
    templateId: opt(form, "templateId"),
    releaseId: opt(form, "releaseId"),
  };
}

export async function createChangeAction(form: FormData) {
  return run(async (ctx) => {
    const { id } = await createChange(ctx, { ...changeFields(form, ctx.settings.timeZone), type: str(form, "type") as never });
    return { href: `/itsm/changes/${id}` };
  });
}

export async function updateChangeAction(id: string, form: FormData) {
  return run(async (ctx) => {
    const { templateId: _t, ...fields } = changeFields(form, ctx.settings.timeZone);
    await updateChange(ctx, id, fields);
    return null;
  });
}

export async function moveChangeAction(id: string, form: FormData) {
  return run(async (ctx) => {
    await moveChange(ctx, id, { to: str(form, "to") as never, reason: und(form, "reason"), outcome: und(form, "outcome") as never });
    return null;
  });
}

export async function securityReviewAction(id: string, form: FormData) {
  return run(async (ctx) => {
    await reviewChangeSecurity(ctx, id, { decision: str(form, "decision") as never, notes: str(form, "notes") });
    return null;
  });
}

export async function decideChangeAction(id: string, form: FormData) {
  return run(async (ctx) => {
    await decideChange(ctx, id, { decision: str(form, "decision") as never, reason: str(form, "reason"), meetingId: opt(form, "meetingId") });
    return null;
  });
}

export async function changeReviewAction(id: string, form: FormData) {
  return run(async (ctx) => {
    await saveChangeReview(ctx, id, { objectivesMet: bool(form, "objectivesMet"), incidentsCaused: num(form, "incidentsCaused") ?? 0, notes: str(form, "notes") });
    return null;
  });
}

export async function commentChangeAction(id: string, form: FormData) {
  return run(async (ctx) => {
    await commentOnChange(ctx, id, str(form, "body"));
    return null;
  });
}

export async function setChangeReleaseAction(changeId: string, form: FormData) {
  return run(async (ctx) => {
    await setChangeRelease(ctx, changeId, opt(form, "releaseId"));
    return null;
  });
}

// ─── CAB and calendar ────────────────────────────────────────────────────────

export async function scheduleMeetingAction(form: FormData) {
  return run(async (ctx) => {
    const at = localInstant(str(form, "scheduledAt"), ctx.settings.timeZone);
    if (!at) throw new AppError("validation_failed", 422, "Choose a date and time");
    const { id } = await scheduleMeeting(ctx, {
      groupId: str(form, "groupId"),
      scheduledAt: at,
      durationMinutes: num(form, "durationMinutes") ?? 60,
      location: opt(form, "location"),
      chairId: opt(form, "chairId"),
      changeIds: list(form, "changeIds"),
    });
    return { href: `/itsm/cab/${id}` };
  });
}

export async function updateAgendaAction(meetingId: string, form: FormData) {
  return run(async (ctx) => {
    await updateAgenda(ctx, meetingId, { add: list(form, "add"), remove: list(form, "remove") });
    return null;
  });
}

export async function publishMinutesAction(meetingId: string, form: FormData) {
  return run(async (ctx) => {
    await publishMinutes(ctx, meetingId, { attendees: list(form, "attendees"), minutes: str(form, "minutes"), deferred: list(form, "deferred") });
    return null;
  });
}

export async function cancelMeetingAction(meetingId: string) {
  return run(async (ctx) => {
    await cancelMeeting(ctx, meetingId);
    return null;
  });
}

export async function saveFreezeAction(form: FormData) {
  return run(async (ctx) => {
    const tz = ctx.settings.timeZone;
    await saveFreezeWindow(ctx, null, {
      name: { ar: str(form, "nameAr"), en: str(form, "nameEn") || str(form, "nameAr") },
      startsAt: localInstant(str(form, "startsAt"), tz) ?? new Date(NaN),
      endsAt: localInstant(str(form, "endsAt"), tz) ?? new Date(NaN),
      ciClasses: list(form, "ciClasses") as never,
      reason: opt(form, "reason"),
      allowEmergency: bool(form, "allowEmergency"),
    });
    return null;
  });
}

export async function deleteFreezeAction(id: string) {
  return run(async (ctx) => {
    await deleteFreezeWindow(ctx, id);
    return null;
  });
}

// ─── Releases and patches ────────────────────────────────────────────────────

export async function saveReleaseAction(id: string | null, form: FormData) {
  return run(async (ctx) => {
    await saveRelease(ctx, id, {
      name: str(form, "name"),
      version: str(form, "version"),
      description: opt(form, "description"),
      plannedDate: opt(form, "plannedDate"),
      ownerId: opt(form, "ownerId"),
    });
    return null;
  });
}

export async function moveReleaseAction(id: string, form: FormData) {
  return run(async (ctx) => {
    await moveRelease(ctx, id, { to: str(form, "to") as never, reason: und(form, "reason") });
    return null;
  });
}

export async function createPatchAction(form: FormData) {
  return run(async (ctx) => {
    const { id } = await createPatch(ctx, {
      reference: str(form, "reference"),
      title: str(form, "title"),
      vendor: str(form, "vendor"),
      product: opt(form, "product"),
      severity: str(form, "severity") as never,
      releasedAt: str(form, "releasedAt"),
      targetDate: opt(form, "targetDate"),
      ownerId: opt(form, "ownerId"),
      ciIds: list(form, "ciIds"),
    });
    return { href: `/itsm/patches/${id}` };
  });
}

export async function addPatchTargetsAction(id: string, form: FormData) {
  return run(async (ctx) => {
    await addPatchTargets(ctx, id, list(form, "ciIds"));
    return null;
  });
}

/** Records one outcome for the chosen CIs of a patch. */
export async function recordDeploymentAction(patchId: string, form: FormData) {
  return run(async (ctx) => {
    const ciIds = list(form, "ciIds");
    if (!ciIds.length) throw new AppError("validation_failed", 422, "Choose at least one configuration item");
    for (const ciId of ciIds)
      await recordDeployment(ctx, patchId, ciId, { status: str(form, "status") as never, changeId: opt(form, "changeId"), notes: opt(form, "notes") });
    return { recorded: ciIds.length };
  });
}

export async function requestExceptionAction(id: string, form: FormData) {
  return run(async (ctx) => {
    await requestPatchException(ctx, id, { reason: str(form, "reason"), expiresAt: str(form, "expiresAt") });
    return null;
  });
}

export async function decideExceptionAction(id: string, form: FormData) {
  return run(async (ctx) => {
    await decidePatchException(ctx, id, { approve: str(form, "decision") === "approve", reason: str(form, "reason") });
    return null;
  });
}

export async function cancelPatchAction(id: string, form: FormData) {
  return run(async (ctx) => {
    await cancelPatch(ctx, id, { reason: str(form, "reason") });
    return null;
  });
}

// ─── Catalog and requests ────────────────────────────────────────────────────

/** Catalog answers arrive as "a_<key>" fields; checkboxes as "true". */
export async function submitRequestAction(itemId: string, form: FormData) {
  return run(async (ctx) => {
    const answers: Record<string, unknown> = {};
    for (const [key, value] of form.entries()) if (key.startsWith("a_") && typeof value === "string" && value.trim()) answers[key.slice(2)] = value === "true" ? true : value.trim();
    const { id } = await submitRequest(ctx, { itemId, forId: opt(form, "forId"), answers });
    return { href: `/itsm/requests/${id}` };
  });
}

export async function assignRequestAction(id: string, form: FormData) {
  return run(async (ctx) => {
    await assignRequest(ctx, id, { groupId: opt(form, "groupId"), assigneeId: opt(form, "assigneeId") });
    return null;
  });
}

export async function moveRequestAction(id: string, form: FormData) {
  return run(async (ctx) => {
    await moveRequest(ctx, id, { to: str(form, "to") as never, reason: und(form, "reason"), notes: und(form, "notes") });
    return null;
  });
}

export async function commentRequestAction(id: string, form: FormData) {
  return run(async (ctx) => {
    await commentOnRequest(ctx, id, { body: str(form, "body"), internal: bool(form, "internal") });
    return null;
  });
}

/** The form definition is edited as JSON (an array of fields). */
export async function saveCatalogItemAction(id: string | null, form: FormData) {
  return run(async (ctx) => {
    let fields: unknown = [];
    const raw = str(form, "form");
    if (raw) {
      try {
        fields = JSON.parse(raw);
      } catch {
        throw new AppError("validation_failed", 422, "The form definition is not valid JSON");
      }
    }
    const result = await saveCatalogItem(ctx, id, {
      code: str(form, "code"),
      name: { ar: str(form, "nameAr"), en: str(form, "nameEn") },
      description: { ar: str(form, "descriptionAr"), en: str(form, "descriptionEn") },
      category: str(form, "category") as never,
      form: fields as never,
      approvalSteps: bool(form, "needsApproval")
        ? [{ key: "it_manager", name: { ar: "موافقة مدير تقنية المعلومات", en: "IT manager approval" }, roleKeys: ["cio"], permission: null, mode: "any", required: 1 }]
        : [],
      fulfilmentGroupId: opt(form, "fulfilmentGroupId"),
      expectedDays: num(form, "expectedDays"),
      position: num(form, "position") ?? 0,
      isActive: bool(form, "isActive"),
    });
    return id ? null : { href: `/itsm/catalog/${result.id}` };
  });
}

// ─── CMDB ────────────────────────────────────────────────────────────────────

/** Attributes arrive as "key = value" lines. */
export async function saveCiAction(id: string | null, form: FormData) {
  return run(async (ctx) => {
    const attributes: Record<string, string | number | boolean> = {};
    for (const line of lines(str(form, "attributes"))) {
      const at = line.indexOf("=");
      if (at < 1) continue;
      const key = line.slice(0, at).trim().toLowerCase().replace(/[^a-z0-9_]/g, "_");
      const value = line.slice(at + 1).trim();
      attributes[key] = /^-?\d+(\.\d+)?$/.test(value) ? Number(value) : value === "true" ? true : value === "false" ? false : value;
    }
    const result = await saveCi(ctx, id, {
      name: str(form, "name"),
      ciClass: str(form, "ciClass") as never,
      environment: str(form, "environment") as never,
      criticality: str(form, "criticality") as never,
      status: str(form, "status") as never,
      ownerId: opt(form, "ownerId"),
      supportGroupId: opt(form, "supportGroupId"),
      securityRelevant: bool(form, "securityRelevant"),
      attributes,
      description: opt(form, "description"),
    });
    return id ? null : { href: `/itsm/cmdb/${result.id}` };
  });
}

export async function addRelationshipAction(ciId: string, form: FormData) {
  return run(async (ctx) => {
    const other = str(form, "otherId");
    const outgoing = str(form, "direction") !== "incoming";
    await addRelationship(ctx, { fromId: outgoing ? ciId : other, toId: outgoing ? other : ciId, type: str(form, "type") as never });
    return null;
  });
}

export async function removeRelationshipAction(id: string) {
  return run(async (ctx) => {
    await removeRelationship(ctx, id);
    return null;
  });
}

export async function runReconciliationAction(form: FormData) {
  return run(async (ctx) => {
    const file = await uploadedFile(form);
    const csvText = new TextDecoder("utf-8").decode(file.bytes);
    const view = await runReconciliation(ctx, { source: str(form, "source") || "discovery", fileName: file.fileName, csv: csvText });
    return { href: `/itsm/cmdb/reconcile?run=${view.id}` };
  });
}

export async function applyReconciliationAction(id: string) {
  return run(async (ctx) => {
    await applyReconciliation(ctx, id);
    return null;
  });
}

// ─── Knowledge ───────────────────────────────────────────────────────────────

export async function saveArticleAction(id: string | null, form: FormData) {
  return run(async (ctx) => {
    const result = await saveArticle(ctx, id, {
      title: str(form, "title"),
      body: str(form, "body"),
      language: (str(form, "language") || "ar") as never,
      category: opt(form, "category"),
      status: (str(form, "status") || "draft") as never,
      reviewDate: opt(form, "reviewDate"),
    });
    return id ? null : { href: `/itsm/kb/${result.id}` };
  });
}

// ─── SLA, KPIs and the compliance bridge ─────────────────────────────────────

export async function savePolicyAction(id: string, form: FormData) {
  return run(async (ctx) => {
    await savePolicy(ctx, id, {
      code: str(form, "code"),
      name: { ar: str(form, "nameAr"), en: str(form, "nameEn") },
      recordType: str(form, "recordType") as never,
      priorities: list(form, "priorities").map(Number),
      serviceIds: csv(form, "serviceIds"),
      responseMinutes: num(form, "responseMinutes"),
      resolutionMinutes: num(form, "resolutionMinutes") ?? 0,
      calendarId: opt(form, "calendarId"),
      pauseStatuses: csv(form, "pauseStatuses"),
      itemCodes: csv(form, "itemCodes"),
      position: num(form, "position") ?? 0,
      isActive: bool(form, "isActive"),
    });
    return null;
  });
}

export async function recalculateKpisAction(month: string) {
  return run(async (ctx) => {
    await recalculateKpis(ctx, month);
    return null;
  });
}

export async function recordKpiAction(kpiId: string, month: string, form: FormData) {
  return run(async (ctx) => {
    const value = num(form, "value");
    if (value === null) throw new AppError("validation_failed", 422, "Enter a number");
    await recordKpiValue(ctx, kpiId, month, value, str(form, "note"));
    return null;
  });
}

export async function generatePackagesAction(month: string, form: FormData) {
  return run(async (ctx) => {
    const controlIds = list(form, "controlIds");
    const results = await generatePackages(ctx, month, { controlIds: controlIds.length ? controlIds : undefined, force: bool(form, "force") });
    return { created: results.filter((r) => r.status === "created").length, unchanged: results.filter((r) => r.status === "unchanged").length };
  });
}

/** Saves a bridge rule (filter as JSON) and re-tags the records of its type. */
export async function saveBridgeRuleAction(id: string, recordType: string, form: FormData) {
  return run(async (ctx) => {
    let filter: unknown = {};
    const raw = str(form, "filter");
    if (raw) {
      try {
        filter = JSON.parse(raw);
      } catch {
        throw new AppError("validation_failed", 422, "The filter is not valid JSON");
      }
    }
    await saveBridgeRule(ctx, id, {
      name: { ar: str(form, "nameAr"), en: str(form, "nameEn") },
      recordType: recordType as never,
      filter: filter as never,
      controlRefs: csv(form, "controlRefs"),
      kpiCodes: csv(form, "kpiCodes"),
      packages: bool(form, "packages"),
      isActive: bool(form, "isActive"),
    });
    const retagged = await retagAll(ctx, [recordType as ItsmRecordType]);
    return { retagged };
  });
}

export async function retagAllAction() {
  return run(async (ctx) => ({ retagged: await retagAll(ctx) }));
}

