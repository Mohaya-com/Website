/**
 * اسأل معيار: إجابات محددة تُبنى من البيانات الحية نفسها التي تعرضها الشاشات، مع أسماء مصادرها ورابط للشاشة المناسبة.
 * لا يوجد نموذج لغوي: السؤال يُطابق مع نية معروفة بالكلمات المفتاحية في ملف الإعداد، وإلا تُعرض رسالة توضيحية.
 */
import {
  fedStance, fmtDayMonth, fmtNum, fmtTime, joinAr, moveCountPhrase, portfolioTotals, scenarioImpacts, zonedParts, MONTHS_AR,
  type AssistantAnswerDTO, type AssistantDTO,
} from '@meyar/core';
import type { Ctx } from '../context';
import { buildCalendar, type CalendarEvent } from './events';
import { meta, sourceRef } from './meta';
import { currentDrivers } from './model';
import { portfolioView } from './portfolio';
import { stocksView } from './stocks';

const HOUR = 3600_000;
const DAY = 24 * HOUR;

function sameDay(a: number, b: number) {
  const x = zonedParts(a);
  const y = zonedParts(b);
  return x.year === y.year && x.month === y.month && x.day === y.day;
}
const dayWord = (at: number, now: number) => (sameDay(at, now) ? 'اليوم' : sameDay(at, now - DAY) ? 'أمس' : `يوم ${fmtDayMonth(at)}`);
const sources = (ctx: Ctx, keys: string[]) => [...new Set(keys.map((k) => sourceRef(ctx, k).name))];

function goldDayPct(ctx: Ctx): number | null {
  const q = ctx.store.get().spot.gold;
  return q?.prevClose ? (q.price / q.prevClose - 1) * 100 : null;
}

function stance(ctx: Ctx) {
  return fedStance(ctx.store.get().macro.fedTarget, new Date(ctx.clock.now()), ctx.cfg.events.fomc.stanceMaxAgeDays);
}

/** نصوص الأسئلة المقترحة بعد تعويض حركة الذهب واتجاه الفائدة. */
export function assistantView(ctx: Ctx): AssistantDTO {
  const d = goldDayPct(ctx);
  const goldMove = d === null || Math.abs(d) < ctx.cfg.app.assistant.flatMovePct ? 'تحرّك' : d < 0 ? 'نزل' : 'صعد';
  const st = stance(ctx);
  const rateMove = st === 'hiking' ? 'رفع الفائدة' : st === 'cutting' ? 'خفض الفائدة' : 'قرار الفائدة';
  return {
    meta: meta(ctx, ['spot', 'fomc', 'saStocks', 'config']),
    suggestions: ctx.cfg.assistant.suggestions.map((s) => ({ id: s.id, text: s.text.replace('{goldMove}', goldMove).replace('{rateMove}', rateMove) })),
  };
}

function priceBefore(ctx: Ctx, at: number): number | null {
  let v: number | null = null;
  for (const t of ctx.store.get().ticks.gold) {
    if (t.at >= at) break;
    v = t.price;
  }
  return v;
}

function rowOf(e: CalendarEvent, k: string) {
  return e.rows.find((r) => r.k === k)?.v;
}

