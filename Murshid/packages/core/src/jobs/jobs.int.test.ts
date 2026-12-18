import { db, withTenant } from "@murshid/db";
import { createTenant, uid } from "@murshid/db/testing";
import { describe, expect, it } from "vitest";
import { relayOutbox, retryDelaySeconds, verifyAllAuditChains } from "./index";

describe("relayOutbox", () => {
  it("publishes claimed events, completes them and schedules a retry for failures", async () => {
    // Drain anything left by earlier test files so this test owns the queue.
    await relayOutbox(async () => {}, { limit: 1000 });
    const t = await createTenant("relay");
    const ids = [uid(), uid(), uid()];
    await withTenant({ tenantId: t.id }, (tx) =>
      tx.outboxEvent.createMany({
        data: ids.map((id, n) => ({
          id,
          tenantId: t.id,
          type: n === 2 ? "test.fail" : "test.ok",
          payload: { n },
        })),
      }),
    );
    const seen: string[] = [];
    const result = await relayOutbox(async (m) => {
      seen.push(m.id);
      if (m.type === "test.fail") throw new Error("queue unavailable");
    });
    expect(result).toEqual({ claimed: 3, published: 2, failed: 1 });
    expect(new Set(seen)).toEqual(new Set(ids));
    const rows = await db("owner").outboxEvent.findMany({ where: { id: { in: ids } } });
    const failed = rows.find((r) => r.type === "test.fail")!;
    expect(failed.processedAt).toBeNull();
    expect(failed.lastError).toBe("queue unavailable");
    expect(failed.availableAt.getTime()).toBeGreaterThan(Date.now());
    expect(rows.filter((r) => r.processedAt !== null)).toHaveLength(2);
    // Nothing is due now: the failure waits for its retry delay.
    expect((await relayOutbox(async () => {})).claimed).toBe(0);
  });

  it("backs off exponentially up to an hour", () => {
    expect([1, 2, 3, 4].map(retryDelaySeconds)).toEqual([5, 10, 20, 40]);
    expect(retryDelaySeconds(30)).toBe(3600);
  });
});

describe("verifyAllAuditChains", () => {
  it("checks every active tenant", async () => {
    const t = await createTenant("chain");
    await withTenant({ tenantId: t.id }, (tx) =>
      tx.department.create({
        data: { id: uid(), tenantId: t.id, code: "IT", name: { ar: "تقنية", en: "IT" } },
      }),
    );
    const results = await verifyAllAuditChains();
    const mine = results.find((r) => r.tenantId === t.id);
    expect(mine).toMatchObject({ firstBrokenId: null });
    expect(mine!.checked).toBeGreaterThan(0);
    expect(results.every((r) => r.firstBrokenId === null)).toBe(true);
  });
});
