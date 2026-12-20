import { describe, expect, it } from "vitest";
import type { ServiceNowRecord } from "@murshid/integrations";
import { isRecordFailure, type ExternalIncident } from "../itsm";
import { jiraToIncident, serviceNowToIncident } from "./mapping";
import { IncidentMappingSchema, JiraSettingsSchema, ServiceNowSettingsSchema } from "./settings";

const sn = (fields: Record<string, string>): ServiceNowRecord =>
  Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, { value: v, display_value: k === "assignment_group" ? "Network Operations" : v }]));

const snSettings = ServiceNowSettingsSchema.parse({ mapping: { ...ServiceNowSettingsSchema.parse({}).mapping, group: { "Network Operations": "AG-NETWORK" } } });

describe("ServiceNow mapping", () => {
  const base = {
    sys_id: "abc123",
    number: "INC0010021",
    short_description: "Branch link down",
    category: "network",
    impact: "1",
    urgency: "2",
    opened_at: "2027-03-01 07:00:00",
    sys_updated_on: "2027-03-01 09:00:00",
    assignment_group: "grp-1",
  };

  it("maps codes, UTC dates, the group and the record link", () => {
    const r = serviceNowToIncident(sn({ ...base, state: "6", resolved_at: "2027-03-01 08:30:00", close_code: "Solved (Permanently)", close_notes: "Replaced router" }), snSettings.mapping, "https://sn.example/x") as ExternalIncident;
    expect(r).toMatchObject({
      externalId: "abc123",
      externalKey: "INC0010021",
      url: "https://sn.example/x",
      category: "network",
      impact: 1,
      urgency: 2,
      status: "resolved",
      resolutionCode: "fixed",
      resolutionNotes: "Replaced router",
      groupCode: "AG-NETWORK",
      closedAt: null,
    });
    expect(r.openedAt).toEqual(new Date("2027-03-01T07:00:00Z"));
    expect(r.resolvedAt).toEqual(new Date("2027-03-01T08:30:00Z"));
  });

  it("clears resolution on a reopened record and dates a closed one", () => {
    const reopened = serviceNowToIncident(sn({ ...base, state: "2", resolved_at: "2027-03-01 08:30:00", close_code: "Solved (Permanently)" }), snSettings.mapping, null) as ExternalIncident;
    expect(reopened).toMatchObject({ status: "in_progress", resolvedAt: null, closedAt: null, resolutionCode: null });
    const closed = serviceNowToIncident(sn({ ...base, state: "7", closed_at: "2027-03-02 08:00:00" }), snSettings.mapping, null) as ExternalIncident;
    expect(closed.resolvedAt).toEqual(new Date("2027-03-02T08:00:00Z"));
    expect(closed.closedAt).toEqual(new Date("2027-03-02T08:00:00Z"));
  });

  it("names a value the mapping lacks instead of guessing", () => {
    const r = serviceNowToIncident(sn({ ...base, state: "42" }), snSettings.mapping, null);
    expect(isRecordFailure(r)).toBe(true);
    expect(r).toMatchObject({ externalId: "INC0010021", error: expect.stringContaining('"42"') });
    // Unknown category and missing impact fall back to the defaults, not a failure.
    const loose = serviceNowToIncident(sn({ ...base, state: "1", category: "facilities", impact: "" }), snSettings.mapping, null) as ExternalIncident;
    expect(loose).toMatchObject({ category: "service", impact: 3, groupCode: "AG-NETWORK" });
  });

  it("keeps the default for every part of the mapping a connection leaves out", () => {
    const s = ServiceNowSettingsSchema.parse({ mapping: { group: { "Service Desk": "AG-SD-L1" } } });
    expect(s.mapping.group).toEqual({ "service desk": "AG-SD-L1" });
    expect(s.mapping.status["7"]).toBe("closed");
    expect(s.mapping.impact["1"]).toBe(1);
    // A part given, even empty, replaces the default.
    expect(ServiceNowSettingsSchema.parse({ mapping: { status: {} } }).mapping.status).toEqual({});
  });

  it("matches mapping keys without regard to case or spaces", () => {
    const m = IncidentMappingSchema.parse({ status: { " In Progress ": "in_progress" } });
    expect(m.status["in progress"]).toBe("in_progress");
  });
});

describe("Jira Service Management mapping", () => {
  const settings = JiraSettingsSchema.parse({ groupField: "customfield_10010" });
  const issue = (fields: Record<string, unknown>) => ({ id: "20101", key: "ITSM-102", fields });

  it("maps status, impact and urgency options, ADF text and Jira offsets", () => {
    const r = jiraToIncident(
      issue({
        summary: "VPN drops",
        description: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Line one" }] }] },
        status: { name: "Done" },
        created: "2027-03-01T10:00:00.000+0300",
        resolutiondate: "2027-03-01T12:00:00.000+0300",
        resolution: { name: "Workaround" },
        customfield_10004: { value: "Significant / Large" },
        customfield_10005: { value: "Medium" },
        customfield_10010: { name: "Network Operations" },
      }),
      settings,
      "https://jira.example/browse/ITSM-102",
    ) as ExternalIncident;
    expect(r).toMatchObject({ externalId: "20101", externalKey: "ITSM-102", status: "closed", impact: 1, urgency: 2, resolutionCode: "workaround", description: "Line one", groupCode: null });
    expect(r.openedAt).toEqual(new Date("2027-03-01T07:00:00Z"));
    expect(r.closedAt).toEqual(new Date("2027-03-01T09:00:00Z"));
  });

  it("fails a status the mapping lacks", () => {
    const r = jiraToIncident(issue({ status: { name: "Under review" }, created: "2027-03-01T10:00:00.000+0000" }), settings, null);
    expect(r).toMatchObject({ externalId: "ITSM-102", error: expect.stringContaining("Under review") });
  });
});