function whyGold(ctx: Ctx): AssistantAnswerDTO {
  const now = ctx.clock.now();
  const s = ctx.store.get();
  const price = s.spot.gold?.price;
  if (!price) return { intent: 'why-gold', text: 'سعر الذهب غير متاح الآن، حاول بعد قليل.', sources: [], action: null };
  const ev = buildCalendar(ctx)
    .filter((e) => e.status === 'released' && e.impact === 3 && now - e.at <= DAY)
    .sort((a, b) => b.at - a.at)[0];
  const parts: string[] = [];
  const keys = ['spot', 'ticks'];
  if (ev?.type === 'fomc') {
    const fed = s.macro.fedTarget;
    const cur = fed[fed.length - 1];
    const prev = fed[fed.length - 2];
    const actual = rowOf(ev, 'الفعلي') ?? '';
    const vote = rowOf(ev, 'التصويت');
    if (cur && prev && cur.upper !== prev.upper) {
      const bp = Math.round(Math.abs(cur.upper - prev.upper) * 100);
      const size = bp === 25 ? 'ربع نقطة' : bp === 50 ? 'نصف نقطة' : `${bp} نقطة أساس`;
      const verb = cur.upper > prev.upper ? 'رفع' : 'خفض';
      const range = actual.replace(/^(رفع|خفض) إلى\s*/, '');
      parts.push(`${verb} الفيدرالي ${dayWord(ev.at, now)} الفائدة ${size} إلى ${range}${vote ? (vote.includes('بالإجماع') ? ' بإجماع الأعضاء' : ` بتصويت ${vote}`) : ''}`);
    } else {
      parts.push(`ثبّت الفيدرالي ${dayWord(ev.at, now)} الفائدة${cur ? ` عند ${actual.replace(/^تثبيت عند\s*/, '')}` : ''}`);
    }
    const proj = s.macro.fedProjection;
    if (cur && proj) {
      const diff = proj.median - (cur.lower + cur.upper) / 2;
      const n = Math.round(Math.abs(diff) / 0.25);
      parts[0] += n === 0 ? `، وأشار إلى تثبيتها في ${proj.year}` : `، وأشار ${moveCountPhrase(n, diff > 0)} في ${proj.year}`;
    }
    parts[0] += '.';
    keys.push('fomc');
  } else if (ev) {
    parts.push(`صدر ${ev.short} ${dayWord(ev.at, now)}.`);
    keys.push('config');
  }
  const dxy = s.macro.dollar;
  if (dxy.length >= 2) {
    const a = dxy[dxy.length - 2]!.value;
    const b = dxy[dxy.length - 1]!.value;
    const p = (b / a - 1) * 100;
    if (Math.abs(p) >= ctx.cfg.app.assistant.flatMovePct) parts.push(`${p > 0 ? 'ارتفع' : 'تراجع'} مؤشر الدولار ${fmtNum(Math.abs(p), 1)}% في آخر جلسة.`);
    keys.push('macro');
  }
  const before = ev ? priceBefore(ctx, ev.at) : null;
  if (ev && before) {
    const p = (price / before - 1) * 100;
    parts.push(`${p < 0 ? 'تراجع' : 'ارتفع'} الذهب من نحو ${fmtNum(before)} قبل ${ev.type === 'fomc' ? 'القرار' : 'صدور البيانات'} إلى ${fmtNum(price)} دولاراً الآن، أي نحو ${fmtNum(Math.abs(p), 1)}%.`);
  } else {
    const d = goldDayPct(ctx);
    if (d !== null) parts.push(`${d < 0 ? 'تراجع' : 'ارتفع'} الذهب ${fmtNum(Math.abs(d), 1)}% منذ إغلاق أمس إلى ${fmtNum(price)} دولاراً.`);
    const top = currentDrivers(ctx).slice(0, 2).map((x) => x.title);
    parts.push(`لم يصدر حدث عالي التأثير خلال آخر 24 ساعة${top.length ? `، وأبرز العوامل في نموذج معيار الآن: ${joinAr(top)}` : ''}.`);
    keys.push('macro');
  }
  return { intent: 'why-gold', text: parts.join(' '), sources: sources(ctx, keys), action: ctx.cfg.assistant.actions['why-gold'] ?? null };
}

async function ratesPortfolio(ctx: Ctx, deviceId: string | null): Promise<AssistantAnswerDTO> {
  const p = await portfolioView(ctx, deviceId, 'real');
  const total = portfolioTotals(p.holdings).total;
  const sc = p.scenarios.find((x) => x.key === 'fomc');
  const action = ctx.cfg.assistant.actions['rates-portfolio'] ?? null;
  if (!total || !sc) return { intent: 'rates-portfolio', text: 'أضف مقتنياتك في المحفظة أولاً لأقدّر أثر الفائدة عليها.', sources: ['محفظتك'], action };
  const metals = p.holdings.filter((h) => h.category === 'gold' || h.category === 'silver').reduce((a, h) => a + h.value, 0);
  const imp = scenarioImpacts(p.holdings, sc.sens, 0);
  const sum = imp.reduce((a, b) => a + b, 0);
  const cal = buildCalendar(ctx);
  const next = cal.find((e) => e.type === 'fomc' && e.status === 'upcoming');
  const month = next ? MONTHS_AR[zonedParts(next.at).month - 1] : null;
  const outcome = sc.outcomes[0] ?? '';
  const st = stance(ctx);
  const cond = st === 'hiking' && /رفع/.test(outcome) ? `لو رفع الفيدرالي مجدداً${month ? ` في ${month}` : ''}` : `لو جاء قرار${month ? ` ${month}` : ' الفيدرالي القادم'} «${outcome}»`;
  const parts: string[] = [];
  if (metals / total >= 0.2) parts.push(`المعادن الثمينة نحو ${fmtNum((metals / total) * 100)}% من محفظتك، لذلك هي حساسة لقرارات الفائدة.`);
  parts.push(`${cond}، يقدّر المحاكي ${sum < 0 ? 'تراجع' : 'ارتفاع'} محفظتك نحو ${fmtNum(Math.abs(Math.round(sum)))} ريالاً (${sum < 0 ? '−' : '+'}${fmtNum(Math.abs((sum / total) * 100), 1)}%).`);
  const offs = p.holdings.filter((h, i) => h.category === 'stocks' && Math.sign(imp[i]!) !== 0 && Math.sign(imp[i]!) !== Math.sign(sum));
  if (offs.length) {
    const sector = ctx.cfg.sectors[offs[0]!.sensKey] as { group?: string; rates?: number } | undefined;
    const why = sector?.group && (sector.rates ?? 0) > 0 && /رفع/.test(outcome) ? ` لأن ${sector.group} تستفيد عادةً من الفائدة المرتفعة` : '';
    parts.push(`حصة ${joinAr(offs.map((h) => h.label))} تخفف الأثر${why}.`);
  }
  return { intent: 'rates-portfolio', text: parts.join(' '), sources: ['محفظتك', 'نموذج معيار'], action };
}

