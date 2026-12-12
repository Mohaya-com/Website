import { describe, expect, it } from "vitest";
import { as, expectPgError, IDS, scenario, type Q } from "./helpers";

const R12 = { id: IDS.resident12 };
const R27 = { id: IDS.resident27 };
const d = async <T>(p: Promise<unknown>) => ((await p) as { rows: { d: T }[] }).rows[0]!.d;

async function notify(raw: Q, who: string, key: string, event = "visitor_arrived", link: string | null = "/resident/visitors") {
  return (await raw("select app.notify($1, $2, $3::public.notification_event, $4::jsonb, $5, $6) id",
    [IDS.compound, who, event, JSON.stringify({ name: "Test" }), link, key])).rows[0].id as string | null;
}
const subscribe = (raw: Q, who: string, n: number) =>
  raw("insert into public.push_subscriptions (profile_id, endpoint, p256dh, auth_secret) values ($1, $2, 'k', 'a')", [who, `https://push.example.invalid/${n}`]);

describe("notification center", () => {
  it("lists only own notifications with unread count, paging and mark-read", async () => {
    await scenario(async (step, raw) => {
      await raw("delete from public.notifications");
      for (let i = 0; i < 3; i++) await notify(raw, IDS.resident12, `t:${i}`);
      await notify(raw, IDS.resident27, "t:other");
      await raw("update public.notifications set created_at = now() - make_interval(mins => (substr(dedupe_key, 3, 1))::int) where dedupe_key ~ '^t:[0-9]$'");

      const page = await d<{ items: { id: string; created_at: string }[]; unread: number }>(step(R12, (q) => q("select public.my_notifications(2, null) d")));
      expect(page.items).toHaveLength(2);
      expect(page.unread).toBe(3);
      const next = await d<{ items: unknown[] }>(step(R12, (q) => q("select public.my_notifications(2, $1) d", [page.items[1]!.created_at])));
      expect(next.items).toHaveLength(1);
      expect(await d<number>(step(R27, (q) => q("select public.unread_notification_count() d")))).toBe(1);

      await step(R12, (q) => q("select public.mark_notifications_read(array[$1]::uuid[])", [page.items[0]!.id]));
      expect(await d<number>(step(R12, (q) => q("select public.unread_notification_count() d")))).toBe(2);
      // another user's ids are ignored
      await step(R27, (q) => q("select public.mark_notifications_read(array[$1]::uuid[])", [page.items[1]!.id]));
      expect(await d<number>(step(R12, (q) => q("select public.unread_notification_count() d")))).toBe(2);
    });
    await as("anon", (q) => expectPgError(q("select public.my_notifications()"), /permission denied/));
  });

  it("rejects external and protocol-relative links", async () => {
    await scenario((_step, raw) => expectPgError(notify(raw, IDS.resident12, "l:1", "visitor_arrived", "https://evil.example"), /check constraint/));
    await scenario((_step, raw) => expectPgError(notify(raw, IDS.resident12, "l:2", "visitor_arrived", "//evilhost"), /notifications_link_in_app/));
  });

  it("push subscriptions: save, delete only own", async () => {
    await scenario(async (step, raw) => {
      await step(R12, (q) => q("select public.save_push_subscription('https://push.example.invalid/x', 'k', 'a', 'UA')"));
      await step(R27, (q) => q("select public.delete_push_subscription('https://push.example.invalid/x')"));
      expect((await raw("select count(*)::int n from public.push_subscriptions where endpoint = 'https://push.example.invalid/x'")).rows[0].n).toBe(1);
      await step(R12, (q) => q("select public.delete_push_subscription('https://push.example.invalid/x')"));
      expect((await raw("select count(*)::int n from public.push_subscriptions where endpoint = 'https://push.example.invalid/x'")).rows[0].n).toBe(0);
    });
  });
});

