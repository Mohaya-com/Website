import { pickText, type Locale, type LocalizedText } from "./locale";

/**
 * Notification types (docs/ARCHITECTURE.md §15). The text lives here, not in the web app's
 * messages, because the worker renders the same notifications as email.
 */

export const NOTIFICATION_TYPES = [
  "task.assigned",
  "task.review_assigned",
  "task.mentioned",
  "task.commented",
  "task.status_changed",
  "task.unblocked",
  "task.reminder",
  "task.escalated",
  "evidence.submitted",
  "evidence.approved",
  "evidence.rejected",
  "evidence.expiring",
  "evidence.expired",
  "approval.requested",
  "itsm.incident_assigned",
  "itsm.major_incident",
  "itsm.incident_resolved",
  "itsm.sla_at_risk",
  "itsm.sla_breached",
  "itsm.problem_assigned",
  "itsm.change_review",
  "itsm.change_decided",
  "itsm.cab_scheduled",
  "itsm.request_assigned",
  "itsm.request_update",
] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

export const EXTERNAL_CHANNELS = ["email", "teams"] as const;
export type ExternalChannel = (typeof EXTERNAL_CHANNELS)[number];

/** Channels besides in-app (always on) for a person who has not chosen. */
export const DEFAULT_CHANNELS: Record<NotificationType, ExternalChannel[]> = {
  "task.assigned": ["email"],
  "task.review_assigned": ["email"],
  "task.mentioned": ["email"],
  "task.commented": [],
  "task.status_changed": [],
  "task.unblocked": [],
  "task.reminder": ["email"],
  "task.escalated": ["email", "teams"],
  "evidence.submitted": ["email"],
  "evidence.approved": [],
  "evidence.rejected": ["email"],
  "evidence.expiring": ["email"],
  "evidence.expired": ["email"],
  "approval.requested": ["email"],
  "itsm.incident_assigned": ["email"],
  "itsm.major_incident": ["email", "teams"],
  "itsm.incident_resolved": ["email"],
  "itsm.sla_at_risk": ["email"],
  "itsm.sla_breached": ["email", "teams"],
  "itsm.problem_assigned": ["email"],
  "itsm.change_review": ["email"],
  "itsm.change_decided": ["email"],
  "itsm.cab_scheduled": ["email"],
  "itsm.request_assigned": ["email"],
  "itsm.request_update": ["email"],
};

export function isNotificationType(value: unknown): value is NotificationType {
  return typeof value === "string" && (NOTIFICATION_TYPES as readonly string[]).includes(value);
}

export function channelsFor(type: NotificationType, chosen: Record<string, unknown> | null | undefined): ExternalChannel[] {
  const value = chosen?.[type];
  if (!Array.isArray(value)) return DEFAULT_CHANNELS[type];
  return EXTERNAL_CHANNELS.filter((c) => value.includes(c));
}

/** Everything a notification needs to render, in either language, without a database read. */
export interface NotificationPayload {
  /** Path inside the app, e.g. /tasks/<id>. */
  link: string;
  taskNumber?: number;
  taskTitle?: LocalizedText;
  evidenceNumber?: number;
  evidenceTitle?: string;
  actorName?: string;
  dueDate?: string;
  /** Days before the due date (reminders). */
  daysLeft?: number;
  daysOverdue?: number;
  status?: string;
  reason?: string;
  excerpt?: string;
  validUntil?: string;
  requestTitle?: LocalizedText;
  /** ITSM record reference (INC-0042) and title. */
  recordRef?: string;
  recordTitle?: string;
  priority?: number;
  /** response | resolution (SLA notifications). */
  slaKind?: string;
  /** Timed events (CAB meetings): ISO instants and a place. */
  startsAt?: string;
  endsAt?: string;
  location?: string;
  /** The tenant's time zone, to show `startsAt` in local time. */
  timeZone?: string;
}

function formatInstant(iso: string | undefined, timeZone: string | undefined, locale: Locale): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat(locale === "ar" ? "ar-SA-u-ca-gregory-nu-latn" : "en-GB", {
    timeZone: timeZone ?? "Asia/Riyadh",
    dateStyle: "medium",
    timeStyle: "short",
  }).format(d);
}

/** ITSM statuses shown in notifications (incidents, changes, requests). */
const ITSM_STATUS: Record<string, LocalizedText> = {
  new: { ar: "جديدة", en: "New" },
  assigned: { ar: "مُسندة", en: "Assigned" },
  on_hold: { ar: "معلّقة", en: "On hold" },
  resolved: { ar: "محلولة", en: "Resolved" },
  closed: { ar: "مغلقة", en: "Closed" },
  approved: { ar: "معتمد", en: "Approved" },
  rejected: { ar: "مرفوض", en: "Rejected" },
  scheduled: { ar: "مجدول", en: "Scheduled" },
  submitted: { ar: "مُقدَّم", en: "Submitted" },
  pending_approval: { ar: "بانتظار الاعتماد", en: "Awaiting approval" },
  in_fulfilment: { ar: "قيد التنفيذ", en: "In fulfilment" },
  fulfilled: { ar: "مُنجز", en: "Fulfilled" },
  cancelled: { ar: "ملغى", en: "Cancelled" },
};

