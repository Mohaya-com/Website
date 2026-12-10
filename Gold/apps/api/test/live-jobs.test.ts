import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app';
import { createContext } from '../src/bootstrap';
import { fixedClock } from '../src/clock';
import type { Ctx } from '../src/context';
import { loadEnv } from '../src/env';
import type { Fetcher } from '../src/market/live/fetch';
import { cotJob, intradayJob, JOBS, macroJob, metalsHistoryJob, runJob, spotJob, stocksJob } from '../src/market/live/jobs';
import { SourceError } from '../src/market/live/parse';
import { loadCache } from '../src/market/live/persist';
import { startScheduler } from '../src/market/live/scheduler';
import { MarketStore } from '../src/market/store';
import { emptySnapshot } from '../src/market/types';

const sample = (f: string) => readFileSync(new URL(`./samples/${f}`, import.meta.url), 'utf8');
const NOW = '2026-12-10T10:16:00Z';

/** يجيب من العينات المسجلة حسب العنوان، ويمكن تعطيل مضيف بعينه. */
function fakeFetcher(down: (url: string) => boolean = () => false): Fetcher & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    async text(url) {
      calls.push(url);
      if (down(url)) throw new SourceError(`${new URL(url).host}: HTTP 503`);
      if (url.includes('scanner.tradingview.com/global')) return sample('tv-global.json');
      if (url.includes('scanner.tradingview.com/ksa')) return sample('tv-ksa.json');
      if (url.includes('scanner.tradingview.com/america')) return sample('tv-america.json');
      if (url.includes('api.nasdaq.com')) return sample('nasdaq-gld.json');
      if (url.includes('finance.yahoo.com') && /GC%3DF|SI%3DF/.test(url)) return sample('yahoo-gc-5m.json');
      if (url.includes('finance.yahoo.com')) return sample('yahoo-1120-1d.json');
      if (url.includes('fredgraph.csv')) {
        const id = new URL(url).searchParams.get('id');
        if (id === 'DFEDTARL') return sample('fred-dfedtarl.csv');
        if (id === 'DFEDTARU') return sample('fred-dfedtaru.csv');
        if (id === 'FEDTARMD') return sample('fred-fedtarmd.csv');
        return sample('fred-dgs10.csv').replace('DGS10', id!);
      }
      if (url.includes('publicreporting.cftc.gov')) return sample('cftc-gold.json');
      if (url.includes('federalreserve.gov')) return sample('fomc-calendar.html');
      if (url.includes('bls.gov')) return sample('bls-cpi.html');
      throw new Error('عنوان غير متوقع في الاختبار: ' + url);
    },
  };
}

async function liveCtx() {
  const env = loadEnv({ DATA_MODE: 'live', PGLITE_DIR: 'memory', WEB_DIST: '/nonexistent', DISABLE_SCHEDULER: 'true', DATABASE_URL: '' });
  delete (env as { DATABASE_URL?: string }).DATABASE_URL;
  return createContext(env, { clock: fixedClock(NOW) });
}

let ctx: Ctx;
let close: () => Promise<void>;
beforeAll(async () => {
  const c = await liveCtx();
  ctx = c.ctx;
  close = () => c.dbh.close();
  const f = fakeFetcher();
  for (const job of JOBS) expect(await runJob(ctx, f, job), job.key).toEqual({ ok: true });
});
afterAll(async () => close());

