/** لقطة بيانات السوق الخام التي تُبنى منها كل الشاشات، في الوضعين الحي والعينة. */
import type { Bar, DatedValue, FedTargetPoint, Metal } from '@meyar/core';

export interface Tick {
  at: number;
  price: number;
}

export interface SpotQuote {
  price: number;
  at: number;
  prevClose: number | null;
  source: string;
}

export interface StockQuote {
  id: string;
  last: number | null;
  changePct: number | null;
  atr: number | null;
  rsi: number | null;
  perfW: number | null;
  relVolume: number | null;
  avgValue: number | null;
  sma20: number | null;
  sma50: number | null;
  /** عائد التوزيعات السنوي % إن توفر. */
  dividendYield: number | null;
  asOf: number | null;
}

export interface SourceStatus {
  key: string;
  ok: boolean;
  asOf: number | null;
  error?: string;
}

export interface MacroData {
  fedTarget: FedTargetPoint[];
  fedProjection: { year: number; median: number } | null;
  /** تاريخ آخر قيمة يومية لنطاق الفائدة (لمعرفة هل شمل المصدر قرار اليوم). */
  fedAsOf: string | null;
  dollar: DatedValue[];
  realYield: DatedValue[];
  us10y: DatedValue[];
  brent: DatedValue[];
  gvz: DatedValue[];
  /** مؤشر أسعار المستهلك الشهري (مستوى المؤشر). */
  cpiCore: DatedValue[];
  cpiHeadline: DatedValue[];
}

export interface MarketSnapshot {
  mode: 'live' | 'fixture';
  spot: Partial<Record<Metal, SpotQuote>>;
  /** أسعار لحظية تصاعدياً (آخر 26 ساعة على الأقل). */
  ticks: Record<Metal, Tick[]>;
  /** شموع يومية تصاعدياً بسعر الأونصة بالدولار. */
  daily: Record<Metal, Bar[]>;
  macro: MacroData;
  stocks: Record<string, StockQuote>;
  /** إغلاقات يومية لأسهم جدول الحساسية. */
  stockCloses: Record<string, DatedValue[]>;
  /** المؤشرات: آخر قيمة، والتغير، ووقت آخر إغلاق أو تحديث. */
  indices: Record<string, { last: number | null; changePct: number | null; asOf: number | null }>;
  /** صافي مراكز الشراء للمضاربين أسبوعياً. */
  cot: DatedValue[];
  fomc: { start: string; decision: string }[];
  /** مواعيد صدور التضخم من جدول BLS (الشهر المرجعي YYYY-MM). */
  cpiReleases: { date: string; refMonth: string }[];
  sources: Record<string, SourceStatus>;
}

export function emptySnapshot(mode: MarketSnapshot['mode']): MarketSnapshot {
  return {
    mode,
    spot: {},
    ticks: { gold: [], silver: [] },
    daily: { gold: [], silver: [] },
    macro: { fedTarget: [], fedProjection: null, fedAsOf: null, dollar: [], realYield: [], us10y: [], brent: [], gvz: [], cpiCore: [], cpiHeadline: [] },
    stocks: {},
    stockCloses: {},
    indices: {},
    cot: [],
    fomc: [],
    cpiReleases: [],
    sources: {},
  };
}
