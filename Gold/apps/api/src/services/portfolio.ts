/**
 * المحفظة الحقيقية والتجريبية لكل جهاز: التقييم بالأسعار الحالية، محاكي «ماذا لو»، حاسبة حجم الصفقة،
 * والتداول التجريبي من رصيد افتراضي (الشراء والبيع بسعر السوق الحالي).
 */
import { and, asc, eq } from 'drizzle-orm';
import {
  fmtDayMonth, fmtNum, fmtTime, joinAr, metalUnitValueSar, portfolioTotals, qtyLabel, scenarioImpacts, zonedParts,
  type Category, type CategoryDef, type HoldingAsset, type HoldingDTO, type Metal, type PortfolioDTO,
} from '@meyar/core';
import type { Ctx } from '../context';
import { holdings } from '../db/schema';
import { HttpError } from './devices';
import { buildCalendar, type CalendarEvent } from './events';
import { meta } from './meta';
import { levelsFor } from './prices';

export type Mode = 'real' | 'paper';
type Row = typeof holdings.$inferSelect;

interface SampleHolding {
  key: string;
  label: string;
  category: Category;
  asset: HoldingAsset;
  qty: number;
  qtyLabel: string;
  cost: number;
}

interface MetalDef {
  key: string;
  label: string;
  short: string;
  metal: Metal;
  purity: number;
}

interface PortfolioCfg {
  seedSample: boolean;
  sample: Record<Mode, SampleHolding[]>;
  categories: CategoryDef[];
  scenarios: Record<string, { label: string; outcomes: string[]; sens: Record<string, number[]> }>;
  sizing: { defaultRiskPct: number; maxRiskWarnPct: number; stockId: string; swingLowDays: number; stopTick: number };
  paperTradePct: number;
  metals: MetalDef[];
  cashLabels: Record<Mode, [string, string]>;
}

const HOUR = 3600_000;
const DAY = 24 * HOUR;
const pcfg = (ctx: Ctx) => ctx.cfg.portfolio as PortfolioCfg;
const r2 = (v: number) => Math.round(v * 100) / 100;

/** سعر الوحدة بالريال: غرام المعدن بنقائه أو السهم (محوّلاً من الدولار للأسهم الأمريكية). */
export function unitPriceSar(ctx: Ctx, asset: HoldingAsset): number | null {
  const s = ctx.store.get();
  const usdSar = ctx.cfg.app.usdSar;
  if (asset.type === 'cash') return 1;
  if (asset.type === 'metal') {
    const spot = s.spot[asset.metal]?.price;
    return spot ? metalUnitValueSar(asset.metal, spot, usdSar, asset.purity, asset.unit) : null;
  }
  const u = ctx.cfg.universe.stocks.find((x) => x.id === asset.id);
  const last = s.stocks[asset.id]?.last;
  if (!u || !last) return null;
  return u.market === 'us' ? last * usdSar : last;
}

function dayPctOf(ctx: Ctx, asset: HoldingAsset): number {
  const s = ctx.store.get();
  if (asset.type === 'metal') {
    const q = s.spot[asset.metal];
    return q?.prevClose ? (q.price / q.prevClose - 1) * 100 : 0;
  }
  if (asset.type === 'stock') return s.stocks[asset.id]?.changePct ?? 0;
  return 0;
}

function sensKeyOf(ctx: Ctx, asset: HoldingAsset): string {
  if (asset.type === 'metal') return asset.metal;
  if (asset.type === 'cash') return 'cash';
  return ctx.cfg.universe.stocks.find((x) => x.id === asset.id)?.sector ?? 'default';
}

function value(ctx: Ctx, h: Pick<Row, 'id' | 'key' | 'label' | 'category' | 'asset' | 'qty' | 'qtyLabel' | 'cost'>): HoldingDTO {
  const asset = h.asset as HoldingAsset;
  const unit = unitPriceSar(ctx, asset);
  return {
    id: h.id,
    key: h.key,
    label: h.label,
    category: h.category as Category,
    qtyLabel: h.qtyLabel,
    value: unit !== null ? unit * h.qty : h.cost,
    cost: h.cost,
    dayPct: dayPctOf(ctx, asset),
    sensKey: sensKeyOf(ctx, asset),
    asset,
    qty: h.qty,
    unitPrice: asset.type === 'cash' ? null : unit,
  };
}

