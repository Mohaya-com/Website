/** أشكال البيانات بين الخادم والواجهة. */
import type { Metal } from './metals';
import type { EventCategory, EventType } from './events';
import type { Category, CategoryDef, ValuedHolding } from './portfolio';

export type Timeframe = 'hour' | 'day' | 'week' | 'month' | 'year';
export type DataMode = 'live' | 'fixture';

export interface SourceRef {
  key: string;
  name: string;
  label: string;
  delay: string;
  note?: string;
  url?: string;
  asOf: string | null;
  ok: boolean;
}

export interface Meta {
  mode: DataMode;
  now: string;
  sources: SourceRef[];
}

export interface SpotDTO {
  metal: Metal;
  price: number;
  at: string;
  prevClose: number | null;
  changePct: number | null;
}

export interface LiveDTO {
  mode: DataMode;
  now: string;
  usdSar: number;
  gold: SpotDTO | null;
  silver: SpotDTO | null;
  ratio: number | null;
  source: SourceRef;
}

export interface HistoryDTO {
  metal: Metal;
  tf: Timeframe;
  label: string;
  values: number[];
  times: string[];
  xLabels: string[];
  event: { index: number; label: string } | null;
  first: number;
  last: number;
  change: number;
  changePct: number;
  high: number;
  low: number;
  source: SourceRef;
}

export interface LevelDTO {
  price: number;
  kind: 'resistance' | 'support';
  label: string;
  strength: 1 | 2 | 3;
  touches: number;
}

export interface BannerDTO {
  kind: 'result' | 'upcoming';
  title: string;
  text: string;
  eventId: string;
}

export interface HomeDTO {
  meta: Meta;
  headerDate: string;
  banner: BannerDTO | null;
  levels: Record<Metal, { resistance: LevelDTO | null; support: LevelDTO | null }>;
  usdSar: number;
  unread: number;
}

export interface EventRowDTO {
  k: string;
  v: string;
}

export interface EventScenarioDTO {
  name: string;
  note: string;
  dir: -1 | 0 | 1;
  strength: 1 | 2 | 3;
}

export interface EventDTO {
  id: string;
  type: EventType;
  category: EventCategory;
  impact: 1 | 2 | 3;
  title: string;
  short: string;
  startsAt: string;
  status: 'upcoming' | 'released';
  day: string;
  month: string;
  when: string;
  whenUtc: string;
  rows: EventRowDTO[];
  scenarios: EventScenarioDTO[];
  note: string;
  pricedMovePct: number | null;
  typicalMovePct: number | null;
  unusual: boolean;
  goldMovePct: number | null;
}

export interface EventsDTO {
  meta: Meta;
  upcoming: EventDTO[];
  past: EventDTO[];
  remindMinutes: number;
  reminders: string[];
}

export interface DriverDTO {
  id: string;
  title: string;
  dir: -1 | 0 | 1;
  weight: number;
  why: string;
}

export interface ForecastHorizonDTO {
  key: 'week' | 'month' | 'q';
  name: string;
  days: number;
  median: number;
  lo50: number;
  hi50: number;
  lo80: number;
  hi80: number;
  score: number;
  confidence: number;
  label: string;
  expPct: number;
}

export interface RegimeDTO {
  kind: 'up' | 'down' | 'range';
  label: string;
  note: string;
}

export interface TrackSummaryDTO {
  label: string;
  hit: number;
  pf: number | null;
  maxDD: number;
  n: number;
}

export interface ForecastDTO {
  meta: Meta;
  last: number;
  hist: number[];
  regime: RegimeDTO;
  horizons: ForecastHorizonDTO[];
  drivers: DriverDTO[];
  track: TrackSummaryDTO | null;
  updatedAt: string;
}

export interface TrackPeriodDTO {
  key: 'q' | 'y' | 'all';
  label: string;
  from: string;
  hit: number;
  pf: number | null;
  maxDD: number;
  n: number;
  strategy: number;
  buyHold: number;
  stCurve: number[];
  bhCurve: number[];
  insight: string;
  backtestShare: number;
}

