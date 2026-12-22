import { describe, expect, it } from "vitest";
import {
  checklistState,
  criteriaForDocument,
  documentTypeLabel,
  furthestStep,
  isGap,
  isHeld,
  requiredDocumentTypes,
  sortDocumentTypes,
  summarizeChecklist,
  type ChecklistCriterion,
} from "./setup";
import { parseTenantSettings } from "./tenant";

const criteria: ChecklistCriterion[] = [
  { id: "k0", level: 0, controlId: null, evidenceTypes: ["kpi-report"] },
  { id: "k2", level: 2, controlId: null, evidenceTypes: ["procedure"] },
  { id: "k3a", level: 3, controlId: null, evidenceTypes: ["policy", "procedure", "approval-record"] },
  { id: "k3b", level: 3, controlId: "c2", evidenceTypes: ["risk-register"] },
  { id: "k4", level: 4, controlId: null, evidenceTypes: ["audit-report"] },
];

describe("required documents", () => {
  it("collects the types of criteria from level 1 to the target that apply to the control", () => {
    expect(requiredDocumentTypes(criteria, "c1", 3)).toEqual(["policy", "procedure", "approval-record"]);
    expect(requiredDocumentTypes(criteria, "c2", 3)).toEqual(["policy", "procedure", "approval-record", "risk-register"]);
    expect(requiredDocumentTypes(criteria, "c1", 4)).toEqual(["policy", "procedure", "approval-record", "audit-report"]);
  });

  it("ignores level 0 and asks for nothing below level 1", () => {
    expect(requiredDocumentTypes(criteria, "c1", 0)).toEqual([]);
    expect(requiredDocumentTypes(criteria, "c1", 1)).toEqual([]);
  });

  it("links a document to the criteria it helps prove", () => {
    expect(criteriaForDocument(criteria, "c1", "procedure", 3)).toEqual(["k2", "k3a"]);
    expect(criteriaForDocument(criteria, "c1", "risk-register", 3)).toEqual([]);
    expect(criteriaForDocument(criteria, "c2", "risk-register", 3)).toEqual(["k3b"]);
  });

  it("sorts known types in catalogue order and others after them", () => {
    expect(sortDocumentTypes(["zeta-log", "procedure", "policy", "alpha-plan", "policy"])).toEqual([
      "policy",
      "procedure",
      "alpha-plan",
      "zeta-log",
    ]);
  });

  it("labels unknown types from their key", () => {
    expect(documentTypeLabel("policy")).toEqual({ ar: "سياسة", en: "Policy" });
    expect(documentTypeLabel("risk-register").en).toBe("Risk register");
  });
});

describe("checklist state", () => {
  it("prefers the best evidence status, then an exemption, then an open task", () => {
    expect(checklistState({ evidence: ["rejected", "submitted", "approved"], exempt: true, openTask: true })).toBe("approved");
    expect(checklistState({ evidence: ["draft", "submitted"], exempt: false, openTask: false })).toBe("submitted");
    expect(checklistState({ evidence: ["rejected", "expired"], exempt: true, openTask: true })).toBe("exempt");
    expect(checklistState({ evidence: ["rejected"], exempt: false, openTask: true })).toBe("assigned");
    expect(checklistState({ evidence: [], exempt: false, openTask: false })).toBe("missing");
  });

  it("counts held, exempt and gap items", () => {
    expect(isHeld("draft")).toBe(true);
    expect(isGap("assigned")).toBe(true);
    expect(isGap("exempt")).toBe(false);
    expect(summarizeChecklist(["approved", "submitted", "exempt", "assigned", "missing", "missing"])).toEqual({
      required: 6,
      held: 2,
      exempt: 1,
      assigned: 1,
      missing: 2,
      percent: 50,
    });
    expect(summarizeChecklist([]).percent).toBe(100);
  });
});

describe("setup settings", () => {
  it("treats tenants from before the wizard as set up", () => {
    const settings = parseTenantSettings({});
    expect(settings.setup.status).toBe("completed");
    expect(settings.setup.frameworks).toEqual([]);
    expect(settings.setup.reached).toBe("frameworks");
  });

  it("keeps the furthest step reached", () => {
    expect(furthestStep("gaps", "teams")).toBe("gaps");
    expect(furthestStep("teams", "assign")).toBe("assign");
  });
});