async function rowsFor(ctx: Ctx, deviceId: string, mode: Mode): Promise<Row[]> {
  return ctx.db.select().from(holdings).where(and(eq(holdings.deviceId, deviceId), eq(holdings.mode, mode))).orderBy(asc(holdings.sort));
}

/** المحفظة الابتدائية: النموذجية في وضع العينة، وإلا حقيقية فارغة وتجريبية بالنقد الافتراضي فقط. */
function initialHoldings(ctx: Ctx, mode: Mode): SampleHolding[] {
  const cfg = pcfg(ctx);
  if (cfg.seedSample) return cfg.sample[mode];
  if (mode === 'real') return [];
  const cap = ctx.cfg.app.paper.virtualCapital;
  const [label, qtyLabel] = cfg.cashLabels.paper;
  return [{ key: 'cash', label, category: 'cash', asset: { type: 'cash' }, qty: cap, qtyLabel, cost: cap }];
}

/** أول استخدام لكل جهاز. */
async function seed(ctx: Ctx, deviceId: string, mode: Mode): Promise<Row[]> {
  const sample = initialHoldings(ctx, mode);
  if (!sample.length) return [];
  await ctx.db.insert(holdings).values(sample.map((h, i) => ({ deviceId, mode, key: h.key, label: h.label, category: h.category, asset: h.asset, qty: h.qty, qtyLabel: h.qtyLabel, cost: h.cost, sort: i * 10 })));
  return rowsFor(ctx, deviceId, mode);
}

async function ensureRows(ctx: Ctx, deviceId: string, mode: Mode): Promise<Row[]> {
  const rows = await rowsFor(ctx, deviceId, mode);
  return rows.length ? rows : seed(ctx, deviceId, mode);
}

function nextEventOf(cal: CalendarEvent[], type: string): CalendarEvent | undefined {
  return cal.find((e) => e.type === type && e.status === 'upcoming');
}

/** "اليوم" أو "غداً" أو "27 يناير". */
function dayWord(at: number, now: number): string {
  const same = (a: number, b: number) => {
    const x = zonedParts(a);
    const y = zonedParts(b);
    return x.year === y.year && x.month === y.month && x.day === y.day;
  };
  return same(at, now) ? 'اليوم' : same(at, now + DAY) ? 'غداً' : fmtDayMonth(at);
}

const SCENARIO_EVENT: Record<string, string> = { cpi: 'cpi', fomc: 'fomc' };

/** عنوان وملاحظة بطاقة التعرّض لبيان التضخم القادم. */
function exposure(ctx: Ctx, hs: HoldingDTO[], cal: CalendarEvent[]): PortfolioDTO['exposure'] {
  const sc = pcfg(ctx).scenarios.cpi;
  const ev = nextEventOf(cal, 'cpi');
  const now = ctx.clock.now();
  if (!sc || !ev || ev.at - now > 7 * DAY) return null;
  const total = hs.reduce((a, h) => a + h.value, 0);
  if (!total) return null;
  // أكبر مصدر للحساسية: المجموعة ذات أكبر أثر مطلق في أسوأ نتيجة
  const worst = sc.outcomes.map((_, o) => scenarioImpacts(hs, sc.sens, o).reduce((a, b) => a + b, 0));
  const o = worst.indexOf(Math.min(...worst));
  const imp = scenarioImpacts(hs, sc.sens, o);
  const groups = new Map<string, { name: string; impact: number; value: number }>();
  hs.forEach((h, i) => {
    const metal = h.category === 'gold' || h.category === 'silver';
    const key = metal ? 'metals' : h.category === 'cash' ? 'cash' : h.sensKey;
    const name = metal ? 'المعادن الثمينة' : h.category === 'cash' ? 'النقد' : (ctx.cfg.sectors[h.sensKey] as { group?: string } | undefined)?.group ?? 'الأسهم الأخرى';
    const g = groups.get(key) ?? { name, impact: 0, value: 0 };
    g.impact += imp[i]!;
    g.value += h.value;
    groups.set(key, g);
  });
  const list = [...groups.values()].filter((g) => g.impact !== 0);
  const main = list.sort((a, b) => Math.abs(b.impact) - Math.abs(a.impact))[0];
  let note = '';
  if (main) {
    note = `${main.name} ${fmtNum((main.value / total) * 100)}% من محفظتك، لذلك هي أكبر مصدر للحساسية.`;
    const offset = list.filter((g) => Math.sign(g.impact) !== Math.sign(main.impact)).map((g) => g.name);
    if (offset.length) note += ` حصة ${joinAr(offset)} تخفف الأثر جزئياً.`;
  }
  return { scenario: 'cpi', title: `تعرّض محفظتك لبيانات التضخم ${dayWord(ev.at, now)}`, time: fmtTime(ev.at), note };
}

