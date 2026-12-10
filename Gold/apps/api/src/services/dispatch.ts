/**
 * موزّع التنبيهات: يفحص دورياً التذكيرات المستحقة وشروط تنبيهات الأحداث (قبل الحدث، الصدور، المفاجأة،
 * الحركة الحادة، مناطق الدعم والمقاومة، قائمة الأسهم، الملخص الصباحي، التوزيعات)، ويرسل لكل جهاز مرة واحدة.
 * منع التكرار بمفتاح ثابت لكل مناسبة (فهرس فريد في القاعدة)، فالتذكير وتنبيه "قبل الحدث" لا يصلان مرتين.
 * إشعارات الإشارات والمناطق والأسهم تحمل دائماً "تحليل آلي لأغراض المعلومات".
 */
import { and, eq, gte, isNull, lte, sql } from 'drizzle-orm';
import { computeLevels, fmtDayMonth, fmtNum, fmtTime, pct, sessionWindow, zonedParts, zonedToUtc, RIYADH_TZ, type Metal } from '@meyar/core';
import type { Ctx } from '../context';
import { alertPrefs, devices, eventReminders, holdings, notifications } from '../db/schema';
import { durText } from './alerts';
import { buildCalendar, priceAt, resultSummary, type CalendarEvent } from './events';
import { createNotification, devicesWithKey, pruneNotifications } from './notify';
import { syncSignals } from './signals';
import { stocksView } from './stocks';

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const NAME: Record<Metal, string> = { gold: 'الذهب', silver: 'الفضة' };
const usd = (m: Metal, v: number) => '$' + fmtNum(v, m === 'gold' ? 0 : 2);
export const INFO_LABEL = 'تحليل آلي لأغراض المعلومات، وليس توصية';

interface Candidate {
  pref: string;
  key: string;
  title: string;
  body: string;
  url: string;
  /** يقصر الإرسال على هذه الأجهزة (مثل حاملي السهم). */
  only?: Set<string>;
  after?: () => void;
}

interface State {
  lastSpike: Partial<Record<Metal, number>>;
  version: number;
  lastPrune: number;
}
const states = new WeakMap<Ctx, State>();

function ymd(t: number): string {
  const p = zonedParts(t);
  return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
}

/** نص "قبل الحدث": العنوان والتفاصيل بتوقيت الرياض مع الوقت الأصلي بـ UTC. */
function beforeText(title: string, at: number, now: number, ev?: CalendarEvent) {
  const mins = Math.max(1, Math.round((at - now) / MIN));
  return {
    title: `${title} بعد ${durText(mins)}`,
    body: `الساعة ${fmtTime(at)} بتوقيت الرياض (${ev?.whenUtc ?? fmtTime(at, 'UTC') + ' UTC'})${ev?.pricedMovePct != null ? ` · الحركة المسعّرة للذهب ±${fmtNum(ev.pricedMovePct, 1)}%` : ''}`,
  };
}

/** التذكيرات التي طلبها المستخدم لحدث بعينه. */
async function dueReminders(ctx: Ctx, cal: CalendarEvent[], device?: string): Promise<number> {
  const now = ctx.clock.now();
  const beforeMs = ctx.cfg.app.alerts.beforeEventMinutes * MIN;
  const due = await ctx.db
    .select()
    .from(eventReminders)
    .where(and(isNull(eventReminders.sentAt), lte(eventReminders.remindAt, new Date(now)), device ? eq(eventReminders.deviceId, device) : undefined));
  let sent = 0;
  for (const r of due) {
    const ev = cal.find((e) => e.id === r.eventId);
    const at = ev?.at ?? r.startsAt.getTime();
    const where = and(eq(eventReminders.deviceId, r.deviceId), eq(eventReminders.eventId, r.eventId), isNull(eventReminders.sentAt));
    // إن تأجل موعد الحدث في المصدر نؤجل التذكير معه
    if (at - beforeMs > now + MIN) {
      await ctx.db.update(eventReminders).set({ remindAt: new Date(at - beforeMs), startsAt: new Date(at) }).where(where);
      continue;
    }
    if (at > now) {
      const t = beforeText(ev?.title ?? r.eventTitle, at, now, ev);
      if (await createNotification(ctx, r.deviceId, { kind: 'before', ...t, url: '/events', dedupeKey: `event:${r.eventId}:before` })) sent++;
    }
    await ctx.db.update(eventReminders).set({ sentAt: new Date(now) }).where(where);
  }
  return sent;
}

