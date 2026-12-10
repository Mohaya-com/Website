/** تهيئة السياق: الإعداد، القاعدة، الساعة، ومصدر البيانات حسب الوضع. */
import { configMtime, loadConfig, mergeDeep, type AppConfig } from './config';
import { fixedClock, systemClock, type Clock } from './clock';
import { openDb, type DbHandle } from './db';
import type { Env } from './env';
import { buildFixtureSnapshot, readFixtureOverlay } from './market/fixture';
import { MarketStore } from './market/store';
import { emptySnapshot } from './market/types';
import type { Ctx } from './context';
import { resolveVapid } from './services/push';

export async function createContext(env: Env, opts: { clock?: Clock } = {}): Promise<{ ctx: Ctx; dbh: DbHandle }> {
  let cfg = loadConfig(env.CONFIG_DIR);
  // وضع العينة: أرقام التصميم التي لا تصح كبيانات حقيقية (توقعات، معنويات، توزيعات، محفظة نموذجية) تأتي من طبقة العينة.
  if (env.DATA_MODE === 'fixture') cfg = mergeDeep<AppConfig>(cfg, readFixtureOverlay());
  const dbh = await openDb({ url: env.DATABASE_URL, pgliteDir: env.PGLITE_DIR, connectTimeoutMs: cfg.app.db.connectTimeoutSeconds * 1000 });
  let clock = opts.clock ?? systemClock;
  let store: MarketStore;
  if (env.DATA_MODE === 'fixture') {
    const { snapshot, now } = buildFixtureSnapshot(cfg);
    store = new MarketStore(snapshot);
    if (!opts.clock) clock = fixedClock(env.FIXTURE_NOW ?? now);
  } else {
    store = new MarketStore(emptySnapshot('live'));
    const asOf = configMtime(env.CONFIG_DIR);
    store.update((s) => {
      s.sources.config = { key: 'config', ok: true, asOf };
    });
  }
  const vapid = await resolveVapid(env, dbh.db);
  return { ctx: { cfg, env, clock, store, db: dbh.db, mode: env.DATA_MODE, vapid }, dbh };
}