function scenarios(ctx: Ctx, cal: CalendarEvent[]): PortfolioDTO['scenarios'] {
  const now = ctx.clock.now();
  return Object.entries(pcfg(ctx).scenarios).map(([key, sc]) => {
    const ev = SCENARIO_EVENT[key] ? nextEventOf(cal, SCENARIO_EVENT[key]!) : undefined;
    return { key, label: ev ? `${sc.label} · ${dayWord(ev.at, now)}` : sc.label, outcomes: sc.outcomes, sens: sc.sens };
  });
}

function sizing(ctx: Ctx): PortfolioDTO['sizing'] {
  const p = pcfg(ctx).sizing;
  const s = ctx.store.get();
  const usdSar = ctx.cfg.app.usdSar;
  const instruments: PortfolioDTO['sizing']['instruments'] = [];
  const gold = s.spot.gold?.price;
  if (gold) {
    const gram = metalUnitValueSar('gold', gold, usdSar, 1, 'gram');
    const sup = levelsFor(ctx, 'gold').filter((l) => l.kind === 'support').sort((a, b) => b.price - a.price)[0];
    const stop = sup ? Math.floor(metalUnitValueSar('gold', sup.price, usdSar, 1, 'gram')) : Math.floor(gram * 0.98);
    instruments.push({
      key: 'gold',
      label: 'ذهب عيار 24 · غرام',
      unit: 'غرام',
      entry: Math.round(gram),
      stop,
      hint: sup ? `الوقف المقترح تحت دعم $${fmtNum(sup.price)} للأونصة ≈ ${fmtNum(stop)} ريال للغرام` : 'الوقف المقترح تحت آخر دعم للذهب',
    });
  }
  const u = ctx.cfg.universe.stocks.find((x) => x.id === p.stockId);
  const q = s.stocks[p.stockId];
  if (u && q?.last) {
    const closes = (s.stockCloses[p.stockId] ?? []).slice(-p.swingLowDays).map((c) => c.value);
    const low = closes.length ? Math.min(...closes) : NaN;
    const raw = Number.isFinite(low) && low < q.last ? low : q.last - 2 * (q.atr ?? q.last * 0.02);
    const stop = r2(Math.floor(raw / p.stopTick - 1e-9) * p.stopTick);
    instruments.push({ key: 'stock', label: `سهم ${u.short}`, unit: 'سهم', entry: r2(q.last), stop, hint: 'الوقف المقترح تحت آخر قاع قريب للسهم' });
  }
  return { riskPct: p.defaultRiskPct, maxRiskWarnPct: p.maxRiskWarnPct, instruments };
}

/** ترتيب المحفظة التجريبية بين كل المحافظ التجريبية بحسب العائد منذ البداية. */
async function paperRank(ctx: Ctx, deviceId: string | null): Promise<{ rank: number | null; of: number }> {
  const rows = await ctx.db.select().from(holdings).where(eq(holdings.mode, 'paper'));
  const by = new Map<string, Row[]>();
  for (const r of rows) by.set(r.deviceId, [...(by.get(r.deviceId) ?? []), r]);
  const ret = [...by.entries()].map(([d, rs]) => ({ d, pl: portfolioTotals(rs.map((r) => value(ctx, r))).plPct }));
  ret.sort((a, b) => b.pl - a.pl);
  const i = deviceId ? ret.findIndex((x) => x.d === deviceId) : -1;
  return { rank: i >= 0 ? i + 1 : null, of: ret.length };
}