function eventCandidates(ctx: Ctx, cal: CalendarEvent[]): Candidate[] {
  const now = ctx.clock.now();
  const a = ctx.cfg.app.alerts;
  const out: Candidate[] = [];
  for (const e of cal) {
    if (e.impact !== 3) continue;
    // قبل الحدث
    if (e.at > now && e.at - now <= a.beforeEventMinutes * MIN) {
      out.push({ pref: 'before', key: `event:${e.id}:before`, url: '/events', ...beforeText(e.title, e.at, now, e) });
    }
    const since = now - e.at;
    if (e.at > now || since < a.releaseDelayMinutes * MIN || since > a.releaseWindowMinutes * MIN) continue;
    // لحظة الصدور: النتيجة إن أكدها المصدر، وإلا عنوان محايد مع أثر السعر
    const r = resultSummary(e);
    const confirmed = e.type === 'fomc' ? /^(رفع|خفض|تثبيت)/.test(e.rows.find((x) => x.k === 'الفعلي')?.v ?? '') : Object.values(e.actual).some((v) => v !== null);
    const def = ctx.cfg.events.types[e.type] as { widget?: { expected: { field: string; label: string }[]; primary?: string } } | undefined;
    const fields = [...(def?.widget?.expected ?? [])].sort((x, y) => Number(y.field === def?.widget?.primary) - Number(x.field === def?.widget?.primary));
    const main = fields.find((f) => typeof e.actual[f.field] === 'number');
    const actualText = main ? `${main.label.replace(/\s*المتوقع$/, '')} ${pct(e.actual[main.field]!, 1, '+')}${typeof e.expect[main.field] === 'number' ? ` مقابل ${pct(e.expect[main.field] as number, 1, '+')} متوقع` : ''} · ` : '';
    out.push({
      pref: 'release',
      key: `event:${e.id}:release`,
      title: confirmed ? r.title : `${e.short}: صدرت النتيجة`,
      body: actualText + r.text,
      url: '/events',
    });
    // مفاجأة: ابتعاد القراءة عن المتوقع بـ surpriseAbs نقطة مئوية فأكثر
    for (const f of fields) {
      const act = e.actual[f.field];
      const exp = e.expect[f.field];
      if (typeof act !== 'number' || typeof exp !== 'number') continue;
      const diff = Math.round((act - exp) * 100) / 100;
      if (Math.abs(diff) + 1e-9 < a.surpriseAbs) continue;
      const name = f.label.replace(/\s*المتوقع$/, '');
      out.push({
        pref: 'surprise',
        key: `event:${e.id}:surprise`,
        title: `مفاجأة في ${e.short}: ${name} ${pct(act, 1, '+')} مقابل ${pct(exp, 1, '+')} متوقع`,
        body: `${diff > 0 ? 'أعلى' : 'أقل'} من المتوقع بـ ${fmtNum(Math.abs(diff), 1)} نقطة · ${r.text}`,
        url: '/events',
      });
      break;
    }
  }
  return out;
}

/** حركة حادة: تغير السعر خلال نافذة spikeWindowMinutes يتجاوز spikePct. */
function spikeCandidates(ctx: Ctx, st: State): Candidate[] {
  const a = ctx.cfg.app.alerts;
  const win = a.spikeWindowMinutes * MIN;
  const now = ctx.clock.now();
  const out: Candidate[] = [];
  for (const m of ['gold', 'silver'] as const) {
    const ticks = ctx.store.get().ticks[m];
    const last = ticks[ticks.length - 1];
    if (!last || now - last.at > win || ticks[0]!.at > last.at - win) continue;
    const ref = priceAt(ticks, last.at - win);
    if (!ref) continue;
    const chg = (last.price / ref - 1) * 100;
    if (Math.abs(chg) < a.spikePct) continue;
    if ((st.lastSpike[m] ?? 0) + win > last.at) continue;
    out.push({
      pref: 'spike',
      key: `spike:${m}:${Math.floor(last.at / win)}`,
      title: `${NAME[m]} ${chg < 0 ? 'هبط' : 'صعد'} ${fmtNum(Math.abs(chg), 1)}% خلال ${durText(a.spikeWindowMinutes)}`,
      body: `السعر الآن ${usd(m, last.price)} · كان ${usd(m, ref)}`,
      url: '/',
      after: () => (st.lastSpike[m] = last.at),
    });
  }
  return out;
}

/**
 * المستويات القوية كما كانت قبل حركة اليوم (محسوبة من إغلاق الأمس): المستوى القريب من السعر الحالي
 * يُستبعد من حساب اللحظة نفسها، فنقيس الاقتراب من المستويات التي كان المستخدم يراها.
 */
export function zoneLevels(ctx: Ctx) {
  const s = ctx.store.get();
  const q = s.spot.gold;
  if (!q) return [];
  return computeLevels(s.daily.gold, q.prevClose ?? q.price, ctx.cfg.app.levels.gold).filter((l) => l.strength >= ctx.cfg.app.alerts.zoneMinStrength);
}

