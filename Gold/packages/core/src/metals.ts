/** أسعار المعادن: العيارات والغرامات والسعر المحلي. */

export type Metal = 'gold' | 'silver';
export type Currency = 'SAR' | 'USD';

/** غرامات في الأونصة الترويّة (ثابت فيزيائي، ليس قيمة سوقية). */
export const TROY_OUNCE_GRAMS = 31.1035;

/** سعر الغرام الصافي بالريال من سعر الأونصة بالدولار. */
export function gramPriceSar(usdPerOz: number, usdSar: number): number {
  return (usdPerOz * usdSar) / TROY_OUNCE_GRAMS;
}

export interface MetalRow {
  badge: string;
  label: string;
  /** السعر بالريال. */
  priceSar: number;
  /** نسبة النقاء لشريط التقدم. */
  purityPct: number;
  unit: string;
}

/** صفوف جدول العيارات كما في التصميم. */
export function metalRows(metal: Metal, usdPerOz: number, usdSar: number): MetalRow[] {
  const gram = gramPriceSar(usdPerOz, usdSar);
  if (metal === 'gold') {
    return [
      { badge: '24', label: 'ذهب عيار 24', priceSar: gram, purityPct: 100, unit: 'للغرام' },
      { badge: '22', label: 'ذهب عيار 22', priceSar: (gram * 22) / 24, purityPct: 91.7, unit: 'للغرام' },
      { badge: '21', label: 'ذهب عيار 21', priceSar: (gram * 21) / 24, purityPct: 87.5, unit: 'للغرام' },
      { badge: '18', label: 'ذهب عيار 18', priceSar: (gram * 18) / 24, purityPct: 75, unit: 'للغرام' },
    ];
  }
  return [
    { badge: '999', label: 'فضة نقاء 999', priceSar: gram * 0.999, purityPct: 99.9, unit: 'للغرام' },
    { badge: '925', label: 'فضة إسترليني 925', priceSar: gram * 0.925, purityPct: 92.5, unit: 'للغرام' },
    { badge: '1oz', label: 'أونصة فضة 999', priceSar: usdPerOz * usdSar * 0.999, purityPct: 99.9, unit: 'للأونصة' },
    { badge: '1kg', label: 'سبيكة 1 كغ', priceSar: gram * 1000 * 0.999, purityPct: 99.9, unit: 'للسبيكة' },
  ];
}

/** يحوّل سعراً بالريال إلى العملة المختارة. */
export function inCurrency(priceSar: number, currency: Currency, usdSar: number): number {
  return currency === 'SAR' ? priceSar : priceSar / usdSar;
}

/** تنسيق سعر صف: بدون كسور فوق 1000 كما في التصميم. */
export function rowPriceText(priceSar: number, currency: Currency, usdSar: number): string {
  const v = inCurrency(priceSar, currency, usdSar);
  const digits = v > 1000 ? 0 : 2;
  const num = v.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
  return currency === 'SAR' ? `${num} ر.س` : `$${num}`;
}

export function goldSilverRatio(gold: number, silver: number): number {
  return gold / silver;
}

/** سعر غرام معدن بنقاء معيّن بالريال. */
export function metalUnitValueSar(metal: Metal, usdPerOz: number, usdSar: number, purity: number, unit: 'gram' | 'oz'): number {
  const perGram = gramPriceSar(usdPerOz, usdSar) * purity;
  return unit === 'gram' ? perGram : perGram * TROY_OUNCE_GRAMS;
}