function pricesNote(ctx: Ctx, hs: HoldingDTO[], cal: CalendarEvent[]): string {
  const now = ctx.clock.now();
  const s = ctx.store.get();
  const parts: string[] = [];
  if (hs.some((h) => h.asset.type === 'metal')) {
    const ev = cal.filter((e) => e.status === 'released' && e.impact === 3 && now - e.at <= DAY).sort((a, b) => b.at - a.at)[0];
    const at = Math.max(s.spot.gold?.at ?? 0, s.spot.silver?.at ?? 0) || now;
    parts.push(`الذهب والفضة ${ev ? `بعد ${ev.short}` : `آخر تحديث ${fmtTime(at)}`}`);
  }
  const stockAsOf = hs.flatMap((h) => (h.asset.type === 'stock' ? [s.stocks[h.asset.id]?.asOf ?? null] : [])).filter((x): x is number => x !== null);
  if (stockAsOf.length) {
    const at = Math.max(...stockAsOf);
    parts.push(`والأسهم ${now - at > 2 * HOUR ? `إغلاق ${fmtDayMonth(at)}` : `آخر تحديث ${fmtTime(at)}`}`);
  }
  const head = parts.length ? `الأسعار: ${parts.join('، ')}. ` : '';
  const sample = ctx.mode === 'fixture' ? 'المحفظة والحساسيات عينة توضيحية' : 'الحساسيات تقديرية من ملف الإعداد';
  return `${head}${sample}، والنتائج تقديرية وليست توصية.`;
}

export async function portfolioView(ctx: Ctx, deviceId: string | null, mode: Mode): Promise<PortfolioDTO> {
  const cfg = pcfg(ctx);
  const rows = deviceId
    ? await ensureRows(ctx, deviceId, mode)
    : initialHoldings(ctx, mode).map((h, i) => ({ id: h.key, key: h.key, label: h.label, category: h.category, asset: h.asset, qty: h.qty, qtyLabel: h.qtyLabel, cost: h.cost, sort: i }));
  const hs = rows.map((r) => value(ctx, r));
  const cal = buildCalendar(ctx);
  const s = ctx.store.get();
  return {
    meta: meta(ctx, ['spot', 'saStocks', 'usStocks', 'config']),
    mode,
    spot: { gold: s.spot.gold?.price ?? null, silver: s.spot.silver?.price ?? null },
    holdings: hs,
    categories: cfg.categories,
    exposure: exposure(ctx, hs, cal),
    scenarios: scenarios(ctx, cal),
    sizing: sizing(ctx),
    paper:
      mode === 'paper'
        ? { capital: ctx.cfg.app.paper.virtualCapital, cash: hs.find((h) => h.asset.type === 'cash')?.qty ?? 0, tradePct: cfg.paperTradePct, ...(await paperRank(ctx, deviceId)) }
        : null,
    assets: {
      metals: cfg.metals.map((m) => ({ ...m, unitPrice: unitPriceSar(ctx, { type: 'metal', metal: m.metal, purity: m.purity, unit: 'gram' }) })),
      stocks: ctx.cfg.universe.stocks.map((u) => ({ id: u.id, name: u.name, market: u.market, unitPrice: s.stocks[u.id]?.last ? unitPriceSar(ctx, { type: 'stock', id: u.id }) : null })),
    },
    pricesNote: pricesNote(ctx, hs, cal),
    updatedAt: new Date(ctx.clock.now()).toISOString(),
  };
}

export type AddInput = { kind: 'metal'; metalKey: string; qty: number; cost?: number } | { kind: 'stock'; stockId: string; qty: number; cost?: number } | { kind: 'cash'; qty: number };