export interface TrackSignalDTO {
  id: string;
  title: string;
  sub: string;
  returnPct: number | null;
  source: 'live' | 'backtest';
}

export interface TrackRecordDTO {
  meta: Meta;
  periods: TrackPeriodDTO[];
  regimes: { kind: 'up' | 'down' | 'range'; name: string; hit: number | null; n: number }[];
  signals: TrackSignalDTO[];
  launchDate: string;
  rules: { holdDays: number; stopAtr: number; targetAtr: number; costBps: number };
}

export interface AlertDTO {
  id: string;
  metal: Metal;
  dir: 'up' | 'down';
  target: number;
  on: boolean;
  createdAt: string;
  triggeredAt: string | null;
  triggeredPrice: number | null;
  /** المسافة من السعر الحالي (%) أو null إن لم يتوفر السعر. */
  distancePct: number | null;
}

export interface AlertPrefDTO {
  key: string;
  title: string;
  sub: string;
  on: boolean;
}

/** إشعار في صندوق التطبيق. */
export interface NotificationDTO {
  id: string;
  kind: string;
  title: string;
  body: string;
  url: string | null;
  createdAt: string;
  read: boolean;
}

export interface NotificationsDTO {
  items: NotificationDTO[];
  unread: number;
}

export interface AlertsDTO {
  meta: Meta;
  prices: Partial<Record<Metal, number>>;
  alerts: AlertDTO[];
  prefs: AlertPrefDTO[];
  activeCount: number;
  quickPcts: number[];
  pushKey: string | null;
}

export interface SessionDTO {
  market: 'sa' | 'us';
  name: string;
  /** "10:00 – 15:00" بتوقيت الرياض. */
  label: string;
  times: [string, string, string];
  state: 'open' | 'later' | 'closed';
  stateText: string;
  note: string;
}

export interface StockDTO {
  id: string;
  rank: number;
  name: string;
  ticker: string;
  market: 'sa' | 'us';
  sector: string;
  currency: 'SAR' | 'USD';
  last: number | null;
  score: number;
  /** مستوى الدرجة لحلقة التقييم (0 أعلاها)، من ringTiers في الإعداد. */
  tier: number;
  confidence: number;
  expPct: number;
  tgtPct: number;
  stopPct: number;
  rr: number;
  tag: string;
  reasons: string[];
  risk: string;
  parts: { event: number; momentum: number; plan: number };
}

export interface CorporateRowDTO {
  kind: 'dividend' | 'assembly' | 'earnings';
  title: string;
  sub: string;
}

export interface StocksDTO {
  meta: Meta;
  sessions: SessionDTO[];
  drivers: string[];
  strong: string[];
  weak: string[];
  items: StockDTO[];
  weights: { event: number; momentum: number; plan: number };
  corporate: CorporateRowDTO[];
  asOf: string | null;
}

export interface RadarDTO {
  eventId: string;
  tag: string;
  when: string;
  measure: string;
  expected: number;
  step: number;
  maxAbs: number;
  coefs: { name: string; perStep: number }[];
  options: { value: number; label: string; sub: string }[];
  defaultIndex: number;
  footnote: string;
}

export interface ImpliedMoveDTO {
  eventId: string;
  name: string;
  when: string;
  pct: number;
  unusual: boolean;
  lo: number;
  hi: number;
  /** نصف عرض الشريط من منتصفه (% من العرض الكلي). */
  halfWidth: number;
}

export interface ZoneDTO {
  key: string;
  kind: 'resistance' | 'support' | 'now';
  label: string;
  price: number;
  strength: 0 | 1 | 2 | 3;
  /** للصف الحالي: نص مثل "بعد قرار الفيدرالي"، ولغيره المسافة %. */
  distPct: number | null;
  sub: string | null;
  dir: 'up' | 'down' | null;
  alertId: string | null;
}

