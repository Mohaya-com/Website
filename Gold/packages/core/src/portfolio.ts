/** المحفظة: القيم، التوزيع، أثر السيناريوهات، وحاسبة حجم الصفقة. */
import { fmtNum } from './format';

export type Category = 'gold' | 'silver' | 'stocks' | 'cash';

export interface ValuedHolding {
  id: string;
  key: string;
  label: string;
  category: Category;
  qtyLabel: string;
  /** القيمة الحالية بالريال. */
  value: number;
  /** التكلفة بالريال. */
  cost: number;
  /** تغير اليوم %. */
  dayPct: number;
  /** مفتاح جدول الحساسية: gold / silver / اسم القطاع / cash. */
  sensKey: string;
}

/** وصف الكمية: "150 غرام"، "2 كغ"، "300 سهم". */
export function qtyLabel(kind: 'metal' | 'stock', qty: number): string {
  if (kind === 'stock') return `${fmtNum(qty, qty % 1 ? 2 : 0)} سهم`;
  if (qty >= 1000) {
    const kg = qty / 1000;
    return `${fmtNum(kg, Number.isInteger(kg) ? 0 : Number.isInteger(kg * 10) ? 1 : 3)} كغ`;
  }
  return `${fmtNum(qty, qty % 1 ? 2 : 0)} غرام`;
}

export function portfolioTotals(hs: ValuedHolding[]) {
  const total = hs.reduce((a, h) => a + h.value, 0);
  const cost = hs.reduce((a, h) => a + h.cost, 0);
  const dayAbs = hs.reduce((a, h) => a + (h.value * h.dayPct) / 100 / (1 + h.dayPct / 100), 0);
  const plAbs = total - cost;
  return { total, cost, dayAbs, plAbs, plPct: cost ? (plAbs / cost) * 100 : 0 };
}

export interface CategoryDef {
  key: Category;
  label: string;
  color: string;
}

/** قطع الدائرة (Donut) بنفس حساب التصميم: نصف قطر 44. */
export function allocationSegments(hs: ValuedHolding[], cats: CategoryDef[], radius = 44) {
  const total = hs.reduce((a, h) => a + h.value, 0) || 1;
  const C = 2 * Math.PI * radius;
  let acc = 0;
  return cats.map((c) => {
    const v = hs.filter((h) => h.category === c.key).reduce((a, h) => a + h.value, 0);
    const len = (v / total) * C;
    const item = {
      key: c.key,
      name: c.label,
      color: c.color,
      share: v / total,
      pct: ((v / total) * 100).toFixed(1) + '%',
      dash: Math.max(0, len - 2).toFixed(1) + ' ' + C.toFixed(1),
      off: (-acc).toFixed(1),
    };
    acc += len;
    return item;
  });
}

export type SensTable = Record<string, number[]>;

export function sensFor(h: ValuedHolding, sens: SensTable): number[] {
  return sens[h.sensKey] ?? sens[h.category] ?? sens.default ?? [];
}

/** أثر نتيجة حدث على كل مقتنى بالريال. */
export function scenarioImpacts(hs: ValuedHolding[], sens: SensTable, outcome: number): number[] {
  return hs.map((h) => (h.value * (sensFor(h, sens)[outcome] ?? 0)) / 100);
}

/** نطاق تعرّض المحفظة لكل النتائج الممكنة. */
export function exposureRange(hs: ValuedHolding[], sens: SensTable, outcomes: number) {
  const totals = Array.from({ length: outcomes }, (_, o) => scenarioImpacts(hs, sens, o).reduce((a, b) => a + b, 0));
  return { lo: Math.min(...totals), hi: Math.max(...totals), totals };
}

export interface SizingInput {
  capital: number;
  riskPct: number;
  entry: number;
  stop: number;
  maxRiskWarnPct: number;
}

export interface SizingResult {
  valid: boolean;
  units: number;
  posVal: number;
  posPct: number | null;
  maxLoss: number | null;
  warn: string | null;
}

/** عدد الوحدات بحيث لا تتجاوز الخسارة عند الوقف نسبة المخاطرة من رأس المال. */
export function positionSize(i: SizingInput): SizingResult {
  const { capital, riskPct, entry, stop } = i;
  const valid = [capital, riskPct, entry, stop].every(Number.isFinite) && capital > 0 && riskPct > 0 && entry > 0;
  if (!valid) return { valid: false, units: 0, posVal: 0, posPct: null, maxLoss: null, warn: 'أدخل أرقاماً صحيحة في كل الحقول' };
  if (stop >= entry) return { valid: true, units: 0, posVal: 0, posPct: 0, maxLoss: null, warn: 'وقف الخسارة يجب أن يكون أقل من سعر الدخول' };
  const units = Math.floor((capital * riskPct) / 100 / (entry - stop));
  const posVal = units * entry;
  let warn: string | null = null;
  if (posVal > capital) warn = 'حجم الصفقة يتجاوز رأس المال، فقرّب وقف الخسارة أو خفّض المخاطرة';
  else if (riskPct > i.maxRiskWarnPct) warn = `مخاطرة أعلى من ${fmtNum(i.maxRiskWarnPct, 0)}% في صفقة واحدة تعتبر مرتفعة لمعظم المستثمرين`;
  return { valid: true, units, posVal, posPct: (posVal / capital) * 100, maxLoss: units * (entry - stop), warn };
}
