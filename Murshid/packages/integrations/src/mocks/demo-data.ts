import type { IntegrationMocks, MockIncident, MockJiraIssue } from "./server";

/**
 * Fictional records for the mock ServiceNow and Jira, so the integration demo has something to
 * import. Deterministic for a given "now": the same records every time the mock starts that day.
 */

const SN_TITLES: Array<[string, string, string]> = [
  ["تعذّر الدخول إلى بوابة الموظفين", "access", "Service Desk"],
  ["بطء في خدمة التحويلات الداخلية", "software", "Application Support"],
  ["انقطاع الاتصال في فرع تجريبي", "network", "Network Operations"],
  ["امتلاء مساحة قرص على خادم التقارير", "hardware", "Infrastructure"],
  ["خطأ في مهمة النسخ الاحتياطي الليلية", "database", "Database Administration"],
  ["تنبيه أمني: محاولات دخول متكررة", "inquiry", "Security Operations"],
  ["تعطل طابعة الإدارة المالية", "hardware", "Service Desk"],
  ["انتهاء شهادة TLS على بوابة داخلية", "software", "Infrastructure"],
  ["تأخر مزامنة البريد على الأجهزة المحمولة", "software", "Service Desk"],
  ["فشل تحديث نظام مكافحة الفيروسات", "software", "Security Operations"],
  ["ارتفاع زمن الاستجابة في قاعدة البيانات", "database", "Database Administration"],
  ["تعذّر الوصول إلى مجلد مشترك", "access", "Service Desk"],
];

// state: 1 New, 2 In Progress, 3 On Hold, 6 Resolved, 7 Closed, 8 Canceled
const SN_STATES = ["7", "7", "6", "2", "1", "7", "6", "3", "7", "8", "2", "7"];
const CLOSE_CODES = ["Solved (Permanently)", "Solved (Work Around)", "Solution provided", "Known error"];

function stamp(d: Date): string {
  return d.toISOString().slice(0, 19).replace("T", " ");
}

export function demoIncidents(now: Date = new Date(), count = 24): MockIncident[] {
  const out: MockIncident[] = [];
  for (let i = 0; i < count; i++) {
    const [title, category, group] = SN_TITLES[i % SN_TITLES.length]!;
    const state = SN_STATES[i % SN_STATES.length]!;
    const opened = new Date(now.getTime() - (count - i) * 26 * 3600_000 - (i % 5) * 3600_000);
    const resolved = ["6", "7"].includes(state) ? new Date(opened.getTime() + (2 + (i % 7) * 3) * 3600_000) : null;
    const closed = state === "7" && resolved ? new Date(resolved.getTime() + 24 * 3600_000) : state === "8" ? new Date(opened.getTime() + 3600_000) : null;
    const updated = closed ?? resolved ?? new Date(opened.getTime() + 1800_000);
    out.push({
      sys_id: `9f${String(i).padStart(30, "0")}`,
      number: `INC00${String(10021 + i)}`,
      short_description: title,
      description: "سجل تجريبي من خادم ServiceNow المحاكى (للعرض فقط).",
      category,
      impact: String((i % 3) + 1),
      urgency: String(((i + 1) % 3) + 1),
      state,
      opened_at: stamp(opened),
      resolved_at: resolved ? stamp(resolved) : "",
      closed_at: closed ? stamp(closed) : "",
      close_code: resolved ? CLOSE_CODES[i % CLOSE_CODES.length]! : "",
      close_notes: resolved ? "أُغلق في بيئة العرض." : "",
      assignment_group: group,
      sys_updated_on: stamp(updated > now ? now : updated),
    });
  }
  return out;
}

const JIRA_STATUSES = ["Closed", "Resolved", "In Progress", "Waiting for support", "Closed", "Pending"];
const JIRA_IMPACT = ["Extensive / Widespread", "Significant / Large", "Moderate / Limited", "Minor / Localized"];
const JIRA_URGENCY = ["Critical", "High", "Medium", "Low"];

export function demoJiraIssues(now: Date = new Date(), count = 10): MockJiraIssue[] {
  const out: MockJiraIssue[] = [];
  for (let i = 0; i < count; i++) {
    const [title, , group] = SN_TITLES[(i + 3) % SN_TITLES.length]!;
    const status = JIRA_STATUSES[i % JIRA_STATUSES.length]!;
    const created = new Date(now.getTime() - (count - i) * 40 * 3600_000);
    const resolved = ["Closed", "Resolved"].includes(status) ? new Date(created.getTime() + (4 + i) * 3600_000) : null;
    const updated = resolved ?? new Date(created.getTime() + 3600_000);
    out.push({
      id: String(20100 + i),
      key: `ITSM-${101 + i}`,
      project: "ITSM",
      issuetype: "Incident",
      updated: updated.toISOString().slice(0, 19) + "Z",
      fields: {
        summary: title,
        description: { type: "doc", version: 1, content: [{ type: "paragraph", content: [{ type: "text", text: "طلب تجريبي من Jira المحاكى (للعرض فقط)." }] }] },
        status: { name: status },
        created: created.toISOString(),
        resolutiondate: resolved ? resolved.toISOString() : null,
        resolution: resolved ? { name: i % 2 ? "Done" : "Workaround" } : null,
        customfield_10004: { value: JIRA_IMPACT[i % JIRA_IMPACT.length] },
        customfield_10005: { value: JIRA_URGENCY[(i + 2) % JIRA_URGENCY.length] },
        customfield_10010: { name: group },
      },
    });
  }
  return out;
}

export function loadDemoData(mocks: IntegrationMocks, now: Date = new Date()): void {
  mocks.servicenow.incidents.push(...demoIncidents(now));
  mocks.jira.issues.push(...demoJiraIssues(now));
}