/** دخول السعر منطقة دعم أو مقاومة قوية (كما في شاشة الفرص). */
function zoneCandidates(ctx: Ctx): Candidate[] {
  const spot = ctx.store.get().spot.gold?.price;
  if (!spot) return [];
  const day = ymd(ctx.clock.now());
  return zoneLevels(ctx)
    .filter((l) => (Math.abs(spot - l.price) / l.price) * 100 <= ctx.cfg.app.alerts.zoneEnterPct)
    .map((l) => ({
      pref: 'zone',
      key: `zone:gold:${l.kind}:${Math.round(l.price)}:${day}`,
      title: `الذهب عند ${l.label} ${usd('gold', l.price)}`,
      body: `السعر ${usd('gold', spot)} داخل ${l.kind === 'support' ? 'منطقة الشراء' : 'منطقة البيع'} في شاشة الفرص · ${INFO_LABEL}`,
      url: '/opportunities',
    }));
}

/** قائمة الأسهم قبل افتتاح كل سوق بـ picksLeadMinutes. لا علاقة لها بالذهب. */
function picksCandidates(ctx: Ctx): Candidate[] {
  const a = ctx.cfg.app.alerts;
  const now = ctx.clock.now();
  const out: Candidate[] = [];
  let view: ReturnType<typeof stocksView> | null = null;
  for (const market of ['sa', 'us'] as const) {
    const def = ctx.cfg.app.sessions[market];
    const w = sessionWindow(def, new Date(now));
    const open = w.open.getTime();
    if (!w.isTradingDay || now < open - a.picksLeadMinutes * MIN || now >= open) continue;
    view ??= stocksView(ctx);
    const names = view.items.filter((x) => x.market === market).slice(0, a.picksShown).map((x) => x.name);
    if (!names.length) continue;
    out.push({
      pref: 'picks',
      key: `picks:${market}:${ymd(now)}`,
      title: `قائمة ${def.name} اليوم · تفتح ${w.openText}`,
      body: `الأعلى في الترتيب الآلي: ${names.join('، ')} · ${INFO_LABEL}`,
      url: '/stocks',
    });
  }
  return out;
}

/** الملخص الصباحي في morningTime بتوقيت الرياض. */
function morningCandidates(ctx: Ctx, cal: CalendarEvent[]): Candidate[] {
  const a = ctx.cfg.app.alerts;
  const now = ctx.clock.now();
  const p = zonedParts(now);
  const [h, m] = a.morningTime.split(':').map(Number) as [number, number];
  const start = zonedToUtc(p.year, p.month, p.day, h, m, RIYADH_TZ).getTime();
  if (now < start || now >= start + a.morningWindowMinutes * MIN) return [];
  const s = ctx.store.get();
  const parts: string[] = [];
  for (const metal of ['gold', 'silver'] as const) {
    const q = s.spot[metal];
    if (q) parts.push(`${NAME[metal]} ${usd(metal, q.price)}${q.prevClose ? ` (${pct((q.price / q.prevClose - 1) * 100, 1, '+')})` : ''}`);
  }
  const today = cal.find((e) => e.impact === 3 && e.at > now && ymd(e.at) === ymd(now));
  if (today) parts.push(`اليوم: ${today.short} ${fmtTime(today.at)}`);
  if (!parts.length) return [];
  return [{ pref: 'morning', key: `morning:${ymd(now)}`, title: 'ملخص الصباح', body: parts.join(' · '), url: '/' }];
}

/** إعلانات التوزيعات الحديثة لأسهم محفظة الجهاز. */
async function divCandidates(ctx: Ctx): Promise<Candidate[]> {
  const now = ctx.clock.now();
  const since = ymd(now - ctx.cfg.app.alerts.divsLookbackDays * DAY);
  const out: Candidate[] = [];
  for (const d of ctx.cfg.corporate.dividends) {
    if (d.announced < since) continue;
    const st = ctx.cfg.universe.stocks.find((x) => x.id === d.stock);
    if (!st) continue;
    const rows = await ctx.db
      .select({ d: holdings.deviceId })
      .from(holdings)
      .where(sql`${holdings.asset}->>'type' = 'stock' and ${holdings.asset}->>'id' = ${d.stock}`);
    if (!rows.length) continue;
    out.push({
      pref: 'divs',
      key: `div:${d.stock}:${d.announced}`,
      title: `${st.short} · توزيع نقدي ${fmtNum(d.amount, 2)} ${d.currency === 'SAR' ? 'ريال' : 'دولار'} للسهم`,
      body: `أُعلن ${fmtDayMonth(d.announced)}${d.note ? ' · ' + d.note : ''}`,
      url: '/stocks',
      only: new Set(rows.map((r) => r.d)),
    });
  }
  return out;
}

