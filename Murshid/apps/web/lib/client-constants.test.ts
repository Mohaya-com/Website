import { ASSIGNMENT_COMPONENTS, OVERRIDABLE_EXCLUSIONS } from "@murshid/core/assignment";
import { describe, expect, it } from "vitest";
import { OVERRIDABLE, SCORE_COMPONENTS } from "../components/tasks/labels";

// Client components can't import @murshid/core (it would bundle the database client), so they
// carry copies of a few engine constants. This keeps the copies honest.
describe("client copies of engine constants", () => {
  it("match the assignment engine", () => {
    expect([...SCORE_COMPONENTS]).toEqual([...ASSIGNMENT_COMPONENTS]);
    expect([...OVERRIDABLE]).toEqual([...OVERRIDABLE_EXCLUSIONS]);
  });
});
