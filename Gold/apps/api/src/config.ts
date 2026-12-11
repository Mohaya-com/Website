/** تحميل ملفات الإعداد القابلة للتعديل والتحقق من شكلها الأساسي. */
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import type { DriverParams, ForecastParams, LevelParams, SectorProfile, StockParams, SessionDef } from '@meyar/core';

const read = (dir: string, name: string): unknown => JSON.parse(readFileSync(join(dir, name), 'utf8'));

export const CONFIG_FILES = ['app.json', 'model.json', 'sectors.json', 'universe.json', 'events.json', 'portfolio.json', 'sentiment.json', 'assistant.json', 'corporate.json'];

/** آخر تعديل لملفات الإعداد (يظهر وقتاً لمصدر "ملف الإعداد"). */
export function configMtime(dir: string): number {
  return Math.max(...CONFIG_FILES.map((f) => statSync(join(dir, f)).mtimeMs));
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** يدمج طبقة فوق الإعداد: الكائنات تُدمج بعمق والمصفوفات والقيم تُستبدل. */
export function mergeDeep<T>(base: T, over: unknown): T {
  if (!isObj(base) || !isObj(over)) return (over === undefined ? base : over) as T;
  const out: Record<string, unknown> = { ...base };
  for (const [k, v] of Object.entries(over)) {
    if (k === '$comment') continue;
    out[k] = isObj(v) && isObj(out[k]) ? mergeDeep(out[k], v) : v;
  }
  return out as T;
}

const hm = z.string().regex(/^\d{2}:\d{2}$/);

const appSchema = z.object({
  timezone: z.string(),
  usdSar: z.number().positive(),
  refresh: z.object({ alertsCheckSeconds: z.number().positive() }).catchall(z.number().positive()),
  sessions: z.object({ sa: z.object({ name: z.string(), open: hm, close: hm, tz: z.string(), days: z.array(z.number()), indexName: z.string() }), us: z.object({ name: z.string(), open: hm, close: hm, tz: z.string(), days: z.array(z.number()) }) }),
  paper: z.object({ virtualCapital: z.number().positive() }),
  levels: z.object({ gold: z.any(), silver: z.any() }),
  alerts: z.object({
    spikePct: z.number().positive(),
    spikeWindowMinutes: z.number().positive(),
    beforeEventMinutes: z.number().positive(),
    morningTime: hm,
    picksLeadMinutes: z.number(),
    surpriseAbs: z.number().positive(),
    releaseDelayMinutes: z.number().nonnegative(),
    releaseWindowMinutes: z.number().positive(),
    zoneEnterPct: z.number().positive(),
    zoneMinStrength: z.number().int().min(1).max(3),
    morningWindowMinutes: z.number().positive(),
    divsLookbackDays: z.number().positive(),
    newSignalHours: z.number().positive(),
    inboxLimit: z.number().int().positive(),
    inboxKeepDays: z.number().positive(),
    activeDeviceDays: z.number().positive(),
    pushTtlMinutes: z.number().positive(),
    pushMaxPerDevice: z.number().int().positive(),
    picksShown: z.number().int().positive(),
    quickPcts: z.array(z.number()).min(1).max(6),
    maxPerDevice: z.number().int().positive(),
    maxTargetRatio: z.number().gt(1),
    prefs: z.array(z.object({ key: z.string().regex(/^[a-z]+$/), title: z.string(), sub: z.string(), default: z.boolean() })).min(1),
  }),
  chart: z.object({
    timeframes: z.record(z.string(), z.object({ points: z.number().int().min(2), spanMinutes: z.number().positive(), label: z.string(), axis: z.enum(['time', 'dayMonth', 'monthYear']) })),
    eventMarker: z.array(z.string()),
    xLabels: z.number().int().min(2),
  }),
  sources: z.record(z.string(), z.unknown()),
  launchDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  assistant: z.object({ flatMovePct: z.number().nonnegative() }),
  db: z.object({ connectTimeoutSeconds: z.number().positive() }),
  access: z.object({ cookieDays: z.number().positive() }),
  trackRecord: z.object({
    periods: z.array(z.object({ key: z.enum(['q', 'y', 'all']), label: z.string(), days: z.number().int().positive().nullable() })),
    curvePoints: z.number().int().min(2),
    latestSignals: z.number().int().positive(),
    backtestWarmupDays: z.number().int().positive(),
  }),
  widgets: z.object({
    minImpact: z.number().int().min(1).max(3),
    nearEventHours: z.number().positive(),
    sparkTimeframe: z.enum(['hour', 'day', 'week', 'month', 'year']),
  }),
}).passthrough();

export interface SourceDef {
  name: string;
  label: string;
  delay: string;
  note?: string;
  url?: string;
}

/** عناوين المصادر المجانية ورموزها (config/app.json → providers). */
export interface Providers {
  userAgent: string;
  tickKeepHours: number;
  tradingView: { scanUrl: string; spotMarket: string; spot: Record<'gold' | 'silver', string>; stockMarkets: Record<'sa' | 'us', string>; stockColumns: string[] };
  nasdaq: { historyUrl: string; funds: Record<'gold' | 'silver', string>; years: number };
  yahoo: { chartUrl: string; intraday: Record<'gold' | 'silver', string>; intradayInterval: string; intradayRange: string; stockRange: string; backfillGapMinutes: number; backfillMatchMinutes: number };
  fred: { csvUrl: string; years: number; fedYears: number; series: Record<'dollar' | 'realYield' | 'us10y' | 'brent' | 'gvz' | 'cpiCore' | 'cpiHeadline', string>; fedLower: string; fedUpper: string; fedProjection: string };
  cftc: { url: string; gold: string; weeks: number };
  fomc: { url: string };
  bls: { cpiUrl: string };
}

export interface UniverseStock {
  id: string;
  name: string;
  short: string;
  market: 'sa' | 'us';
  sector: string;
  tv: string;
  nasdaq?: string;
  yahoo?: string;
  exchange?: string;
}

export interface AppConfig {
  app: z.infer<typeof appSchema> & {
    sessions: { sa: SessionDef & { name: string; indexName: string }; us: SessionDef & { name: string } };
    levels: { gold: LevelParams; silver: LevelParams };
    sources: Record<string, SourceDef>;
    providers: Providers;
  };
  model: {
    forecast: ForecastParams;
    drivers: DriverParams;
    regime: { window: number; trendEr: number; shockMultiple: number; shockLookback: number; shockEventHours: number };
    stocks: StockParams & { sensitivityWindowDays: number };
    signals: { enterScore: number; holdDays: number; stopAtr: number; targetAtr: number; costBps: number; supportBouncePct: number };
    sentiment: { weights: Record<string, number>; cotNeutralBand: [number, number]; markerScale: number; labels: { max: number; label: string }[] };
    impliedMove: { unusualRatio: number; medianWindowDays: number; barMaxPct: number; maxShown: number };
  };
  sectors: Record<string, SectorProfile>;
  universe: { stocks: UniverseStock[]; sensitivityRows: string[]; indices: Record<string, { tv: string; name: string; yahoo?: string }> };
  events: any;
  portfolio: any;
  sentiment: any;
  assistant: {
    suggestions: { id: string; text: string }[];
    intents: Record<string, string[][]>;
    texts: { saPeg: string; fallback: string };
    actions: Record<string, { label: string; href: string }>;
  };
  corporate: {
    dividends: { stock: string; amount: number; currency: 'SAR' | 'USD'; announced: string; note?: string }[];
    assemblies: { stock: string; date: string; note?: string }[];
    rows: { kind: 'dividend' | 'assembly' | 'earnings'; title: string; sub: string }[];
  };
}

export function loadConfig(dir: string): AppConfig {
  const app = appSchema.parse(read(dir, 'app.json')) as AppConfig['app'];
  const model = read(dir, 'model.json') as AppConfig['model'];
  const { $comment: _c, ...sectors } = read(dir, 'sectors.json') as Record<string, unknown>;
  const universe = read(dir, 'universe.json') as AppConfig['universe'];
  const { $comment: _s, ...sources } = (app as { sources: Record<string, unknown> }).sources;
  (app as { sources: unknown }).sources = sources;
  for (const k of ['forecast', 'drivers', 'regime', 'stocks', 'signals', 'sentiment', 'impliedMove'] as const) {
    if (!(k in model)) throw new Error(`model.json: القسم ${k} مفقود`);
  }
  return {
    app,
    model,
    sectors: sectors as Record<string, SectorProfile>,
    universe,
    events: read(dir, 'events.json'),
    portfolio: read(dir, 'portfolio.json'),
    sentiment: read(dir, 'sentiment.json'),
    assistant: read(dir, 'assistant.json') as AppConfig['assistant'],
    corporate: read(dir, 'corporate.json') as AppConfig['corporate'],
  };
}
