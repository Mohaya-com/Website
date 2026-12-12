import { describe, expect, it } from "vitest";
import { buildPayload, dispatch, safeEqual, type ClaimedPush } from "../../../supabase/functions/_shared/push";

const sub = (n: number) => ({ endpoint: `https://push.example.invalid/${n}`, p256dh: "k", auth: "a" });
const item = (o: Partial<ClaimedPush> = {}): ClaimedPush => ({ id: "o1", attempts: 1, event: "visitor_arrived", link: "/resident/visitors", lang: "ar", subscriptions: [sub(1)], ...o });

describe("push dispatch", () => {
  it("builds generic localized payloads without personal data", () => {
    expect(buildPayload({ event: "invitation_approval_requested", link: "/resident/visitors", lang: "en" }))
      .toEqual({ title: "Mohaya", body: "You have a visitor update.", link: "/resident/visitors", tag: "visitor" });
    const ar = buildPayload({ event: "maintenance_completed", link: null, lang: "ar" });
    expect(ar.title).toBe("المحيا");
    expect(ar.link).toBe("/");
  });

  it("rejects external or malformed links", () => {
    expect(buildPayload({ event: "delivery_entered", link: "https://evil.example", lang: "en" }).link).toBe("/");
    expect(buildPayload({ event: "delivery_entered", link: "//evil.example", lang: "en" }).link).toBe("/");
  });

  it("marks delivered, removes gone endpoints and retries on errors", async () => {
    const status: Record<string, number> = { [sub(1).endpoint]: 201, [sub(2).endpoint]: 410, [sub(3).endpoint]: 500 };
    const sentPayloads: string[] = [];
    const res = await dispatch(
      [item({ id: "a", subscriptions: [sub(1), sub(2)] }), item({ id: "b", subscriptions: [sub(3)] }), item({ id: "c", subscriptions: [sub(2)] })],
      async (s, p) => { sentPayloads.push(p); return status[s.endpoint]!; },
    );
    expect(res[0]).toMatchObject({ id: "a", ok: true, delivered: [sub(1).endpoint], gone: [sub(2).endpoint] });
    expect(res[1]).toMatchObject({ id: "b", ok: false, error: "HTTP 500" });
    expect(res[2]).toMatchObject({ id: "c", ok: true, gone: [sub(2).endpoint], delivered: [] });
    for (const p of sentPayloads) expect(Object.keys(JSON.parse(p)).sort()).toEqual(["body", "link", "tag", "title"]);
  });

  it("treats a thrown send as a retryable failure", async () => {
    const [r] = await dispatch([item()], async () => { throw new Error("network down"); });
    expect(r).toMatchObject({ ok: false, error: "network down" });
  });

  it("compares secrets safely", () => {
    expect(safeEqual("abc", "abc")).toBe(true);
    expect(safeEqual("abc", "abd")).toBe(false);
    expect(safeEqual("abc", "ab")).toBe(false);
  });
});
