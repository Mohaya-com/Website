import { summarizeChecklist, type ChecklistState } from "@murshid/shared";
import { describe, expect, it } from "vitest";
import {
  assignAdvice,
  documentsAdvice,
  domainAdvice,
  frameworksAdvice,
  gapsAdvice,
  manualAdvice,
  subdomainsOf,
  teamsAdvice,
} from "./advice";
import type { Checklist, ChecklistControl, ChecklistDomain, DomainResponsibilityRow, FrameworkChoice, ProposedTask } from "./types";

const T = (en: string) => ({ ar: en, en });

function control(code: string, states: Record<string, ChecklistState>, parent?: string): ChecklistControl {
  return {
    id: `id-${code}`,
    code,
    title: T(`Control ${code}`),
    titleStatus: "pending",
    parent: parent ? { code: parent, title: T(`Subdomain ${parent}`), titleStatus: "pending" } : null,
    requirements: { total: 0, pending: 0 },
    items: Object.entries(states).map(([documentType, state]) => ({
      documentType,
      label: T(documentType),
      criteria: [],
      state,
      evidence: null,
      exemption: null,
      task: null,
    })),
  };
}

function domain(code: string, controls: ChecklistControl[], ownerId: string | null = null): ChecklistDomain {
  return {
    frameworkCode: "FW",
    domainCode: code,
    title: T(`Domain ${code}`),
    titleStatus: "pending",
    groupId: null,
    ownerId,
    controls,
    summary: summarizeChecklist(controls.flatMap((c) => c.items.map((i) => i.state))),
  };
}

function checklist(domains: ChecklistDomain[], stub = false): Checklist {
  const states = domains.flatMap((d) => d.controls.flatMap((c) => c.items.map((i) => i.state)));
  return {
    targetLevel: 3,
    frameworks: [{ code: "FW", name: T("Framework"), isStub: stub, summary: summarizeChecklist(states) }],
    domains,
    documentTypes: ["policy", "procedure"],
    summary: summarizeChecklist(states),
  };
}

const keys = (advice: Array<{ key: string }>) => advice.map((a) => a.key);

