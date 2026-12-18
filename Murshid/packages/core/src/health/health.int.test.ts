import { afterAll, describe, expect, it } from "vitest";
import { closeRedis } from "../auth";
import { readiness } from "./index";

afterAll(() => closeRedis());

describe("readiness", () => {
  it("reports the database, applied migrations and Redis as healthy", async () => {
    const report = await readiness();
    expect(report.checks.database.status).toBe("ok");
    expect(report.checks.migrations).toMatchObject({ status: "ok" });
    expect(report.checks.redis.status).toBe("ok");
    expect(report.status).toBe("ok");
  });
});