function describe(ctx: Ctx, mode: Mode, input: AddInput): { key: string; label: string; category: Category; asset: HoldingAsset } {
  if (input.kind === 'metal') {
    const m = pcfg(ctx).metals.find((x) => x.key === input.metalKey);
    if (!m) throw new HttpError(422, 'نوع المعدن غير معروف');
    return { key: m.key, label: m.label, category: m.metal, asset: { type: 'metal', metal: m.metal, purity: m.purity, unit: 'gram' } };
  }
  if (input.kind === 'stock') {
    const u = ctx.cfg.universe.stocks.find((x) => x.id === input.stockId);
    if (!u) throw new HttpError(422, 'السهم غير موجود في القائمة');
    return { key: u.id, label: u.name, category: 'stocks', asset: { type: 'stock', id: u.id } };
  }
  const [label] = pcfg(ctx).cashLabels[mode];
  return { key: 'cash', label, category: 'cash', asset: { type: 'cash' } };
}

function labelQty(ctx: Ctx, mode: Mode, asset: HoldingAsset, qty: number): string {
  return asset.type === 'cash' ? pcfg(ctx).cashLabels[mode][1] : qtyLabel(asset.type, qty);
}

function checkQty(qty: number, asset: HoldingAsset) {
  if (!Number.isFinite(qty) || qty <= 0) throw new HttpError(422, 'أدخل كمية صحيحة أكبر من صفر');
  if (asset.type === 'stock' && !Number.isInteger(qty)) throw new HttpError(422, 'عدد الأسهم يجب أن يكون رقماً صحيحاً');
}

async function adjustCash(ctx: Ctx, deviceId: string, delta: number) {
  const rows = await rowsFor(ctx, deviceId, 'paper');
  const cash = rows.find((r) => (r.asset as HoldingAsset).type === 'cash');
  const have = cash?.qty ?? 0;
  if (have + delta < -0.005) throw new HttpError(422, `الرصيد الافتراضي لا يكفي: المتاح ${fmtNum(have)} ر.س`);
  const qty = r2(have + delta);
  if (cash) await ctx.db.update(holdings).set({ qty, cost: qty }).where(eq(holdings.id, cash.id));
  else {
    const [label, ql] = pcfg(ctx).cashLabels.paper;
    await ctx.db.insert(holdings).values({ deviceId, mode: 'paper', key: 'cash', label, category: 'cash', asset: { type: 'cash' }, qty, qtyLabel: ql, cost: qty, sort: 1000 });
  }
}

/** إضافة مقتنى. في التجريبية: شراء بسعر السوق الحالي يُخصم من النقد الافتراضي. */
export async function addHolding(ctx: Ctx, deviceId: string, mode: Mode, input: AddInput): Promise<void> {
  await ensureRows(ctx, deviceId, mode);
  const d = describe(ctx, mode, input);
  checkQty(input.qty, d.asset);
  if (mode === 'paper' && d.asset.type === 'cash') throw new HttpError(422, 'لا يمكن إضافة نقد إلى المحفظة التجريبية');
  const unit = unitPriceSar(ctx, d.asset);
  if (unit === null) throw new HttpError(503, 'السعر الحالي غير متاح بعد، حاول بعد قليل');
  const market = r2(unit * input.qty);
  let cost = market;
  if (mode === 'real' && input.kind !== 'cash' && input.cost !== undefined) {
    if (!Number.isFinite(input.cost) || input.cost < 0) throw new HttpError(422, 'أدخل تكلفة صحيحة');
    cost = r2(input.cost);
  }
  if (mode === 'paper') await adjustCash(ctx, deviceId, -market);
  const rows = await rowsFor(ctx, deviceId, mode);
  const same = rows.find((r) => r.key === d.key);
  if (same) {
    const qty = same.qty + input.qty;
    await ctx.db.update(holdings).set({ qty, cost: d.asset.type === 'cash' ? qty : r2(same.cost + cost), qtyLabel: labelQty(ctx, mode, d.asset, qty) }).where(eq(holdings.id, same.id));
  } else {
    const sort = Math.max(0, ...rows.filter((r) => r.key !== 'cash').map((r) => r.sort)) + 1;
    const cashRow = rows.find((r) => r.key === 'cash');
    if (cashRow && cashRow.sort <= sort) await ctx.db.update(holdings).set({ sort: sort + 1000 }).where(eq(holdings.id, cashRow.id));
    await ctx.db.insert(holdings).values({ deviceId, mode, ...d, qty: input.qty, qtyLabel: labelQty(ctx, mode, d.asset, input.qty), cost: d.asset.type === 'cash' ? input.qty : cost, sort });
  }
}

