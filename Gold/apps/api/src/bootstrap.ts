/** تهيئة السياق: الإعداد، القاعدة، الساعة، ومصدر البيانات حسب الوضع. */
import { loadConfig } from './config';
import { fixedClock, systemClock, type Clock } from './clock';
import { openDb, type DbHandle } from './db';
import type { Env } from './env';
import { buildFixtureSnapshot } from './market/fixture';
import { MarketStore } from './market/store';
import { emptySnapshot } from './market/types';
import type { Ctx } from './context';

export async function createContext(env: Env, opts: { clock?: Clock } = {}): Promise<{ ctx: Ctx; dbh: DbHandle }> {
  const cfg = loadConfig(env.CONFIG_DIR);
  const dbh = await openDb({ url: env.DATABASE_URL, pgliteDir: env.PGLITE_DIR });
  let clock = opts.clock ?? systemClock;
  let store: MarketStore;
  if (env.DATA_MODE === 'fixture') {
    const { snapshot, now } = buildFixtureSnapshot(cfg);
    store = new MarketStore(snapshot);
    if (!opts.clock) clock = fixedClock(env.FIXTURE_NOW ?? now);
  } else {
    store = new MarketStore(emptySnapshot('live'));
  }
  return { ctx: { cfg, env, clock, store, db: dbh.db, mode: env.DATA_MODE }, dbh };
}