const STATUS: Record<string, LocalizedText> = {
  backlog: { ar: "قائمة الانتظار", en: "Backlog" },
  todo: { ar: "للتنفيذ", en: "To do" },
  in_progress: { ar: "قيد التنفيذ", en: "In progress" },
  blocked: { ar: "متوقفة", en: "Blocked" },
  in_review: { ar: "قيد المراجعة", en: "In review" },
  done: { ar: "منجزة", en: "Done" },
  cancelled: { ar: "ملغاة", en: "Cancelled" },
};

export function taskRef(number: number | undefined): string {
  return number ? `T-${String(number).padStart(4, "0")}` : "";
}

export function evidenceRef(number: number | undefined): string {
  return number ? `E-${String(number).padStart(4, "0")}` : "";
}

function days(n: number, locale: Locale): string {
  if (locale === "en") return n === 1 ? "1 day" : `${n} days`;
  if (n === 1) return "يوم واحد";
  if (n === 2) return "يومان";
  if (n >= 3 && n <= 10) return `${n} أيام`;
  return `${n} يومًا`;
}

/** One-line title and a short body, in the reader's language. */
export function notificationText(
  type: NotificationType,
  p: NotificationPayload,
  locale: Locale,
): { title: string; body: string } {
  const ar = locale === "ar";
  const task = `${taskRef(p.taskNumber)} ${p.taskTitle ? pickText(p.taskTitle, locale) : ""}`.trim();
  const evidence = `${evidenceRef(p.evidenceNumber)} ${p.evidenceTitle ?? ""}`.trim();
  const actor = p.actorName ?? (ar ? "النظام" : "System");
  const due = p.dueDate ? (ar ? `الاستحقاق ${p.dueDate}` : `due ${p.dueDate}`) : "";
  switch (type) {
    case "task.assigned":
      return {
        title: ar ? `أُسندت إليك المهمة ${task}` : `You were assigned ${task}`,
        body: ar ? `أسندها ${actor}. ${due}` : `Assigned by ${actor}. ${due ? due[0]!.toUpperCase() + due.slice(1) : ""}`,
      };
    case "task.review_assigned":
      return {
        title: ar ? `أنت مراجع المهمة ${task}` : `You are the reviewer of ${task}`,
        body: ar ? `عيّنك ${actor} مراجعًا.` : `${actor} made you the reviewer.`,
      };
    case "task.mentioned":
      return {
        title: ar ? `ذكرك ${actor} في ${task}` : `${actor} mentioned you on ${task}`,
        body: p.excerpt ?? "",
      };
    case "task.commented":
      return {
        title: ar ? `تعليق جديد على ${task}` : `New comment on ${task}`,
        body: ar ? `${actor}: ${p.excerpt ?? ""}` : `${actor}: ${p.excerpt ?? ""}`,
      };
    case "task.status_changed": {
      const status = p.status ? pickText(STATUS[p.status], locale) : "";
      return {
        title: ar ? `${task}: ${status}` : `${task}: ${status}`,
        body: ar ? `غيّر ${actor} الحالة.${p.reason ? ` السبب: ${p.reason}` : ""}` : `${actor} changed the status.${p.reason ? ` Reason: ${p.reason}` : ""}`,
      };
    }
    case "task.unblocked":
      return {
        title: ar ? `يمكن البدء في ${task}` : `${task} can start`,
        body: ar ? "اكتملت كل المهام التي تعتمد عليها." : "Every task it depends on is done.",
      };
    case "task.reminder":
      return {
        title:
          p.daysLeft === 0
            ? ar
              ? `${task} تستحق اليوم`
              : `${task} is due today`
            : ar
              ? `${task} تستحق بعد ${days(p.daysLeft ?? 0, locale)}`
              : `${task} is due in ${days(p.daysLeft ?? 0, locale)}`,
        body: due,
      };
    case "task.escalated":
      return {
        title: ar
          ? `تصعيد: ${task} متأخرة ${days(p.daysOverdue ?? 0, locale)}`
          : `Escalation: ${task} is ${days(p.daysOverdue ?? 0, locale)} overdue`,
        body: due,
      };
    case "evidence.submitted":
      return {
        title: ar ? `دليل بانتظار مراجعتك: ${evidence}` : `Evidence awaits your review: ${evidence}`,
        body: ar ? `قدّمه ${actor}${task ? ` للمهمة ${task}` : ""}.` : `Submitted by ${actor}${task ? ` for ${task}` : ""}.`,
      };
    case "evidence.approved":
      return {
        title: ar ? `اعتُمد الدليل ${evidence}` : `Evidence approved: ${evidence}`,
        body: ar ? `اعتمده ${actor}.` : `Approved by ${actor}.`,
      };
    case "evidence.rejected":
      return {
        title: ar ? `رُفض الدليل ${evidence}` : `Evidence rejected: ${evidence}`,
        body: ar ? `رفضه ${actor}. السبب: ${p.reason ?? ""}` : `Rejected by ${actor}. Reason: ${p.reason ?? ""}`,
      };
    case "evidence.expiring":
      return {
        title: ar ? `ينتهي الدليل ${evidence} قريبًا` : `Evidence ${evidence} expires soon`,
        body: ar ? `صالح حتى ${p.validUntil ?? ""}. ارفع نسخة محدّثة.` : `Valid until ${p.validUntil ?? ""}. Upload an updated version.`,
      };
    case "evidence.expired":
      return {
        title: ar ? `انتهت صلاحية الدليل ${evidence}` : `Evidence ${evidence} has expired`,
        body: ar ? "لم يعد يُحتسب في مستوى النضج المدعوم بالأدلة." : "It no longer counts toward the evidence-backed maturity level.",
      };
    case "approval.requested":
      return {
        title: ar ? `طلب اعتماد بانتظارك` : `An approval request is waiting for you`,
        body: p.requestTitle ? pickText(p.requestTitle, locale) : "",
      };
  }
  return itsmText(type, p, locale);
}