describe("push outbox", () => {
  it("is service-role only", async () => {
    await expectPgError(as(R12, (q) => q("select public.claim_push_batch(10)")), /permission denied/);
    await expectPgError(as("anon", (q) => q("select public.complete_push_batch('[]')")), /permission denied/);
    await expectPgError(as(R12, (q) => q("select * from public.notification_outbox")), /permission denied/);
    await expectPgError(as(R12, (q) => q("select public.push_config()")), /permission denied/);
    await expectPgError(as("anon", (q) => q("select public.push_config()")), /permission denied/);
    await expectPgError(as(R12, (q) => q("select public.store_vapid_keys('a', 'b')")), /permission denied/);
    await scenario(async (step) => {
      await step("service", (q) => q("select public.store_vapid_keys('pub-test', 'priv-test')"));
      expect(await d<string>(step(R12, (q) => q("select public.push_public_key() d")))).toBe("pub-test");
      // first writer wins; the dispatch secret was generated inside the database
      await step("service", (q) => q("select public.store_vapid_keys('other', 'other')"));
      const cfg = await d<Record<string, string>>(step("service", (q) => q("select public.push_config() d")));
      expect(cfg.vapid_public_key).toBe("pub-test");
      expect(cfg.push_dispatch_secret).toMatch(/^[0-9a-f]{64}$/);
    });
  });

  it("claims with subscriptions, skips users without any, and records results with backoff", async () => {
    await scenario(async (step, raw) => {
      await raw("delete from public.notification_outbox");
      await raw("delete from public.push_subscriptions");
      await subscribe(raw, IDS.resident12, 1);
      await subscribe(raw, IDS.resident12, 2);
      const a = await notify(raw, IDS.resident12, "p:a", "maintenance_completed", "/resident/requests/x");
      await notify(raw, IDS.resident27, "p:b");

      const batch = await d<{ id: string; event: string; lang: string; link: string; attempts: number; subscriptions: { endpoint: string }[] }[]>(
        step("service", (q) => q("select public.claim_push_batch(10) d")));
      expect(batch).toHaveLength(1);
      expect(batch[0]).toMatchObject({ event: "maintenance_completed", link: "/resident/requests/x", attempts: 1 });
      expect(batch[0]!.subscriptions).toHaveLength(2);
      expect(JSON.stringify(batch)).not.toMatch(/Test/); // no params (names) leave the database
      const skipped = (await raw("select o.status from public.notification_outbox o join public.notifications n on n.id = o.notification_id where n.dedupe_key = 'p:b'")).rows[0];
      expect(skipped.status).toBe("skipped");
      // leased: not claimed twice
      expect(await d<unknown[]>(step("service", (q) => q("select public.claim_push_batch(10) d")))).toHaveLength(0);

      const oid = batch[0]!.id;
      await step("service", (q) => q("select public.complete_push_batch($1::jsonb)", [JSON.stringify([
        { id: oid, ok: false, error: "HTTP 500", gone: ["https://push.example.invalid/2"], delivered: [] }])]));
      const row = (await raw("select status, attempts, last_error, next_attempt_at > now() later from public.notification_outbox where id = $1", [oid])).rows[0];
      expect(row).toMatchObject({ status: "pending", attempts: 1, last_error: "HTTP 500", later: true });
      expect((await raw("select count(*)::int n from public.push_subscriptions where profile_id = $1", [IDS.resident12])).rows[0].n).toBe(1);

      await raw("update public.notification_outbox set next_attempt_at = now() - interval '1 second' where id = $1", [oid]);
      const again = await d<{ attempts: number }[]>(step("service", (q) => q("select public.claim_push_batch(10) d")));
      expect(again[0]!.attempts).toBe(2);
      await step("service", (q) => q("select public.complete_push_batch($1::jsonb)", [JSON.stringify([
        { id: oid, ok: true, gone: [], delivered: ["https://push.example.invalid/1"] }])]));
      const done = (await raw("select status, sent_at is not null sent from public.notification_outbox where id = $1", [oid])).rows[0];
      expect(done).toEqual({ status: "sent", sent: true });
      expect((await raw("select last_success_at is not null ok from public.push_subscriptions where endpoint = 'https://push.example.invalid/1'")).rows[0].ok).toBe(true);
      expect(a).toBeTruthy();
    });
  });

  it("fails permanently after 5 attempts", async () => {
    await scenario(async (step, raw) => {
      await raw("delete from public.notification_outbox");
      await subscribe(raw, IDS.resident27, 9);
      await notify(raw, IDS.resident27, "p:f");
      const oid = (await raw("select id from public.notification_outbox")).rows[0].id;
      await raw("update public.notification_outbox set attempts = 4 where id = $1", [oid]);
      await step("service", (q) => q("select public.claim_push_batch(10) d"));
      await step("service", (q) => q("select public.complete_push_batch($1::jsonb)", [JSON.stringify([{ id: oid, ok: false, error: "timeout", gone: [], delivered: [] }])]));
      expect((await raw("select status from public.notification_outbox where id = $1", [oid])).rows[0].status).toBe("failed");
    });
  });
});
