import { afterAll, describe, expect, it } from "vitest";
import { db, disconnectAll } from "./client";
import { pendingSchemaDiff, SQL_ONLY_INDEXES } from "./migrate";

afterAll(() => disconnectAll());

describe("schema drift", () => {
  it("has a migration for every change in schema.prisma", () => {
    expect(pendingSchemaDiff()).toBe("");
  }, 60_000);

  it("has every index that the drift check leaves to hand-written SQL", async () => {
    const rows = await db("owner").$queryRaw<Array<{ indexname: string }>>`
      SELECT indexname FROM pg_indexes WHERE schemaname = 'app' AND indexname = ANY(${[...SQL_ONLY_INDEXES]})`;
    expect(rows.map((r) => r.indexname).sort()).toEqual([...SQL_ONLY_INDEXES].sort());
  });
});