function itsmText(type: NotificationType, p: NotificationPayload, locale: Locale): { title: string; body: string } {
  const ar = locale === "ar";
  const record = `${p.recordRef ?? ""} ${p.recordTitle ?? ""}`.trim();
  const actor = p.actorName ?? (ar ? "النظام" : "System");
  const prio = p.priority ? `P${p.priority}` : "";
  const status = p.status && ITSM_STATUS[p.status] ? pickText(ITSM_STATUS[p.status], locale) : (p.status ?? "");
  const clock = p.slaKind === "response" ? (ar ? "الاستجابة" : "response") : ar ? "الحل" : "resolution";
  switch (type) {
    case "itsm.incident_assigned":
      return {
        title: ar ? `أُسند إليك ${record}` : `Assigned to you: ${record}`,
        body: ar ? `الأولوية ${prio}. أسنده ${actor}.` : `Priority ${prio}. Assigned by ${actor}.`,
      };
    case "itsm.major_incident":
      return {
        title: ar ? `حادثة كبرى: ${record}` : `Major incident: ${record}`,
        body: ar ? `أعلنها ${actor}. تابع التحديثات في سجل الحادثة.` : `Declared by ${actor}. Follow the updates on the incident.`,
      };
    case "itsm.incident_resolved":
      return {
        title: ar ? `حُلّت ${record}` : `Resolved: ${record}`,
        body: ar ? "إذا استمرت المشكلة فأعد فتحها من صفحة الحادثة." : "If the problem continues, reopen it from the incident page.",
      };
    case "itsm.sla_at_risk":
      return {
        title: ar ? `مهلة ${clock} معرّضة للتجاوز: ${record}` : `SLA ${clock} at risk: ${record}`,
        body: ar ? `الأولوية ${prio}.` : `Priority ${prio}.`,
      };
    case "itsm.sla_breached":
      return {
        title: ar ? `تجاوزت مهلة ${clock}: ${record}` : `SLA ${clock} breached: ${record}`,
        body: ar ? `الأولوية ${prio}.` : `Priority ${prio}.`,
      };
    case "itsm.problem_assigned":
      return {
        title: ar ? `أُسندت إليك المشكلة ${record}` : `Problem assigned to you: ${record}`,
        body: ar ? `أسندها ${actor}.` : `Assigned by ${actor}.`,
      };
    case "itsm.change_review":
      return {
        title: ar ? `تغيير بانتظار قرارك: ${record}` : `A change awaits your decision: ${record}`,
        body: p.reason ?? "",
      };
    case "itsm.change_decided":
      return {
        title: ar ? `${record}: ${status}` : `${record}: ${status}`,
        body: ar ? `قرار ${actor}.${p.reason ? ` السبب: ${p.reason}` : ""}` : `Decision by ${actor}.${p.reason ? ` Reason: ${p.reason}` : ""}`,
      };
    case "itsm.cab_scheduled":
      return {
        title: ar ? `اجتماع ${record}` : `Meeting ${record}`,
        body: ar
          ? `في ${formatInstant(p.startsAt, p.timeZone, locale)}${p.location ? `، ${p.location}` : ""}.`
          : `On ${formatInstant(p.startsAt, p.timeZone, locale)}${p.location ? `, ${p.location}` : ""}.`,
      };
    case "itsm.request_assigned":
      return {
        title: ar ? `طلب بانتظار تنفيذك: ${record}` : `A request awaits fulfilment: ${record}`,
        body: ar ? `أسنده ${actor}.` : `Assigned by ${actor}.`,
      };
    case "itsm.request_update":
      return {
        title: ar ? `طلبك ${record}: ${status}` : `Your request ${record}: ${status}`,
        body: p.reason ?? "",
      };
    default:
      return { title: record, body: "" };
  }
}
