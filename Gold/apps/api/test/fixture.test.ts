import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config';
import { loadEnv } from '../src/env';
import { buildFixtureSnapshot, readFixture } from '../src/market/fixture';

const cfg = loadConfig(loadEnv().CONFIG_DIR);

describe('عينة البيانات التوضيحية', () => {
  const file = readFixture();
  const { snapshot: s, now } = buildFixtureSnapshot(cfg, file);
  it('حتمية: البناء مرتين يعطي النتيجة نفسها', () => {
    expect(JSON.stringify(buildFixtureSnapshot(cfg, file).snapshot)).toBe(JSON.stringify(s));
  });
  it('تمر بأرقام التصميم: السعر الحالي وآخر أسبوع', () => {
    expect(s.spot.gold!.price).toBe(3724);
    expect(s.spot.silver!.price).toBe(45.06);
    const closes = s.daily.gold.slice(-5).map((b) => b.close);
    // 4 ديسمبر جمعة، و5–6 عطلة نهاية أسبوع
    expect(closes).toEqual([3667, 3712, 3757, 3786, 3724]);
    const tick = s.ticks.gold.find((t) => t.at === Date.parse('2026-12-09T19:00:00Z'));
    expect(tick?.price).toBe(3752);
  });
  it('تاريخ كافٍ للنماذج', () => {
    expect(s.daily.gold.length).toBeGreaterThan(700);
    expect(s.ticks.gold.at(-1)!.at).toBe(now);
    expect(s.macro.dollar.length).toBeGreaterThan(700);
    for (const b of s.daily.gold) {
      expect(b.high).toBeGreaterThanOrEqual(Math.max(b.open ?? b.close, b.close) - 1e-9);
      expect(b.low).toBeLessThanOrEqual(Math.min(b.open ?? b.close, b.close) + 1e-9);
    }
    expect(Object.keys(s.stockCloses).sort()).toEqual([...cfg.universe.sensitivityRows].sort());
  });
});