describe('المصادر الحية (بعينات مسجلة)', () => {
  it('السعر الفوري والإغلاق السابق من TradingView', () => {
    const tv = JSON.parse(sample('tv-global.json')).data.find((r: { s: string }) => r.s === 'TVC:GOLD').d;
    const g = ctx.store.get().spot.gold!;
    expect(g.price).toBe(tv[0]);
    expect(g.at).toBe(tv[2] * 1000);
    expect((g.price / g.prevClose! - 1) * 100).toBeCloseTo(tv[1], 3);
    expect(ctx.store.get().spot.silver!.price).toBeGreaterThan(10);
  });

  it('الأسعار اللحظية لآخر يوم تُستكمل من العقود الآجلة بعد المعايرة', () => {
    const ticks = ctx.store.get().ticks.gold;
    expect(ticks.length).toBeGreaterThan(20);
    for (let i = 1; i < ticks.length; i++) expect(ticks[i]!.at).toBeGreaterThan(ticks[i - 1]!.at);
    const spot = ctx.store.get().spot.gold!;
    expect(ticks[ticks.length - 1]!.at).toBe(spot.at);
    // كل النقاط المستكملة قريبة من السعر الفوري بعد المعايرة (لا فرق العقد الآجل)
    for (const t of ticks) expect(Math.abs(t.price / spot.price - 1)).toBeLessThan(0.05);
  });

  it('الشموع اليومية من GLD بسعر الأونصة، وآخر إغلاق يطابق الإغلاق السابق للسعر الفوري', () => {
    const d = ctx.store.get().daily.gold;
    expect(d.length).toBeGreaterThan(5);
    expect(d[d.length - 1]!.close).toBeCloseTo(ctx.store.get().spot.gold!.prevClose!, 1);
    for (const b of d) expect(b.high).toBeGreaterThanOrEqual(b.low);
  });

  it('الأسهم والمؤشر من ماسح TradingView', () => {
    const s = ctx.store.get();
    expect(s.stocks['1120']).toMatchObject({ id: '1120' });
    expect(s.stocks['1120']!.last).toBeGreaterThan(0);
    expect(s.stocks['1120']!.avgValue).toBeGreaterThan(1e6);
    expect(s.stocks['JPM']!.rsi).toBeGreaterThan(0);
    expect(s.stocks['BRK.B']).toBeDefined();
    expect(s.indices.tasi!.last).toBeGreaterThan(1000);
    expect(s.indices.tasi!.asOf).toBeGreaterThan(0);
  });

  it('الاقتصاد الكلي والفائدة والتوقعات والمضاربين والاجتماعات', () => {
    const s = ctx.store.get();
    expect(s.macro.us10y.length).toBeGreaterThan(5);
    expect(s.macro.fedTarget.length).toBeGreaterThan(1);
    expect(s.macro.fedProjection).toMatchObject({ year: 2027 });
    expect(s.cot.length).toBeGreaterThan(1);
    expect(s.fomc.some((m) => m.decision === '2027-01-27')).toBe(true);
    for (const id of ctx.cfg.universe.sensitivityRows) expect(s.stockCloses[id]!.length, id).toBeGreaterThan(10);
  });

  it('حالة كل المصادر صحيحة بوقت آخر بيانات', () => {
    const src = ctx.store.get().sources;
    for (const k of ['spot', 'ticks', 'metalsHistory', 'saStocks', 'usStocks', 'stockHistory', 'macro', 'cot', 'fomc', 'bls', 'config']) {
      expect(src[k], k).toMatchObject({ ok: true });
      expect(src[k]!.asOf, k).toBeGreaterThan(0);
    }
  });

  it('شاشات التطبيق تعمل بالبيانات الحية وتنسبها لمصادرها', async () => {
    const app = await buildApp(ctx);
    try {
      for (const url of ['/api/live', '/api/home', '/api/history?metal=gold&tf=day', '/api/history?metal=silver&tf=year', '/api/events', '/api/forecast', '/api/stocks', '/api/opportunities', '/api/portfolio', '/api/assistant', '/api/widgets', '/api/track-record']) {
        const r = await app.inject({ method: 'GET', url });
        expect(r.statusCode, `${url}: ${r.body.slice(0, 200)}`).toBe(200);
        const body = r.json();
        if (body.meta) {
          expect(body.meta.mode, url).toBe('live');
          expect(body.meta.sources.map((x: { key: string }) => x.key), url).not.toContain('fixture');
        }
      }
      const live = (await app.inject({ method: 'GET', url: '/api/live' })).json();
      expect(live.source.name).toContain('TradingView');
      expect(live.gold.changePct).toBeCloseTo(JSON.parse(sample('tv-global.json')).data[0].d[1], 3);
    } finally {
      await app.close();
    }
  });
});

