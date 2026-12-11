/**
 * ترتيب الأسهم وخطة الصفقة. الدرجة من 100: أثر الأحداث على القطاع، الزخم والسيولة، والعائد إلى المخاطرة.
 * لا يدخل الذهب في أي حساب هنا.
 */
import { clamp, mean, percentileRank } from './stats';
import { fmtNum, pct } from './format';
import type { Bands } from './forecast';

export type Market = 'sa' | 'us';
export type Factor = 'rates' | 'oil' | 'dollar';
export const FACTORS: Factor[] = ['rates', 'oil', 'dollar'];
export const FACTOR_NAMES: Record<Factor, string> = { rates: 'الفائدة', oil: 'النفط', dollar: 'الدولار' };
/** فعل الاتجاه بحسب جنس الاسم: الفائدة ترتفع، النفط يرتفع. */
export function factorMove(f: Factor, up: boolean): string {
  const fem = f === 'rates';
  return `${FACTOR_NAMES[f]} ${up ? (fem ? 'ترتفع' : 'يرتفع') : fem ? 'تتراجع' : 'يتراجع'}`;
}

export interface SectorProfile {
  label: string;
  group: string;
  rates: number;
  oil: number;
  dollar: number;
  defensive: boolean;
  tag: string;
  why: Record<string, string>;
}

export interface StockInput {
  id: string;
  name: string;
  ticker: string;
  market: Market;
  sector: string;
  last: number | null;
  changePct: number | null;
  atr: number | null;
  rsi: number | null;
  perfW: number | null;
  relVolume: number | null;
  avgValue: number | null;
  sma20: number | null;
  sma50: number | null;
  corr?: Partial<Record<Factor, number>> | null;
}

/** اتجاه كل عامل من −1 إلى +1، والحدث عالي التأثير اليوم إن وُجد. */
export interface MacroTrends {
  rates: number;
  oil: number;
  dollar: number;
  eventToday: { title: string } | null;
}

export interface StockParams {
  weights: { event: number; momentum: number; plan: number };
  eventGain: number;
  eventDayDefensiveBonus: number;
  corrBlend: number;
  /** نافذة ارتباط السهم بالعوامل (أيام تداول). */
  corrWindowDays: number;
  stopAtrMult: number;
  minStopPct: number;
  defaultDailyVolPct: number;
  rrMin: number;
  rrMax: number;
  expBase: number;
  expGain: number;
  confBase: number;
  confGain: number;
  confMin: number;
  confMax: number;
  rsiSweetSpot: number;
  /** معاملات درجة الزخم (0–100، ومركزها 50). */
  momentum: {
    /** نقاط لكل 1% من أداء الأسبوع. */
    perfWGain: number;
    /** نقاط فوق متوسط 20 يوماً أو تحته. */
    aboveSma20: number;
    /** نقاط حين يعلو متوسط 20 متوسط 50 أو ينخفض عنه. */
    sma20AboveSma50: number;
    /** نقاط تُخصم لكل نقطة بُعد عن rsiSweetSpot. */
    rsiPenalty: number;
    /** درجة السيولة عند حجم يساوي المتوسط، والنقاط لكل ضعف إضافي. */
    relVolBase: number;
    relVolGain: number;
  };
  /** وسم البطاقة: قطاع حساس للفائدة في يوم صعود عوائدها، أو ارتداد محتمل، أو زخم قوي. */
  tag: { ratesExposure: number; ratesTrend: number; reboundRsi: number; strongMomentum: number };
  /** درجة أثر الأحداث على القطاع التي يُعدّ فوقها قوياً أو تحتها ضعيفاً، وعدد ما يُعرض من كلٍّ. */
  sectorStrength: { strong: number; weak: number; strongShown: number; weakShown: number };
  /** حدود درجات حلقة التقييم من الأعلى للأدنى؛ ما دون آخرها هو المستوى الأخير. */
  ringTiers: number[];
  /** أقل عدد أيام مشتركة لحساب الارتباط بالعوامل. */
  corrMinDays: number;
  /** حدود اختيار الأسباب والمخاطر المكتوبة على البطاقة. */
  text: {
    /** أقل إسهام لعامل (التعرض × اتجاهه) كي يُذكر سبباً أو خطراً. */
    minContribution: number;
    /** يُذكر حجم التداول النسبي إن بلغ هذا المضاعف. */
    relVolumeMention: number;
    /** ترتيب السيولة (0–1) الذي يُعدّ من أعلى الأسهم سيولة. */
    liquidityTopRank: number;
    rsiOverbought: number;
    /** أقل تعرض للفائدة كي يُعدّ حدث اليوم خطراً على القطاع. */
    eventRateExposure: number;
    /** التذبذب اليومي (%) الذي يُعدّ مرتفعاً أو محدوداً. */
    highVolPct: number;
    lowVolPct: number;
  };
  topN: number;
  trends: TrendParams;
}

