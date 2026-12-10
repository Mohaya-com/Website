/** أدوات إحصائية بسيطة ونقية. */

export function mean(xs: number[]): number {
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN;
}

export function stdev(xs: number[]): number {
  if (xs.length < 2) return NaN;
  const m = mean(xs);
  return Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0) / (xs.length - 1));
}

export function median(xs: number[]): number {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

/** ترتيب مئيني لقيمة داخل سلسلة (0..1). */
export function percentileRank(xs: number[], v: number): number {
  if (!xs.length) return NaN;
  const below = xs.filter((x) => x < v).length;
  const equal = xs.filter((x) => x === v).length;
  return (below + equal / 2) / xs.length;
}

export function pctReturns(xs: number[]): number[] {
  const out: number[] = [];
  for (let i = 1; i < xs.length; i++) out.push(xs[i]! / xs[i - 1]! - 1);
  return out;
}

export function logReturns(xs: number[]): number[] {
  const out: number[] = [];
  for (let i = 1; i < xs.length; i++) out.push(Math.log(xs[i]! / xs[i - 1]!));
  return out;
}

export function diffs(xs: number[]): number[] {
  const out: number[] = [];
  for (let i = 1; i < xs.length; i++) out.push(xs[i]! - xs[i - 1]!);
  return out;
}

export function pearson(a: number[], b: number[]): number {
  const n = Math.min(a.length, b.length);
  if (n < 3) return NaN;
  const x = a.slice(-n);
  const y = b.slice(-n);
  const mx = mean(x);
  const my = mean(y);
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (let i = 0; i < n; i++) {
    const dx = x[i]! - mx;
    const dy = y[i]! - my;
    sxy += dx * dy;
    sxx += dx * dx;
    syy += dy * dy;
  }
  if (sxx === 0 || syy === 0) return NaN;
  return sxy / Math.sqrt(sxx * syy);
}

export interface DatedValue {
  date: string; // YYYY-MM-DD
  value: number;
}

/** يطابق سلسلتين على التواريخ المشتركة (مرتّبة تصاعدياً). */
export function alignByDate(a: DatedValue[], b: DatedValue[]): { dates: string[]; a: number[]; b: number[] } {
  const mb = new Map(b.map((p) => [p.date, p.value]));
  const dates: string[] = [];
  const va: number[] = [];
  const vb: number[] = [];
  for (const p of [...a].sort((x, y) => x.date.localeCompare(y.date))) {
    const other = mb.get(p.date);
    if (other !== undefined && Number.isFinite(other) && Number.isFinite(p.value)) {
      dates.push(p.date);
      va.push(p.value);
      vb.push(other);
    }
  }
  return { dates, a: va, b: vb };
}

export function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

export function round(v: number, digits = 0): number {
  const k = 10 ** digits;
  return Math.round(v * k) / k;
}

/** يأخذ n نقطة موزعة بالتساوي من سلسلة (مع الإبقاء على الأولى والأخيرة). */
export function resample<T>(xs: T[], n: number): T[] {
  if (xs.length <= n) return [...xs];
  const out: T[] = [];
  for (let i = 0; i < n; i++) out.push(xs[Math.round((i * (xs.length - 1)) / (n - 1))]!);
  return out;
}