describe('الوضع الحي لا يعرض أرقام العينة كحقائق', () => {
  it('مواعيد التضخم من BLS بلا توقعات مختلقة، والاجتماعات من الموقع الرسمي', async () => {
    const app = await buildApp(ctx);
    try {
      const ev = (await app.inject({ method: 'GET', url: '/api/events' })).json();
      const cpi = ev.upcoming.find((e: { id: string }) => e.id === 'cpi-2026-12-10');
      expect(cpi.when).toBe('الخميس · 16:30');
      expect(cpi.rows.slice(0, 2)).toEqual([
        { k: 'المؤشر العام · شهري (المتوقع)', v: 'غير متاح' },
        { k: 'الأساسي · شهري (المتوقع)', v: 'غير متاح' },
      ]);
      expect(ctx.store.get().cpiReleases.some((r) => r.date === '2027-01-13' && r.refMonth === '2026-12')).toBe(true);
      const w = (await app.inject({ method: 'GET', url: '/api/widgets' })).json();
      expect(w.event).toMatchObject({ id: 'cpi-2026-12-10', expected: [], primary: null });
      const opp = (await app.inject({ method: 'GET', url: '/api/opportunities' })).json();
      expect(opp.radar).toBeNull();
      // معنويات البنوك المركزية والصناديق يدوية: لا تظهر حتى تُضاف من تقرير حقيقي
      expect(opp.sentiment.items.map((i: { id: string }) => i.id)).toEqual(['speculators']);
      const st = (await app.inject({ method: 'GET', url: '/api/stocks' })).json();
      expect(st.corporate.some((r: { kind: string }) => r.kind === 'dividend')).toBe(false);
    } finally {
      await app.close();
    }
  });

  it('المحفظة الحقيقية تبدأ فارغة، والتجريبية بالنقد الافتراضي فقط', async () => {
    const app = await buildApp(ctx);
    try {
      const h = { 'x-device-id': 'live-device-0001' };
      const real = (await app.inject({ method: 'GET', url: '/api/portfolio?mode=real', headers: h })).json();
      expect(real.holdings).toEqual([]);
      const paper = (await app.inject({ method: 'GET', url: '/api/portfolio?mode=paper', headers: h })).json();
      expect(paper.holdings.map((x: { key: string; qty: number }) => [x.key, x.qty])).toEqual([['cash', ctx.cfg.app.paper.virtualCapital]]);
    } finally {
      await app.close();
    }
  });
});

describe('الأعطال', () => {
  it('تعطل FRED: تبقى آخر بيانات معروفة ويُعلَّم المصدر متعطلاً بوقت آخر نجاح', async () => {
    const before = ctx.store.get().macro.us10y;
    const asOf = ctx.store.get().sources.macro!.asOf;
    const r = await runJob(ctx, fakeFetcher((u) => u.includes('fred')), macroJob);
    expect(r.ok).toBe(false);
    expect(ctx.store.get().macro.us10y).toBe(before);
    expect(ctx.store.get().sources.macro).toMatchObject({ ok: false, asOf });
    expect(ctx.store.get().sources.cot!.ok).toBe(true);
    await runJob(ctx, fakeFetcher(), macroJob);
    expect(ctx.store.get().sources.macro!.ok).toBe(true);
  });

  it('تعطل السوق السعودي فقط لا يمس الأمريكي', async () => {
    const r = await runJob(ctx, fakeFetcher((u) => u.includes('/ksa/')), stocksJob);
    expect(r.ok).toBe(false);
    expect(ctx.store.get().sources.saStocks!.ok).toBe(false);
    expect(ctx.store.get().sources.usStocks!.ok).toBe(true);
    await runJob(ctx, fakeFetcher(), stocksJob);
    expect(ctx.store.get().sources.saStocks!.ok).toBe(true);
  });

  it('تعطل السعر الفوري يُعلّم مصدري السعر واللحظي، ولا تُبث أسعار جديدة', async () => {
    let ticks = 0;
    const off = ctx.store.onTick(() => ticks++);
    const r = await runJob(ctx, fakeFetcher((u) => u.includes('tradingview')), spotJob);
    off();
    expect(r.ok).toBe(false);
    expect(ticks).toBe(0);
    expect(ctx.store.get().sources.spot!.ok).toBe(false);
    expect(ctx.store.get().sources.ticks!.ok).toBe(false);
    await runJob(ctx, fakeFetcher(), spotJob);
    expect(ctx.store.get().sources.spot!.ok).toBe(true);
  });

  it('السعر نفسه بالوقت نفسه لا يُبث مرة أخرى', async () => {
    let ticks = 0;
    const off = ctx.store.onTick(() => ticks++);
    await runJob(ctx, fakeFetcher(), spotJob);
    off();
    expect(ticks).toBe(0);
  });

  it('الشموع اليومية تنتظر السعر الفوري للمعايرة', async () => {
    const c = await liveCtx();
    try {
      const r = await runJob(c.ctx, fakeFetcher(), metalsHistoryJob);
      expect(r.ok).toBe(false);
      expect(c.ctx.store.get().sources.metalsHistory!.ok).toBe(false);
    } finally {
      await c.dbh.close();
    }
  });
});

