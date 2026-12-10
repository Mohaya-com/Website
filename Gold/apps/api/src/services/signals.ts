/**
 * سجل الإشارات الحية: كل إشارة تصدر بعد تاريخ الإطلاق تُحفظ في القاعدة مرة واحدة ولا تُعدَّل بعدها،
 * إلا تعبئة نتيجة الخروج عند اكتمالها. سجل الأداء يعرض المحفوظ كما صدر، حتى لو تغيّر الحساب لاحقاً.
 */
import { and, eq, isNull } from 'drizzle-orm';
import type { RegimeKind } from '@meyar/core';
import type { Ctx } from '../context';
import { signals } from '../db/schema';
import { backtest, type BacktestSignal } from './model';

const recorded = new WeakMap<Ctx, Map<string, BacktestSignal>>();

type Row = typeof signals.$inferSelect;

function fromRow(r: Row): BacktestSignal {
  return {
    id: r.id,
    asset: r.asset as BacktestSignal['asset'],
    side: r.side as BacktestSignal['side'],
    kind: r.kind,
    title: r.title,
    issuedAt: r.issuedAt.toISOString(),
    price: r.price,
    stop: r.stop,
    target: r.target,
    score: r.score,
    regime: r.regime as RegimeKind,
    source: 'live',
    exitAt: r.exitAt ? r.exitAt.toISOString().slice(0, 10) : null,
    exitPrice: r.exitPrice,
    returnPct: r.returnPct,
    exitReason: (r.exitReason as BacktestSignal['exitReason']) ?? null,
  };
}

/** تحميل الإشارات المحفوظة إلى الذاكرة (عند الإقلاع). */
export async function loadSignals(ctx: Ctx): Promise<number> {
  const rows = await ctx.db.select().from(signals).where(eq(signals.source, 'live'));
  recorded.set(ctx, new Map(rows.map((r) => [r.id, fromRow(r)])));
  return rows.length;
}

/** يحفظ الإشارات الحية الجديدة ويكمل نتائج الخروج. يعيد الإشارات التي حُفظت لأول مرة. */
export async function syncSignals(ctx: Ctx): Promise<BacktestSignal[]> {
  if (!recorded.has(ctx)) await loadSignals(ctx);
  const map = recorded.get(ctx)!;
  const fresh: BacktestSignal[] = [];
  for (const s of backtest(ctx)) {
    if (s.source !== 'live') continue;
    const r = map.get(s.id);
    if (!r) {
      const ins = await ctx.db
        .insert(signals)
        .values({
          id: s.id,
          asset: s.asset,
          side: s.side,
          kind: s.kind,
          title: s.title,
          issuedAt: new Date(s.issuedAt),
          price: s.price,
          stop: s.stop,
          target: s.target,
          score: s.score,
          regime: s.regime,
          source: 'live',
          exitAt: s.exitAt ? new Date(s.exitAt + 'T21:00:00Z') : null,
          exitPrice: s.exitPrice ?? null,
          returnPct: s.returnPct ?? null,
          exitReason: s.exitReason ?? null,
        })
        .onConflictDoNothing()
        .returning({ id: signals.id });
      const copy = { ...s };
      map.set(s.id, copy);
      if (ins.length) fresh.push(copy);
    } else if (r.exitAt === null && s.exitAt) {
      // الخروج يُسجَّل مرة واحدة فقط
      await ctx.db
        .update(signals)
        .set({ exitAt: new Date(s.exitAt + 'T21:00:00Z'), exitPrice: s.exitPrice ?? null, returnPct: s.returnPct ?? null, exitReason: s.exitReason ?? null })
        .where(and(eq(signals.id, r.id), isNull(signals.exitAt)));
      Object.assign(r, { exitAt: s.exitAt, exitPrice: s.exitPrice ?? null, returnPct: s.returnPct ?? null, exitReason: s.exitReason ?? null });
    }
  }
  return fresh;
}

/** إشارات سجل الأداء: الاختبار الرجعي كما يُحسب، والحية كما حُفظت عند صدورها. */
export function trackSignals(ctx: Ctx): BacktestSignal[] {
  const bt = backtest(ctx);
  const map = recorded.get(ctx);
  if (!map?.size) return bt;
  const out = bt.filter((s) => s.source === 'backtest' || !map.has(s.id));
  return [...out, ...map.values()].sort((a, b) => a.issuedAt.localeCompare(b.issuedAt));
}