describe("setup recommendations", () => {
  it("points to a ready framework, the stubs and the version choice", () => {
    const choice = (code: string, isStub: boolean, selected = false): FrameworkChoice => ({
      code,
      version: "1.0",
      versionChosen: false,
      versions: [],
      name: T(code),
      issuer: T("Issuer"),
      description: null,
      isStub,
      domainCount: isStub ? 0 : 4,
      controlCount: isStub ? 0 : 35,
      selected,
    });
    const advice = frameworksAdvice([choice("ITGF", false), choice("CSF", true), choice("BCM", true)]);
    expect(keys(advice)).toEqual(["frameworksStartReady", "frameworksStubs", "frameworksVersions", "frameworksOnlyObliged"]);
    expect(advice[0]!.values).toMatchObject({ controls: 35 });
    expect(advice[1]!.values).toEqual({ count: 2 });
    expect(keys(frameworksAdvice([choice("ITGF", false), choice("CSF", true, true)]))).toContain("frameworksOnlyStubs");
  });

  it("flags domains without an owner and an owner of most domains", () => {
    const row = (code: string, ownerId: string | null, groupId: string | null = "g1"): DomainResponsibilityRow => ({
      frameworkCode: "FW",
      frameworkName: T("Framework"),
      domainCode: code,
      title: T(code),
      titleStatus: "pending",
      controlCount: 3,
      groupId,
      ownerId,
    });
    const people = { groups: [{ id: "g1", code: "TEAM", name: T("Team"), kind: "team", memberCount: 1 }], members: [{ id: "m1", name: "Huda", email: "h@x.example", jobTitle: null }] };
    const advice = teamsAdvice([row("3.1", "m1"), row("3.2", "m1"), row("3.3", null), row("3.4", "m1")], people);
    expect(keys(advice)).toEqual(["teamsMissingOwners", "teamsOwnerConcentrated", "teamsSeparation"]);
    expect(advice[1]!.values).toEqual({ name: "Huda", count: 3, total: 4 });
    expect(keys(teamsAdvice([row("3.1", "m1")], people))).toEqual(["teamsAllSet", "teamsSeparation"]);
    expect(keys(teamsAdvice([row("3.1", null, null)], { groups: [], members: [] }))).toEqual(["teamsNoTeams", "teamsMissingOwners", "teamsSeparation"]);
    expect(keys(teamsAdvice([], people))).toEqual(["teamsNoDomains"]);
  });

  it("names the most missing document and the least ready domain", () => {
    const list = checklist([
      domain("3.1", [control("3.1.1", { policy: "missing", procedure: "submitted" }), control("3.1.2", { policy: "missing", procedure: "missing" })]),
      domain("3.2", [control("3.2.1", { policy: "approved", procedure: "missing" })]),
    ]);
    const advice = documentsAdvice(list);
    expect(keys(advice)).toEqual(["documentsTopType", "documentsWeakestDomain", "documentsNameFiles", "documentsOneFilePerType"]);
    expect(advice[0]!.values).toMatchObject({ count: 2, type: { en: "Policy" } });
    expect(advice[1]!.values).toMatchObject({ domain: "3.1", percent: 25 });
    const done = checklist([domain("3.1", [control("3.1.1", { policy: "approved" })])]);
    expect(keys(documentsAdvice(done))).toEqual(["documentsAllHeld"]);
    expect(documentsAdvice(checklist([]))).toEqual([]);
  });

  it("counts the gaps, the reviews and the drafts", () => {
    const list = checklist([domain("3.1", [control("3.1.1", { policy: "missing", procedure: "submitted", standard: "draft" })])], true);
    const advice = gapsAdvice(list);
    expect(keys(advice)).toEqual(["gapsMissing", "gapsWeakestDomain", "gapsUnderReview", "gapsDrafts", "gapsStubs"]);
    expect(advice[0]!.values).toEqual({ missing: 1, controls: 1 });
  });

  it("warns when many documents are marked «does not apply»", () => {
    const list = checklist([domain("3.1", [control("3.1.1", { policy: "exempt", procedure: "missing", standard: "approved" })])]);
    const advice = manualAdvice(list);
    expect(keys(advice)).toEqual(["manualLinkNotCopy", "manualExemptReason", "manualManyExempt", "manualRestToTasks"]);
    expect(advice[2]!.values).toEqual({ count: 1, percent: 33 });
  });

  it("asks for a person on tasks that have none", () => {
    const task = (ownerId: string | null): ProposedTask => ({
      controlId: "c",
      controlCode: "3.1.1",
      controlTitle: T("Control"),
      frameworkCode: "FW",
      domainCode: "3.1",
      documentTypes: ["policy"],
      groupId: null,
      ownerId,
    });
    expect(keys(assignAdvice([task(null), task("m1")]))).toEqual(["assignNoOwner", "assignNoTeam", "assignWaves", "assignOneTask"]);
    expect(keys(assignAdvice([]))).toEqual(["assignNothing"]);
  });

  it("describes a domain and groups its controls by subdomain", () => {
    const d = domain("3.3", [
      control("3.3.1.1", { policy: "missing" }, "3.3.1"),
      control("3.3.1.2", { policy: "missing", procedure: "approved" }, "3.3.1"),
      control("3.3.2", { policy: "approved" }),
    ]);
    expect(keys(domainAdvice(d))).toEqual(["domainNeeds", "domainTopType", "domainNoOwner"]);
    const groups = subdomainsOf(d);
    expect(groups.map((g) => [g.parent?.code ?? null, g.controls.length, g.summary.percent])).toEqual([
      ["3.3.1", 2, 33],
      [null, 1, 100],
    ]);
    expect(keys(domainAdvice(domain("3.4", [control("3.4.1", { policy: "approved" })], "m1")))).toEqual(["domainReady"]);
  });
});
