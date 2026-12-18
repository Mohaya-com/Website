import { readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { EXPECTED_MIGRATION } from "./migrations";

describe("EXPECTED_MIGRATION", () => {
  it("names the newest migration directory", () => {
    const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../prisma/migrations");
    const latest = readdirSync(dir, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name)
      .sort()
      .at(-1);
    expect(EXPECTED_MIGRATION).toBe(latest);
  });
});
