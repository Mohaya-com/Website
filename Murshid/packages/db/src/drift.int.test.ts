import { describe, expect, it } from "vitest";
import { pendingSchemaDiff } from "./migrate";

describe("schema drift", () => {
  it("has a migration for every change in schema.prisma", () => {
    expect(pendingSchemaDiff()).toBe("");
  }, 60_000);
});