export interface ScoredStock extends StockInput {
  score: number;
  eventScore: number;
  momentumScore: number;
  planScore: number;
  expPct: number;
  tgtPct: number;
  stopPct: number;
  rr: number;
  confidence: number;
  dailyVolPct: number;
  tag: string;
  reasons: string[];
  risk: string;
  rank?: number;
}

const r1 = (v: number) => Math.round(v * 10) / 10;

export function exposure(profile: SectorProfile, corr: StockInput['corr'], blend: number): Record<Factor, number> {
  const out = {} as Record<Factor, number>;
  for (const f of FACTORS) {
    const c = corr?.[f];
    out[f] = c !== undefined && Number.isFinite(c) ? (1 - blend) * profile[f] + blend * c : profile[f];
  }
  return out;
}

export function eventScoreOf(exp: Record<Factor, number>, profile: SectorProfile, macro: MacroTrends, p: StockParams): number {
  const raw = FACTORS.reduce((a, f) => a + exp[f] * macro[f], 0);
  let e = 50 + 50 * Math.tanh(p.eventGain * raw);
  if (macro.eventToday && profile.defensive) e += p.eventDayDefensiveBonus;
  return clamp(e, 0, 100);
}

export function momentumScoreOf(s: StockInput, liquidityRank: number | null, p: StockParams): number {
  const m = p.momentum;
  const parts: number[] = [];
  if (s.perfW !== null) parts.push(clamp(50 + s.perfW * m.perfWGain, 0, 100));
  if (s.last !== null && s.sma20 !== null && s.sma50 !== null) {
    parts.push(clamp(50 + (s.last > s.sma20 ? m.aboveSma20 : -m.aboveSma20) + (s.sma20 > s.sma50 ? m.sma20AboveSma50 : -m.sma20AboveSma50), 0, 100));
  }
  if (s.rsi !== null) parts.push(clamp(100 - Math.abs(s.rsi - p.rsiSweetSpot) * m.rsiPenalty, 0, 100));
  if (s.relVolume !== null) parts.push(clamp(m.relVolBase + (s.relVolume - 1) * m.relVolGain, 0, 100));
  if (liquidityRank !== null) parts.push(clamp(liquidityRank * 100, 0, 100));
  return parts.length ? mean(parts) : 50;
}

export interface TradePlan {
  dailyVolPct: number;
  stopPct: number;
  tgtPct: number;
  expPct: number;
  rr: number;
  planScore: number;
}

/** خطة الصفقة من سعر الافتتاح: الوقف من متوسط المدى الحقيقي، والهدف بنسبة عائد/مخاطرة تزيد مع الزخم. */
export function tradePlan(s: StockInput, eventScore: number, momentumScore: number, p: StockParams): TradePlan {
  const dailyVolPct = s.atr !== null && s.last ? (s.atr / s.last) * 100 : p.defaultDailyVolPct;
  const stopPct = -Math.max(p.minStopPct, p.stopAtrMult * dailyVolPct);
  const rrRaw = p.rrMin + (p.rrMax - p.rrMin) * (momentumScore / 100);
  const tgtPct = Math.abs(stopPct) * rrRaw;
  const expPct = tgtPct * (p.expBase + (p.expGain * (eventScore + momentumScore)) / 200);
  const planScore = clamp(((rrRaw - 1) / (p.rrMax - 1)) * 100, 0, 100);
  const stop = r1(stopPct);
  const tgt = r1(tgtPct);
  return { dailyVolPct, stopPct: stop, tgtPct: tgt, expPct: r1(expPct), rr: r1(tgt / Math.abs(stop)), planScore };
}

