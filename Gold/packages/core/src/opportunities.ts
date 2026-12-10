/** رادار المفاجأة، الحركة المسعّرة، الحساسية للعوامل، والمعنويات. */
import { alignByDate, clamp, diffs, median, pctReturns, pearson, percentileRank, type DatedValue } from './stats';
import { fmtNum, MINUS } from './format';

export interface RadarCoef {
  name: string;
  perStep: number;
}

export function surpriseSteps(selected: number, expected: number, step: number): number {
  return Math.round((selected - expected) / step);
}

/** خيارات الرادار: المتوقع ± span خطوة، مرتبة تصاعدياً. */
export function radarOptions(expected: number, step: number, span: number): { value: number; label: string; sub: string }[] {
  const out: { value: number; label: string; sub: string }[] = [];
  for (let k = -span; k <= span; k++) {
    const value = Math.round((expected + k * step) * 1000) / 1000;
    const digits = step < 0.1 ? 2 : 1;
    out.push({ value, label: (value < 0 ? MINUS : '') + fmtNum(Math.abs(value), digits) + '%', sub: k === 0 ? 'المتوقع' : k < 0 ? 'أقل' : 'أعلى' });
  }
  return out;
}

export interface Reaction {
  name: string;
  value: number;
  negPct: number;
  posPct: number;
  text: string;
}

export function surpriseReactions(steps: number, coefs: RadarCoef[], maxAbs: number): Reaction[] {
  return coefs.map((c) => {
    const v = Math.round(c.perStep * steps * 100) / 100;
    return {
      name: c.name,
      value: v,
      negPct: v < 0 ? Math.min(100, (Math.abs(v) / maxAbs) * 100) : 0,
      posPct: v > 0 ? Math.min(100, (v / maxAbs) * 100) : 0,
      text: v === 0 ? '≈ 0%' : (v > 0 ? '+' : MINUS) + fmtNum(Math.abs(v), 1) + '%',
    };
  });
}

/** يجمع الأسماء بالواو: "الذهب والفضة". */
export function joinAr(names: string[]): string {
  if (names.length <= 1) return names[0] ?? '';
  return names.slice(0, -1).join('، ') + ' و' + names[names.length - 1];
}

/** "لـ" مع دمج "ال": للذهب، لسابك. */
export function withLi(name: string): string {
  return name.startsWith('ال') ? 'لل' + name.slice(2) : 'لـ' + name;
}

/**
 * عنوان الرادار كما في التصميم: عند مفاجأة سلبية للذهب "ضغط على … ودعم لـ…"،
 * وعند مفاجأة إيجابية للذهب "دعم لـ…". الأسماء تأتي من المعاملات.
 */
export function surpriseHeadline(steps: number, step: number, coefs: RadarCoef[]): { text: string; tone: 'neutral' | 'negative' | 'positive' } {
  if (steps === 0) return { text: 'مطابق للتوقعات: حركة محدودة غالباً', tone: 'neutral' };
  const size = fmtNum(Math.abs(steps) * step, 1);
  const hurt = coefs.filter((c) => c.perStep * steps < 0).map((c) => c.name);
  const help = coefs.filter((c) => c.perStep * steps > 0).map((c) => c.name);
  const head = steps > 0 ? `أعلى من المتوقع بـ ${size}` : `أقل من المتوقع بـ ${size}`;
  const first = coefs[0];
  const goldHurt = !!first && first.perStep * steps < 0;
  const support = help.length ? 'دعم ' + withLi(joinAr(help)) : '';
  const text = goldHurt ? [`ضغط على ${joinAr(hurt)}`, support].filter(Boolean).join(' و') : support || `ضغط على ${joinAr(hurt)}`;
  return { text: `${head}: ${text}`, tone: goldHurt ? 'negative' : 'positive' };
}

/** الحركة اليومية المتوقعة (%) من مؤشر تذبذب الذهب GVZ مضروبة بمعامل الحدث. */
export function impliedEventMovePct(gvz: number, multiplier: number, tradingDays = 252): number {
  return (gvz / Math.sqrt(tradingDays)) * multiplier;
}

export function isUnusualVol(gvzNow: number, history: number[], ratio: number): boolean {
  const m = median(history);
  return Number.isFinite(m) && gvzNow > m * ratio;
}

/** ارتباط عوائد السهم اليومية بالعوامل الكبرى خلال آخر windowDays يوماً. الفائدة تُقاس بالتغير في العائد. */
export function factorCorrelations(
  stock: DatedValue[],
  factors: { oil: DatedValue[]; rates: DatedValue[]; dollar: DatedValue[] },
  windowDays: number,
  minDays: number,
): { oil: number | null; rates: number | null; dollar: number | null } {
  const one = (series: DatedValue[], useDiff: boolean) => {
    const al = alignByDate(stock, series);
    if (al.a.length < minDays) return null;
    const ra = pctReturns(al.a).slice(-windowDays);
    const rb = (useDiff ? diffs(al.b) : pctReturns(al.b)).slice(-windowDays);
    const c = pearson(ra, rb);
    return Number.isFinite(c) ? Math.round(c * 100) / 100 : null;
  };
  return { oil: one(factors.oil, false), rates: one(factors.rates, true), dollar: one(factors.dollar, false) };
}

/** خلفية خلية الحساسية كما في التصميم: أخضر للارتباط الموجب، برتقالي للسالب، والشدة بحسب القيمة. */
export function corrCellBg(v: number | null): string {
  if (v === null) return 'transparent';
  const a = Math.round(Math.abs(v) * 0.6 * 100) / 100;
  return v >= 0 ? `rgba(116,212,166,${a})` : `rgba(242,146,95,${a})`;
}

export interface SentimentItem {
  id: string;
  name: string;
  note: string;
  value: string;
  dir: -1 | 0 | 1;
}

/** إشارة مراكز المضاربين من موقع صافي الشراء الحالي بين قيم آخر 3 سنوات. */
export function cotSignal(netLongHistory: number[], band: [number, number]): { dir: -1 | 0 | 1; rank: number; value: string; note: string } {
  const last = netLongHistory[netLongHistory.length - 1];
  if (last === undefined) return { dir: 0, rank: 0.5, value: 'غير متاح', note: 'لا تتوفر بيانات المراكز' };
  const rank = percentileRank(netLongHistory, last);
  if (rank > band[1]) return { dir: 1, rank, value: 'مرتفعة', note: 'صافي الشراء أعلى من معظم قراءات السنوات الماضية' };
  if (rank < band[0]) return { dir: -1, rank, value: 'منخفضة', note: 'صافي الشراء أدنى من معظم قراءات السنوات الماضية' };
  return { dir: 0, rank, value: 'محايدة', note: 'صافي الشراء قرب متوسطه' };
}

export function sentimentComposite(items: { dir: number; weight: number }[]): number {
  const w = items.reduce((a, i) => a + i.weight, 0);
  return w === 0 ? 0 : clamp(items.reduce((a, i) => a + i.dir * i.weight, 0) / w, -1, 1);
}

export function sentimentLabel(v: number, labels: { max: number; label: string }[]): string {
  for (const l of labels) if (v <= l.max) return l.label;
  return labels[labels.length - 1]?.label ?? '';
}

export function sentimentMarkerPct(v: number, scale: number): number {
  return Math.round(clamp(50 + 50 * v * scale, 3, 97));
}
