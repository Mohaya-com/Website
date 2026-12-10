/**
 * يطبع ملخص الاختبار الرجعي للإشارات من البيانات الحالية (المحفوظة في القاعدة في الوضع الحي):
 *   pnpm --filter @meyar/api backtest
 */
import { createContext } from '../bootstrap';
import { loadEnv } from '../env';
import { loadCache } from '../market/live/persist';
import { loadSignals } from '../services/signals';
import { trackView } from '../services/track';

const env = loadEnv();
const { ctx, dbh } = await createContext(env);
if (ctx.mode === 'live') await loadCache(ctx);
await loadSignals(ctx);
const t = trackView(ctx);
for (const p of t.periods) {
  console.log(`${p.label}: ${p.n} إشارة · الصدق ${p.hit === null ? '—' : p.hit.toFixed(1) + '%'} · عامل الربح ${p.pf?.toFixed(2) ?? '—'} · أكبر تراجع ${p.maxDD.toFixed(1)}% · الإشارات ${p.strategy.toFixed(1)}% مقابل الاحتفاظ ${p.buyHold.toFixed(1)}%`);
}
await dbh.close();