export function confidenceOf(score: number, p: StockParams): number {
  return Math.round(clamp(p.confBase + (p.confGain * (score - 50)) / 50, p.confMin, p.confMax));
}

function reasonsAndRisk(s: StockInput, profile: SectorProfile, exp: Record<Factor, number>, macro: MacroTrends, plan: TradePlan, liquidityRank: number | null, p: StockParams) {
  const t = p.text;
  const reasons: string[] = [];
  const contribs = FACTORS.map((f) => ({ f, c: exp[f] * macro[f] })).sort((a, b) => Math.abs(b.c) - Math.abs(a.c));
  const best = contribs.find((x) => x.c >= t.minContribution);
  if (best) {
    const key = best.f + (macro[best.f] > 0 ? '+' : '-');
    reasons.push(profile.why[key] ?? `${factorMove(best.f, macro[best.f] > 0)}، وهذا يدعم قطاع ${profile.label}`);
  }
  if (macro.eventToday && profile.defensive) reasons.push(profile.why.defensive ?? 'سهم دفاعي يناسب يوماً مليئاً بالأحداث');
  if (s.perfW !== null) {
    const vol = s.relVolume !== null && s.relVolume >= t.relVolumeMention ? `، والسيولة ${fmtNum(s.relVolume, 1)}× المتوسط` : '';
    reasons.push(`زخم ${s.perfW >= 0 ? 'إيجابي' : 'سلبي'}: ${pct(s.perfW)} خلال أسبوع${vol}`);
  }
  if (liquidityRank !== null && liquidityRank >= t.liquidityTopRank) reasons.push('من أعلى الأسهم سيولة في القائمة، ومناسب للتداول اليومي');
  if (reasons.length < 2) reasons.push(`خطة الصفقة بعائد/مخاطرة ${fmtNum(plan.rr, 1)} ووقف عند ${pct(plan.stopPct)}`);

  let risk: string;
  const worst = contribs.find((x) => x.c <= -t.minContribution);
  if (s.rsi !== null && s.rsi >= t.rsiOverbought) risk = `مؤشر القوة النسبية عند ${Math.round(s.rsi)} يشير إلى تشبع شرائي، وقد يضغط جني الأرباح في الساعة الأولى.`;
  else if (macro.eventToday && Math.abs(exp.rates) >= t.eventRateExposure) risk = `نتيجة ${macro.eventToday.title} قد تقلب اتجاه القطاع قبل الافتتاح.`;
  else if (plan.dailyVolPct >= t.highVolPct) risk = `تذبذب يومي مرتفع (نحو ${fmtNum(plan.dailyVolPct, 1)}%)، فقد يُضرب الوقف سريعاً.`;
  else if (worst) risk = `${factorMove(worst.f, macro[worst.f] > 0)} وقد يحدّ من الصعود.`;
  else if (plan.dailyVolPct <= t.lowVolPct) risk = 'الحركة اليومية محدودة عادةً، فقد لا يبلغ الهدف قبل الإغلاق.';
  else risk = 'تراجع واسع في السوق قد يجرّ السهم رغم قوة إشاراته.';
  return { reasons: reasons.slice(0, 3), risk };
}

function tagOf(s: StockInput, profile: SectorProfile, macro: MacroTrends, momentum: number, p: StockParams): string {
  const t = p.tag;
  if (profile.rates >= t.ratesExposure && macro.rates > t.ratesTrend) return profile.tag;
  if (s.rsi !== null && s.rsi < t.reboundRsi && (s.perfW ?? 0) < 0) return 'ارتداد محتمل';
  if (momentum >= t.strongMomentum) return 'زخم قوي';
  return profile.tag;
}

