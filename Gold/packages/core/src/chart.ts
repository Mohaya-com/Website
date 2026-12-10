/** حساب مسارات الرسوم البيانية كما في التصميم (منحنى Catmull-Rom محوّل إلى Bézier). */

export type Pt = [number, number];

const f = (n: number) => n.toFixed(1);

export interface ChartScale {
  pts: Pt[];
  min: number;
  max: number;
  yOf: (v: number) => number;
}

/** يحوّل القيم إلى نقاط داخل مستطيل W×H مع هامش علوي وسفلي. */
export function chartPoints(values: number[], W: number, H: number, pt: number, pb: number, bounds?: { min?: number; max?: number }): ChartScale {
  const max = bounds?.max ?? Math.max(...values);
  const min = bounds?.min ?? Math.min(...values);
  const span = max - min || 1;
  const yOf = (v: number) => pt + ((max - v) / span) * (H - pt - pb);
  const n = values.length;
  const pts: Pt[] = values.map((v, i) => [n === 1 ? W : (i * W) / (n - 1), yOf(v)]);
  return { pts, min, max, yOf };
}

/** مسار ناعم يمر بكل النقاط. */
export function smoothPath(pts: Pt[]): string {
  if (!pts.length) return '';
  let d = 'M' + f(pts[0]![0]) + ',' + f(pts[0]![1]);
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] ?? pts[i]!;
    const p1 = pts[i]!;
    const p2 = pts[i + 1]!;
    const p3 = pts[i + 2] ?? p2;
    const c1x = p1[0] + (p2[0] - p0[0]) / 6;
    const c1y = p1[1] + (p2[1] - p0[1]) / 6;
    const c2x = p2[0] - (p3[0] - p1[0]) / 6;
    const c2y = p2[1] - (p3[1] - p1[1]) / 6;
    d += ' C' + f(c1x) + ',' + f(c1y) + ' ' + f(c2x) + ',' + f(c2y) + ' ' + f(p2[0]) + ',' + f(p2[1]);
  }
  return d;
}

/** مساحة تحت المنحنى حتى أسفل الرسم. */
export function areaPath(line: string, xEnd: number, H: number, xStart = 0): string {
  return line + ' L' + xEnd + ',' + H + ' L' + xStart + ',' + H + ' Z';
}

/** مسار خطوط مستقيمة. */
export function linePath(pts: Pt[]): string {
  return 'M' + pts.map((p) => f(p[0]) + ',' + f(p[1])).join(' L');
}

/** مسار مغلق لنطاق بين حد علوي وسفلي. */
export function bandPath(upper: Pt[], lower: Pt[]): string {
  return 'M' + upper.concat([...lower].reverse()).map((q) => f(q[0]) + ',' + f(q[1])).join(' L') + ' Z';
}

/**
 * يباعد بين ثلاث تسميات عمودية (أعلى/وسط/أسفل) كي لا تتداخل. يعيد مواضعها الجديدة.
 * يطابق منطق التصميم: الوسط ثابت، والطرفان يُدفعان بعيداً بحد أدنى gap.
 */
export function spreadLabels(top: number, mid: number, bottom: number, gap: number): [number, number, number] {
  let t = top;
  let b = bottom;
  if (mid - t < gap) t = mid - gap;
  if (b - mid < gap) b = mid + gap;
  return [t, mid, b];
}
