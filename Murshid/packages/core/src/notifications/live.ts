import { Redis } from "ioredis";
import { config } from "../config";
import { logger } from "../logger";

/**
 * Live notification updates (docs/ARCHITECTURE.md §15): the worker publishes on Redis after a
 * notification is committed; each web process holds one subscriber connection and fans the
 * messages out to its open Server-Sent Events streams.
 */

const CHANNEL_PREFIX = "murshid:live:";

interface LiveState {
  publisher?: Redis;
  subscriber?: Redis;
  listeners: Map<string, Set<(event: LiveEvent) => void>>;
}

const holder = globalThis as unknown as { __murshidLive?: LiveState };
const state: LiveState = (holder.__murshidLive ??= { listeners: new Map() });

export interface LiveEvent {
  kind: "notification";
  unread: number;
}

export async function publishLive(membershipId: string, event: LiveEvent): Promise<void> {
  state.publisher ??= new Redis(config().REDIS_URL, { maxRetriesPerRequest: 2, lazyConnect: false });
  await state.publisher.publish(CHANNEL_PREFIX + membershipId, JSON.stringify(event));
}

function ensureSubscriber(): Redis {
  if (state.subscriber) return state.subscriber;
  const sub = new Redis(config().REDIS_URL, { maxRetriesPerRequest: null, lazyConnect: false });
  sub.on("pmessage", (_pattern: string, channel: string, message: string) => {
    const membershipId = channel.slice(CHANNEL_PREFIX.length);
    const listeners = state.listeners.get(membershipId);
    if (!listeners?.size) return;
    let event: LiveEvent;
    try {
      event = JSON.parse(message) as LiveEvent;
    } catch {
      return;
    }
    for (const listener of listeners) listener(event);
  });
  sub.on("error", (err: Error) => logger().warn({ err: err.message }, "live subscriber error"));
  void sub.psubscribe(`${CHANNEL_PREFIX}*`);
  state.subscriber = sub;
  return sub;
}

/** Calls `listener` for each live event of this membership until the returned function is called. */
export function subscribeLive(membershipId: string, listener: (event: LiveEvent) => void): () => void {
  ensureSubscriber();
  let set = state.listeners.get(membershipId);
  if (!set) {
    set = new Set();
    state.listeners.set(membershipId, set);
  }
  set.add(listener);
  return () => {
    set.delete(listener);
    if (!set.size) state.listeners.delete(membershipId);
  };
}

export async function closeLive(): Promise<void> {
  await Promise.all([state.publisher?.quit(), state.subscriber?.quit()].map((p) => p?.catch(() => undefined)));
  state.publisher = undefined;
  state.subscriber = undefined;
}