export function scoreStocks(inputs: StockInput[], sectors: Record<string, SectorProfile>, macro: MacroTrends, p: StockParams): ScoredStock[] {
  const values = inputs.map((s) => s.avgValue).filter((v): v is number => v !== null && Number.isFinite(v));
  const scored = inputs
    .filter((s) => s.last !== null && sectors[s.sector])
    .map((s) => {
      const profile = sectors[s.sector]!;
      const liq = s.avgValue !== null && values.length > 1 ? percentileRank(values, s.avgValue) : null;
      const exp = exposure(profile, s.corr, p.corrBlend);
      const eventScore = eventScoreOf(exp, profile, macro, p);
      const momentumScore = momentumScoreOf(s, liq, p);
      const plan = tradePlan(s, eventScore, momentumScore, p);
      const score = Math.round(p.weights.event * eventScore + p.weights.momentum * momentumScore + p.weights.plan * plan.planScore);
      const { reasons, risk } = reasonsAndRisk(s, profile, exp, macro, plan, liq, p);
      return {
        ...s,
        score,
        eventScore: Math.round(eventScore),
        momentumScore: Math.round(momentumScore),
        planScore: Math.round(plan.planScore),
        expPct: plan.expPct,
        tgtPct: plan.tgtPct,
        stopPct: plan.stopPct,
        rr: plan.rr,
        dailyVolPct: plan.dailyVolPct,
        confidence: confidenceOf(score, p),
        tag: tagOf(s, profile, macro, momentumScore, p),
        reasons,
        risk,
      } satisfies ScoredStock;
    });
  return scored.sort((a, b) => b.score - a.score);
}

/** أفضل N سهماً مع الترتيب، وأول سهم في كل سوق يحمل سبب "أعلى درجة". */
export function topPicks(scored: ScoredStock[], n: number): ScoredStock[] {
  const top = scored.slice(0, n).map((s, i) => ({ ...s, rank: i + 1 }));
  for (const m of ['sa', 'us'] as const) {
    const first = top.find((s) => s.market === m);
    if (first && first.rank === 1) first.reasons = [...first.reasons.slice(0, 2), 'أعلى درجة في النموذج لجلسة اليوم'];
  }
  return top;
}

/** أقوى وأضعف القطاعات اليوم حسب أثر الأحداث (للبطاقة "محركات جلسة اليوم"). */
export function sectorStrength(sectors: Record<string, SectorProfile>, macro: MacroTrends, p: StockParams): { strong: string[]; weak: string[] } {
  const rows = Object.entries(sectors).map(([, prof]) => ({ group: prof.group, e: eventScoreOf({ rates: prof.rates, oil: prof.oil, dollar: prof.dollar }, prof, macro, p) }));
  const sorted = rows.sort((a, b) => b.e - a.e);
  const t = p.sectorStrength;
  return {
    strong: sorted.filter((r) => r.e >= t.strong).slice(0, t.strongShown).map((r) => r.group),
    weak: sorted.filter((r) => r.e <= t.weak).slice(-t.weakShown).reverse().map((r) => r.group),
  };
}

/** ألوان حلقة التقييم من التصميم، من أعلى مستوى لأدناه. */
export const SCORE_RING_COLORS = ['#E2BE6A', '#D9C08A', '#B8A37A'] as const;

/** مستوى الدرجة: رقم أول حدّ تبلغه في ringTiers، أو عدد الحدود إن لم تبلغ أياً منها. */
export function scoreTier(score: number, tiers: number[]): number {
  const i = tiers.findIndex((t) => score >= t);
  return i === -1 ? tiers.length : i;
}

export function scoreRingColor(tier: number): string {
  return SCORE_RING_COLORS[Math.min(tier, SCORE_RING_COLORS.length - 1)]!;
}