describe('الحفظ في القاعدة', () => {
  it('إعادة التشغيل تستعيد آخر البيانات من القاعدة قبل أي جلب', async () => {
    const fresh: Ctx = { ...ctx, store: new MarketStore(emptySnapshot('live')) };
    const n = await loadCache(fresh);
    expect(n.ticks).toBeGreaterThan(20);
    const a = ctx.store.get();
    const b = fresh.store.get();
    expect(b.ticks.gold.length).toBe(a.ticks.gold.length);
    expect(b.spot.gold!.price).toBe(a.spot.gold!.price);
    expect(b.daily.gold).toEqual(a.daily.gold);
    expect(b.macro.us10y).toEqual(a.macro.us10y);
    expect(b.macro.fedTarget).toEqual(a.macro.fedTarget);
    expect(b.macro.fedProjection).toEqual(a.macro.fedProjection);
    expect(b.cot).toEqual(a.cot);
    expect(b.stockCloses['1120']).toEqual(a.stockCloses['1120']);
    expect(b.sources.spot).toMatchObject({ ok: true, asOf: a.spot.gold!.at });
    // الإغلاق السابق يُشتق من الشموع المحفوظة حتى يصل أول سعر
    expect(b.spot.gold!.prevClose).toBe(a.daily.gold[a.daily.gold.length - 1]!.close);
  });

  it('الاستكمال لا يكرر نقاطاً موجودة', async () => {
    const before = ctx.store.get().ticks.gold.length;
    await runJob(ctx, fakeFetcher(), intradayJob);
    expect(ctx.store.get().ticks.gold.length).toBe(before);
  });
});

describe('الجدولة', () => {
  it('أول تشغيل: المستقلة معاً ثم التابعة للسعر الفوري، والإيقاف يلغي المؤقتات', async () => {
    const c = await liveCtx();
    try {
      const f = fakeFetcher();
      const logs: string[] = [];
      const s = startScheduler(c.ctx, { fetcher: f, log: { info: (m) => logs.push(m), warn: (m) => logs.push('W ' + m) } });
      await s.ready;
      s.stop();
      const firstNasdaq = f.calls.findIndex((u) => u.includes('nasdaq'));
      const firstSpot = f.calls.findIndex((u) => u.includes('/global/'));
      expect(firstSpot).toBeGreaterThanOrEqual(0);
      expect(firstNasdaq).toBeGreaterThan(firstSpot);
      expect(logs).toContain('اكتمل الجلب الأول من كل المصادر');
      expect(Object.values(c.ctx.store.get().sources).every((x) => x.ok)).toBe(true);
    } finally {
      await c.dbh.close();
    }
  });

  it('مهمة لا تعمل مرتين معاً', async () => {
    const c = await liveCtx();
    try {
      let resolve!: () => void;
      const gate = new Promise<void>((r) => (resolve = r));
      let runs = 0;
      const slow = { ...cotJob, key: 'slow', everyMs: () => 5, run: async () => { runs++; await gate; } };
      const s = startScheduler(c.ctx, { fetcher: fakeFetcher(), jobs: [slow] });
      await new Promise((r) => setTimeout(r, 40));
      resolve();
      await s.ready;
      s.stop();
      expect(runs).toBe(1);
    } finally {
      await c.dbh.close();
    }
  });
});