function nextFomc(ctx: Ctx): AssistantAnswerDTO {
  const cal = buildCalendar(ctx);
  const ev = cal.find((e) => e.type === 'fomc' && e.status === 'upcoming');
  const action = ctx.cfg.assistant.actions['next-fomc'] ?? null;
  if (!ev) return { intent: 'next-fomc', text: 'لا يوجد موعد معلن لاجتماع الفيدرالي القادم في ملف المواعيد بعد.', sources: sources(ctx, ['fomc']), action };
  const decision = ev.id.replace(/^fomc-/, '');
  const meeting = (ctx.store.get().fomc.length ? ctx.store.get().fomc : ctx.cfg.events.fomc.meetings).find((m: { decision: string }) => m.decision === decision) as { start: string; decision: string } | undefined;
  const dp = zonedParts(ev.at);
  const day = (iso: string) => Number(iso.slice(8, 10));
  const mon = (iso: string) => MONTHS_AR[Number(iso.slice(5, 7)) - 1]!;
  const days = meeting
    ? meeting.start.slice(5, 7) === decision.slice(5, 7)
      ? `يومي ${day(meeting.start)} و${day(decision)} ${mon(decision)} ${decision.slice(0, 4)}`
      : `يومي ${day(meeting.start)} ${mon(meeting.start)} و${day(decision)} ${mon(decision)} ${decision.slice(0, 4)}`
    : `يوم ${fmtDayMonth(ev.at)} ${dp.year}`;
  const period = dp.hour >= 17 || dp.hour < 3 ? 'مساء ' : dp.hour >= 12 ? 'بعد ظهر ' : 'صباح ';
  const press = rowOf(ev, 'المؤتمر الصحفي')?.replace(/\s*الرياض$/, '');
  let text = `${days}، ويُعلن القرار ${period}${fmtDayMonth(ev.at)} الساعة ${fmtTime(ev.at)} بتوقيت الرياض${press ? `، ثم المؤتمر الصحفي الساعة ${press}` : ''}.`;
  const minutes = cal.find((e) => e.type === 'minutes' && e.status === 'upcoming' && e.at < ev.at);
  if (minutes) {
    const mMonth = MONTHS_AR[Number(minutes.id.slice('minutes-'.length + 5, 'minutes-'.length + 7)) - 1];
    text += ` وقبله يصدر محضر اجتماع ${mMonth} يوم ${fmtDayMonth(minutes.at)}.`;
  }
  return { intent: 'next-fomc', text, sources: sources(ctx, ['fomc']), action };
}

function saudiDrivers(ctx: Ctx): AssistantAnswerDTO {
  const st = stocksView(ctx);
  const s = ctx.store.get();
  const parts = [`${ctx.cfg.assistant.texts.saPeg}، لذا تنعكس قرارات الفائدة الأمريكية على السوق السعودية.`];
  if (st.strong.length || st.weak.length) {
    const a = st.strong.length ? `القطاعات الأقوى الآن ${joinAr(st.strong)}` : '';
    const b = st.weak.length ? `الأضعف ${joinAr(st.weak)}` : '';
    parts.push(`${[a, b].filter(Boolean).join('، و')}.`);
  }
  const tasi = s.indices.tasi;
  const sa = st.sessions.find((x) => x.market === 'sa');
  if (tasi?.last) {
    parts.push(
      sa?.state === 'open' || !tasi.asOf
        ? `${ctx.cfg.app.sessions.sa.indexName} الآن عند ${fmtNum(tasi.last)} نقطة.`
        : `أغلق ${ctx.cfg.app.sessions.sa.indexName} عند ${fmtNum(tasi.last)} نقطة في ${fmtDayMonth(tasi.asOf)}.`,
    );
  }
  return { intent: 'saudi-drivers', text: parts.join(' '), sources: sources(ctx, ['saStocks', 'fomc']), action: ctx.cfg.assistant.actions['saudi-drivers'] ?? null };
}

/** يطابق السؤال مع نص مقترح أو مع كلمات النية. */
export function matchIntent(ctx: Ctx, question: string): string | null {
  const q = question.trim().replace(/[ً-ْـ]/g, '');
  const view = assistantView(ctx);
  const exact = view.suggestions.find((s) => s.text === q);
  if (exact) return exact.id;
  for (const [id, groups] of Object.entries(ctx.cfg.assistant.intents)) {
    if (groups.every((g) => g.some((w) => q.includes(w)))) return id;
  }
  return null;
}

export async function answer(ctx: Ctx, deviceId: string | null, question: string): Promise<AssistantAnswerDTO> {
  const intent = matchIntent(ctx, question);
  switch (intent) {
    case 'why-gold':
      return whyGold(ctx);
    case 'rates-portfolio':
      return ratesPortfolio(ctx, deviceId);
    case 'next-fomc':
      return nextFomc(ctx);
    case 'saudi-drivers':
      return saudiDrivers(ctx);
    default:
      return { intent: null, text: ctx.cfg.assistant.texts.fallback, sources: [], action: null };
  }
}