/** هندسة رسم "المسار المتوقع خلال الجلسة" كما في التصميم (350×160، المنطقة المرسومة 290). */
/** plotW: عرض منطقة الرسم بالبكسل (290 في إطار التصميم بعرض 350)، ليتسع الرسم لعرض الشاشة. */
export function stockPathGeometry(expPct: number, tgtPct: number, stopPct: number, plotW = 290) {
  const top = tgtPct + 0.6;
  const bot = stopPct - 0.6;
  const y = (v: number) => 8 + ((top - v) / (top - bot)) * 144;
  const f1 = (n: number) => n.toFixed(1);
  const steps = [0, 0.15, 0.35, 0.6, 0.8, 1];
  const sig = (tgtPct - stopPct) * 0.42;
  const band = (w: number) => {
    const up = steps.map((t) => [t * plotW, y(expPct * t + w * sig * Math.sqrt(t))] as const);
    const dn = steps.map((t) => [t * plotW, y(expPct * t - w * sig * Math.sqrt(t))] as const).reverse();
    return 'M' + up.concat(dn).map((q) => f1(q[0]) + ',' + f1(q[1])).join(' L') + ' Z';
  };
  const med = 'M' + steps.map((t) => f1(t * plotW) + ',' + f1(y(expPct * Math.pow(t, 0.8)))).join(' L');
  let tT = Math.round(y(tgtPct) - 8);
  const tE = Math.round(y(0) - 8);
  let tS = Math.round(y(stopPct) - 8);
  if (tE - tT < 16) tT = tE - 16;
  if (tS - tE < 16) tS = tE + 16;
  return { yTgt: f1(y(tgtPct)), yEntry: f1(y(0)), yStop: f1(y(stopPct)), tTgt: tT, tEntry: tE, tStop: tS, b80: band(1.28), b50: band(0.67), med };
}

/** سعر المستوى من آخر إغلاق ونسبة التغير. */
export function levelPrice(last: number, pctMove: number): number {
  return last * (1 + pctMove / 100);
}


export interface TrendParams {
  /** عدد الملاحظات اليومية لقياس التغير. */
  windowDays: number;
  /** تغير عائد السندات (نقطة مئوية) المكافئ لاتجاه كامل. */
  rates: number;
  /** نافذة قرارات الفائدة (أيام تقويمية) ووحدة الخطوة. */
  fedWindowDays: number;
  fedStep: number;
  /** نسبة تغير النفط والدولار (%) المكافئة لاتجاه كامل. */
  oil: number;
  dollar: number;
}

function changeOver(xs: { value: number }[], n: number): { abs: number; pct: number } | null {
  if (xs.length < 2) return null;
  const last = xs[xs.length - 1]!.value;
  const base = xs[Math.max(0, xs.length - 1 - n)]!.value;
  return { abs: last - base, pct: base ? ((last - base) / base) * 100 : 0 };
}

/**
 * اتجاه الفائدة والنفط والدولار من −1 إلى +1 (tanh للتغير المعياري).
 * الفائدة تجمع تغير عائد السندات لعشر سنوات وقرارات الفيدرالي الأخيرة.
 */
export function macroTrends(
  input: { us10y: { date: string; value: number }[]; fedTarget: { date: string; upper: number }[]; brent: { value: number }[]; dollar: { value: number }[]; now: Date },
  p: TrendParams,
): Omit<MacroTrends, 'eventToday'> {
  const y = changeOver(input.us10y, p.windowDays);
  const since = new Date(input.now.getTime() - p.fedWindowDays * 86400_000).toISOString().slice(0, 10);
  const fed = input.fedTarget.filter((f) => f.date <= input.now.toISOString().slice(0, 10));
  const before = [...fed].reverse().find((f) => f.date < since);
  const fedMove = before && fed.length ? fed[fed.length - 1]!.upper - before.upper : 0;
  const ratesRaw = (y ? y.abs / p.rates : 0) + fedMove / p.fedStep;
  const oil = changeOver(input.brent, p.windowDays);
  const usd = changeOver(input.dollar, p.windowDays);
  const t = (v: number) => Math.round(Math.tanh(v) * 100) / 100;
  return { rates: t(ratesRaw), oil: t(oil ? oil.pct / p.oil : 0), dollar: t(usd ? usd.pct / p.dollar : 0) };
}