/** إشارات النموذج الحية الجديدة (تُحفظ في السجل أولاً). */
async function signalCandidates(ctx: Ctx, st: State): Promise<Candidate[]> {
  if (st.version === ctx.store.version) return [];
  st.version = ctx.store.version;
  const fresh = await syncSignals(ctx);
  const now = ctx.clock.now();
  return fresh
    .filter((s) => now - Date.parse(s.issuedAt) <= ctx.cfg.app.alerts.newSignalHours * HOUR)
    .map((s) => ({
      pref: 'zone',
      key: `signal:${s.id}`,
      title: `إشارة ${s.side === 'buy' ? 'شراء' : 'بيع'} آلية · ${NAME[s.asset]}`,
      body: `${s.title} عند ${usd(s.asset, s.price)} · ${INFO_LABEL}`,
      url: '/track-record',
    }));
}

/** الأجهزة النشطة التي فعّلت التفضيل (أو تركته على قيمته الافتراضية). */
async function audience(ctx: Ctx, key: string): Promise<string[]> {
  const def = ctx.cfg.app.alerts.prefs.find((p) => p.key === key);
  if (!def) return [];
  const since = new Date(ctx.clock.now() - ctx.cfg.app.alerts.activeDeviceDays * DAY);
  const devs = await ctx.db.select({ id: devices.id }).from(devices).where(gte(devices.lastSeenAt, since));
  const rows = await ctx.db.select({ d: alertPrefs.deviceId, on: alertPrefs.enabled }).from(alertPrefs).where(eq(alertPrefs.key, key));
  const set = new Map(rows.map((r) => [r.d, r.on]));
  return devs.map((d) => d.id).filter((id) => set.get(id) ?? def.default);
}

async function initState(ctx: Ctx): Promise<State> {
  const st: State = { lastSpike: {}, version: -1, lastPrune: 0 };
  for (const m of ['gold', 'silver'] as const) {
    const [r] = await ctx.db
      .select({ at: sql<Date | string | null>`max(${notifications.createdAt})` })
      .from(notifications)
      .where(and(eq(notifications.kind, 'spike'), sql`${notifications.dedupeKey} like ${`spike:${m}:%`}`));
    if (r?.at) st.lastSpike[m] = new Date(r.at).getTime();
  }
  states.set(ctx, st);
  return st;
}

/** دورة واحدة: يعيد عدد الإشعارات المرسلة. device يقصرها على جهاز واحد (أداة الاختبارات الشاملة). */
export async function runDispatch(ctx: Ctx, opts: { device?: string } = {}): Promise<number> {
  const st = states.get(ctx) ?? (await initState(ctx));
  const cal = buildCalendar(ctx);
  let sent = await dueReminders(ctx, cal, opts.device);
  const candidates = [
    ...eventCandidates(ctx, cal),
    ...spikeCandidates(ctx, st),
    ...zoneCandidates(ctx),
    ...picksCandidates(ctx),
    ...morningCandidates(ctx, cal),
    ...(await divCandidates(ctx)),
    ...(await signalCandidates(ctx, st)),
  ];
  const audiences = new Map<string, string[]>();
  for (const c of candidates) {
    if (!audiences.has(c.pref)) audiences.set(c.pref, await audience(ctx, c.pref));
    const already = await devicesWithKey(ctx, c.key);
    for (const d of audiences.get(c.pref)!) {
      if (already.has(d) || (c.only && !c.only.has(d)) || (opts.device && d !== opts.device)) continue;
      if (await createNotification(ctx, d, { kind: c.pref, title: c.title, body: c.body, url: c.url, dedupeKey: c.key })) sent++;
    }
    c.after?.();
  }
  if (ctx.clock.now() - st.lastPrune >= HOUR) {
    st.lastPrune = ctx.clock.now();
    await pruneNotifications(ctx);
  }
  return sent;
}

/** تشغيل دوري دون تداخل الدورات. */
export function startDispatcher(ctx: Ctx, opts: { everyMs?: number; onError?: (err: unknown) => void } = {}) {
  const every = opts.everyMs ?? ctx.cfg.app.refresh.alertsCheckSeconds * 1000;
  let running: Promise<unknown> | null = null;
  const tick = () => {
    if (running) return;
    running = runDispatch(ctx)
      .catch((err) => opts.onError?.(err))
      .finally(() => (running = null));
  };
  tick();
  const timer = setInterval(tick, every);
  return {
    stop: () => clearInterval(timer),
    idle: async () => {
      await running;
    },
  };
}
