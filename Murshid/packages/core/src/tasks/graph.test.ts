import { describe, expect, it } from "vitest";
import { blockingPrerequisites, topologicalOrder, wouldCreateCycle, type Edge } from "./graph";

// b waits for a, c waits for b.
const chain: Edge[] = [
  { taskId: "b", dependsOnId: "a" },
  { taskId: "c", dependsOnId: "b" },
];

describe("dependency cycles", () => {
  it("rejects self-dependency and edges that close a loop", () => {
    expect(wouldCreateCycle(chain, "a", "a")).toBe(true);
    expect(wouldCreateCycle(chain, "a", "c")).toBe(true);
    expect(wouldCreateCycle(chain, "a", "b")).toBe(true);
  });

  it("accepts edges that keep the graph acyclic", () => {
    expect(wouldCreateCycle(chain, "c", "a")).toBe(false);
    expect(wouldCreateCycle(chain, "d", "c")).toBe(false);
    expect(wouldCreateCycle([...chain, { taskId: "d", dependsOnId: "a" }], "c", "d")).toBe(false);
  });
});

describe("prerequisites", () => {
  it("blocks until every prerequisite is done or cancelled", () => {
    const pre = [
      { id: "a", status: "done" },
      { id: "b", status: "in_progress" },
      { id: "c", status: "cancelled" },
    ];
    expect(blockingPrerequisites(pre).map((p) => p.id)).toEqual(["b"]);
  });
});

describe("topological order", () => {
  it("puts prerequisites first and keeps input order otherwise", () => {
    expect(topologicalOrder(["c", "x", "b", "a"], chain)).toEqual(["x", "a", "b", "c"]);
  });

  it("ignores edges to tasks outside the list", () => {
    expect(topologicalOrder(["c", "b"], chain)).toEqual(["b", "c"]);
  });
});
