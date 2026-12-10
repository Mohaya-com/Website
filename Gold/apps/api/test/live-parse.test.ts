import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  dailyCloses, fedProjectionFrom, parseBlsCpiSchedule, fedTargetPoints, fill, fundToOunce, parseCftc, parseFomcCalendar, parseFredCsv,
  parseNasdaqHistory, parseTvScan, parseYahooChart, SourceError,
} from '../src/market/live/parse';

const sample = (f: string) => readFileSync(new URL(`./samples/${f}`, import.meta.url), 'utf8');
const json = (f: string) => JSON.parse(sample(f));
const COLS = ['close', 'change', 'update_time', 'ATR', 'RSI', 'Perf.W', 'relative_volume_10d_calc', 'average_volume_10d_calc', 'SMA20', 'SMA50', 'dividends_yield_current'];

describe('محللات المصادر الحية (عينات مسجلة)', () => {
  it('TradingView: كل رمز بأعمدته، والقيم غير الرقمية null', () => {
    const g = parseTvScan(json('tv-global.json'), COLS);
    expect([...g.keys()]).toEqual(['TVC:GOLD', 'TVC:SILVER']);
    expect(g.get('TVC:GOLD')!.close).toBeGreaterThan(1000);
    expect(g.get('TVC:GOLD')!.update_time).toBeGreaterThan(1.7e9);
    const k = parseTvScan(json('tv-ksa.json'), COLS);
    expect(k.get('TADAWUL:1120')!.SMA50).toBeGreaterThan(0);
    expect(k.get('TADAWUL:TASI')!.dividends_yield_current).toBeNull();
    expect(parseTvScan({ data: [{ s: 'X', d: ['abc', null] }] }, ['close', 'change']).get('X')).toEqual({ close: null, change: null });
    expect(() => parseTvScan({ error: 'bad' }, COLS)).toThrow(SourceError);
  });

  it('Nasdaq: تواريخ ISO تصاعدية وأرقام بلا فواصل', () => {
    const bars = parseNasdaqHistory(json('nasdaq-gld.json'));
    expect(bars.length).toBeGreaterThan(5);
    expect(bars[0]!.date < bars[bars.length - 1]!.date).toBe(true);
    for (const b of bars) {
      expect(b.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(b.high).toBeGreaterThanOrEqual(b.low);
      expect(b.close).toBeGreaterThan(0);
    }
    expect(() => parseNasdaqHistory({ data: null })).toThrow(SourceError);
  });

  it('GLD إلى سعر الأونصة بنسبة الصندوق', () => {
    const out = fundToOunce([{ date: '2026-12-09', open: 340, high: 350, low: 330, close: 345 }], 0.092);
    expect(out[0]).toEqual({ date: '2026-12-09', open: 3695.65, high: 3804.35, low: 3586.96, close: 3750 });
  });

  it('FRED: يتخطى القيم المفقودة "."', () => {
    const v = parseFredCsv(sample('fred-dgs10.csv'));
    expect(v[0]!.date).toBe('2026-11-20');
    expect(v.every((p) => Number.isFinite(p.value))).toBe(true);
    expect(parseFredCsv('observation_date,X\n2026-01-01,.\n2026-01-02,4.5\n')).toEqual([{ date: '2026-01-02', value: 4.5 }]);
    expect(() => parseFredCsv('<html>error</html>')).toThrow(SourceError);
  });

  it('نطاق الفائدة: نقاط التغير فقط', () => {
    const lo = parseFredCsv(sample('fred-dfedtarl.csv'));
    const up = parseFredCsv(sample('fred-dfedtaru.csv'));
    const pts = fedTargetPoints(lo, up);
    expect(pts.length).toBeGreaterThan(1);
    expect(pts.length).toBeLessThan(lo.length / 10);
    for (let i = 1; i < pts.length; i++) expect(pts[i]!.upper !== pts[i - 1]!.upper || pts[i]!.lower !== pts[i - 1]!.lower).toBe(true);
    for (const p of pts) expect(Math.round((p.upper - p.lower) * 100)).toBe(25);
    expect(
      fedTargetPoints(
        [{ date: 'a', value: 1 }, { date: 'b', value: 1 }, { date: 'c', value: 1.25 }],
        [{ date: 'a', value: 1.25 }, { date: 'b', value: 1.25 }, { date: 'c', value: 1.5 }],
      ),
    ).toEqual([{ date: 'a', lower: 1, upper: 1.25 }, { date: 'c', lower: 1.25, upper: 1.5 }]);
  });

  it('توقعات الفيدرالي: نهاية العام القادم', () => {
    const v = parseFredCsv(sample('fred-fedtarmd.csv'));
    expect(fedProjectionFrom(v, Date.parse('2026-12-10'))).toEqual({ year: 2027, median: v.find((p) => p.date.startsWith('2027'))!.value });
    expect(fedProjectionFrom(v, Date.parse('2040-01-01'))!.year).toBe(Number(v[v.length - 1]!.date.slice(0, 4)));
    expect(fedProjectionFrom([], Date.now())).toBeNull();
  });

  it('CFTC: صافي المضاربين = الشراء − البيع، تصاعدياً', () => {
    const raw = json('cftc-gold.json') as Record<string, string>[];
    const v = parseCftc(raw);
    expect(v).toHaveLength(raw.length);
    expect(v[0]!.date < v[v.length - 1]!.date).toBe(true);
    const latest = raw[0]!;
    expect(v[v.length - 1]).toEqual({ date: latest.report_date_as_yyyy_mm_dd!.slice(0, 10), value: Number(latest.noncomm_positions_long_all) - Number(latest.noncomm_positions_short_all) });
  });

  it('تقويم الفيدرالي: يوما الاجتماع لكل سنة، والأشهر المتداخلة', () => {
    const m = parseFomcCalendar(sample('fomc-calendar.html'));
    expect(m.find((x) => x.decision === '2026-12-09')).toEqual({ start: '2026-12-08', decision: '2026-12-09' });
    expect(m.find((x) => x.start === '2027-01-26')).toEqual({ start: '2027-01-26', decision: '2027-01-27' });
    expect(m.filter((x) => x.decision.startsWith('2026'))).toHaveLength(8);
    expect(m.map((x) => x.decision)).toEqual([...m.map((x) => x.decision)].sort());
    const cross = parseFomcCalendar('<h4>2025 FOMC Meetings</h4><div class="fomc-meeting__month"><strong>Apr/May</strong></div><div class="fomc-meeting__date">30-1</div><div class="fomc-meeting__month"><strong>Dec/Jan</strong></div><div class="fomc-meeting__date">31-1*</div><div class="fomc-meeting__month"><strong>March</strong></div><div class="fomc-meeting__date">15 (unscheduled)</div>');
    expect(cross).toEqual([{ start: '2025-04-30', decision: '2025-05-01' }, { start: '2025-12-31', decision: '2026-01-01' }]);
    expect(() => parseFomcCalendar('<html></html>')).toThrow(SourceError);
  });

  it('BLS: تاريخ الصدور والشهر المرجعي لكل إصدار', () => {
    const r = parseBlsCpiSchedule(sample('bls-cpi.html'));
    expect(r).toContainEqual({ date: '2026-12-10', refMonth: '2026-11' });
    expect(r).toContainEqual({ date: '2027-05-12', refMonth: '2027-04' });
    expect(r.map((x) => x.date)).toEqual([...r.map((x) => x.date)].sort());
    expect(parseBlsCpiSchedule('<tr><td>September 2027</td><td>Sept. 14, 2027</td></tr>')).toEqual([{ date: '2027-09-14', refMonth: '2027-09' }]);
    expect(() => parseBlsCpiSchedule('<html></html>')).toThrow(SourceError);
  });

  it('Yahoo: نقاط بلا فراغات، وإغلاق يومي بتاريخ السوق', () => {
    const intraday = parseYahooChart(json('yahoo-gc-5m.json'));
    expect(intraday.points.length).toBeGreaterThan(10);
    expect(intraday.last).toBeGreaterThan(1000);
    const d = parseYahooChart(json('yahoo-1120-1d.json'));
    const closes = dailyCloses(d.points, d.gmtoffset);
    expect(closes.length).toBeGreaterThan(10);
    expect(new Set(closes.map((c) => c.date)).size).toBe(closes.length);
    expect(dailyCloses([{ t: Date.parse('2026-12-09T22:30:00Z'), close: 5 }], 3 * 3600)).toEqual([{ date: '2026-12-10', value: 5 }]);
    expect(() => parseYahooChart({ chart: { result: null } })).toThrow(SourceError);
  });

  it('قوالب العناوين', () => {
    expect(fill('https://x/{symbol}?r={range}', { symbol: 'GC=F', range: '1d' })).toBe('https://x/GC%3DF?r=1d');
    expect(fill('{a}{b}', { a: 1 })).toBe('1{b}');
  });
});
