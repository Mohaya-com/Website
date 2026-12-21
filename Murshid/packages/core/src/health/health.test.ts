import { describe, expect, it } from "vitest";
import { migrationProblem } from "./index";

describe("migrationProblem", () => {
  const expected = "20261221000004_deploy";

  it("accepts the expected migration", () => {
    expect(migrationProblem({ latest: expected, failed: 0 }, expected)).toBeNull();
  });

  it("accepts a database ahead of the build (a rolling upgrade has migrated it)", () => {
    expect(migrationProblem({ latest: "20270101000000_next", failed: 0 }, expected)).toBeNull();
  });

  it("refuses a database behind the build", () => {
    expect(migrationProblem({ latest: "20261221000003_load_indexes", failed: 0 }, expected)).toMatch(/behind/);
    expect(migrationProblem({ latest: null, failed: 0 }, expected)).toMatch(/has none/);
    expect(migrationProblem(undefined, expected)).toMatch(/behind/);
  });

  it("refuses a failed migration, even on a database that is ahead", () => {
    expect(migrationProblem({ latest: "20270101000000_next", failed: 1 }, expected)).toMatch(/failed/);
  });
});