export interface SensitivityRowDTO {
  id: string;
  name: string;
  oil: number | null;
  rates: number | null;
  dollar: number | null;
}

export interface SentimentItemDTO {
  id: string;
  name: string;
  note: string;
  value: string;
  dir: -1 | 0 | 1;
  asOf: string | null;
  source: string;
}

export interface OpportunitiesDTO {
  meta: Meta;
  regime: { kind: 'up' | 'down' | 'range'; title: string; note: string };
  radar: RadarDTO | null;
  current: number | null;
  moves: ImpliedMoveDTO[];
  zones: ZoneDTO[];
  sensitivity: { windowDays: number; rows: SensitivityRowDTO[] };
  sentiment: { label: string; markerPct: number; items: SentimentItemDTO[] };
  sourcesNote: string;
  updatedAt: string;
}

export type HoldingAsset = { type: 'metal'; metal: Metal; purity: number; unit: 'gram' | 'oz' } | { type: 'stock'; id: string } | { type: 'cash' };

export interface HoldingDTO extends ValuedHolding {
  category: Category;
  asset: HoldingAsset;
  qty: number;
  /** سعر الوحدة بالريال (غرام أو سهم)، null للنقد أو عند غياب السعر. */
  unitPrice: number | null;
}

export interface ScenarioDTO {
  key: string;
  label: string;
  outcomes: string[];
  sens: Record<string, number[]>;
}

export interface SizingInstrumentDTO {
  key: 'gold' | 'stock';
  label: string;
  unit: string;
  entry: number;
  stop: number;
  hint: string;
}

export interface PortfolioDTO {
  meta: Meta;
  mode: 'real' | 'paper';
  /** أسعار الأونصة التي قُيّمت بها المعادن، كي تعيد الواجهة التقييم مع كل سعر لحظي. */
  spot: { gold: number | null; silver: number | null };
  holdings: HoldingDTO[];
  categories: CategoryDef[];
  exposure: { scenario: string; title: string; time: string; note: string } | null;
  scenarios: ScenarioDTO[];
  sizing: { riskPct: number; maxRiskWarnPct: number; instruments: SizingInstrumentDTO[] };
  paper: { capital: number; cash: number; rank: number | null; of: number; tradePct: number } | null;
  assets: {
    metals: { key: string; label: string; short: string; metal: Metal; purity: number; unitPrice: number | null }[];
    stocks: { id: string; name: string; market: 'sa' | 'us'; unitPrice: number | null }[];
  };
  pricesNote: string;
  updatedAt: string;
}

export interface AssistantDTO {
  meta: Meta;
  suggestions: { id: string; text: string }[];
}

export interface AssistantAnswerDTO {
  intent: string | null;
  text: string;
  sources: string[];
  action: { label: string; href: string } | null;
}

export interface WidgetMetalDTO {
  metal: Metal;
  price: number;
  prevClose: number | null;
  changePct: number | null;
  /** قيم الخط الصغير (فترة sparkTimeframe). */
  spark: number[];
  /** أقرب دعم ومقاومة: حلقة شاشة القفل تعرض موقع السعر بينهما. */
  support: number | null;
  resistance: number | null;
}

export interface WidgetEventDTO {
  id: string;
  short: string;
  label: string;
  tag: string;
  impact: 1 | 2 | 3;
  startsAt: string;
  /** وقت الصدور بتوقيت الرياض HH:MM. */
  time: string;
  expected: { label: string; value: string }[];
  /** القيمة المتوقعة الرئيسية لساعة اليد، أو null إن لم تتوفر. */
  primary: string | null;
}

export interface WidgetsDTO {
  meta: Meta;
  gold: WidgetMetalDTO | null;
  silver: WidgetMetalDTO | null;
  event: WidgetEventDTO | null;
  nearEventHours: number;
  updatedAt: string;
}