async function ownHolding(ctx: Ctx, deviceId: string, mode: Mode, id: string): Promise<Row> {
  if (!/^[0-9a-f-]{36}$/.test(id)) throw new HttpError(404, 'المقتنى غير موجود');
  const [row] = await ctx.db.select().from(holdings).where(and(eq(holdings.id, id), eq(holdings.deviceId, deviceId), eq(holdings.mode, mode)));
  if (!row) throw new HttpError(404, 'المقتنى غير موجود');
  return row;
}

/** تعديل الكمية (والتكلفة في الحقيقية). في التجريبية: الفرق يُشترى أو يُباع بسعر السوق، والتكلفة تتبع متوسط الشراء. */
export async function updateHolding(ctx: Ctx, deviceId: string, mode: Mode, id: string, input: { qty: number; cost?: number }): Promise<void> {
  const row = await ownHolding(ctx, deviceId, mode, id);
  const asset = row.asset as HoldingAsset;
  checkQty(input.qty, asset);
  if (mode === 'paper') {
    if (asset.type === 'cash') throw new HttpError(422, 'النقد الافتراضي يتغير بالشراء والبيع فقط');
    const unit = unitPriceSar(ctx, asset);
    if (unit === null) throw new HttpError(503, 'السعر الحالي غير متاح بعد، حاول بعد قليل');
    const diff = input.qty - row.qty;
    await adjustCash(ctx, deviceId, -r2(unit * diff));
    const cost = diff >= 0 ? r2(row.cost + unit * diff) : r2((row.cost * input.qty) / row.qty);
    await ctx.db.update(holdings).set({ qty: input.qty, cost, qtyLabel: labelQty(ctx, mode, asset, input.qty) }).where(eq(holdings.id, row.id));
    return;
  }
  let cost = asset.type === 'cash' ? input.qty : row.cost;
  if (asset.type !== 'cash' && input.cost !== undefined) {
    if (!Number.isFinite(input.cost) || input.cost < 0) throw new HttpError(422, 'أدخل تكلفة صحيحة');
    cost = r2(input.cost);
  }
  await ctx.db.update(holdings).set({ qty: input.qty, cost, qtyLabel: labelQty(ctx, mode, asset, input.qty) }).where(eq(holdings.id, row.id));
}

/** حذف مقتنى. في التجريبية: بيع كامل بسعر السوق يعود للنقد الافتراضي. */
export async function deleteHolding(ctx: Ctx, deviceId: string, mode: Mode, id: string): Promise<void> {
  const row = await ownHolding(ctx, deviceId, mode, id);
  const asset = row.asset as HoldingAsset;
  if (mode === 'paper') {
    if (asset.type === 'cash') throw new HttpError(422, 'النقد الافتراضي يتغير بالشراء والبيع فقط');
    const unit = unitPriceSar(ctx, asset);
    if (unit === null) throw new HttpError(503, 'السعر الحالي غير متاح بعد، حاول بعد قليل');
    await adjustCash(ctx, deviceId, r2(unit * row.qty));
  }
  await ctx.db.delete(holdings).where(eq(holdings.id, row.id));
}

/** إعادة المحفظة إلى العينة الأصلية. */
export async function resetPortfolio(ctx: Ctx, deviceId: string, mode: Mode): Promise<void> {
  await ctx.db.delete(holdings).where(and(eq(holdings.deviceId, deviceId), eq(holdings.mode, mode)));
  await seed(ctx, deviceId, mode);
}
