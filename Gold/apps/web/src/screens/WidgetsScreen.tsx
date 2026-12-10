/** معيار خارج التطبيق: معاينة للعرض فقط لودجت الشاشة الرئيسية وساعة اليد والنشاط المباشر وشاشة القفل، بالأسعار والحدث القادم الحالية. */
import { useEffect, useMemo, useRef } from 'react';
import { countdown, fmtCountdownClock, fmtNum, fmtRelativeShort, pct, type Metal, type WidgetMetalDTO, type WidgetsDTO } from '@meyar/core';
import { Link } from 'react-router';
import { IconBack, IconClock } from '../components/icons';
import { LoadState, SampleBadge } from '../components/ui';
import { useApi } from '../lib/useApi';
import { useNow } from '../lib/useNow';
import { startLive, useLive } from '../state/live';

const GOLD = '#E2BE6A';
const SILVER = '#C8CDD4';
const DIGITS: Record<Metal, number> = { gold: 0, silver: 2 };
const NAME: Record<Metal, string> = { gold: 'الذهب', silver: 'الفضة' };
const tone = (v: number | null) => (v === null ? '#A39C8E' : v < 0 ? '#F2925F' : '#74D4A6');
const HOUR = 3600_000;
/** محيط حلقة شاشة القفل (نصف القطر 33) والجزء المستخدم منها (270°). */
const RING_C = 2 * Math.PI * 33;
const RING_ARC = 0.75 * RING_C;

interface MetalNow {
  metal: Metal;
  price: number;
  changePct: number | null;
  spark: number[];
  /** موقع السعر بين أقرب دعم ومقاومة (0–1) أو null. */
  pos: number | null;
  support: number | null;
  resistance: number | null;
}

/** يدمج السعر اللحظي من البث مع بيانات الودجت، ويحدّث آخر نقطة في الخط الصغير فقط. */
function useMetalNow(w: WidgetMetalDTO | null): MetalNow | null {
  const q = useLive((s) => (w ? s.quotes[w.metal] : undefined));
  return useMemo(() => {
    if (!w) return null;
    const price = q?.price ?? w.price;
    const prev = q?.prevClose ?? w.prevClose;
    const spark = w.spark.length ? [...w.spark.slice(0, -1), price] : [];
    const span = w.support !== null && w.resistance !== null ? w.resistance - w.support : 0;
    const pos = span > 0 ? Math.min(1, Math.max(0, (price - w.support!) / span)) : null;
    return { metal: w.metal, price, changePct: prev ? (price / prev - 1) * 100 : w.changePct, spark, pos, support: w.support, resistance: w.resistance };
  }, [w, q]);
}

const priceText = (m: MetalNow, usd = false) => `${usd ? '$' : ''}${fmtNum(m.price, DIGITS[m.metal])}`;
const changeText = (m: MetalNow) => (m.changePct === null ? '—' : pct(m.changePct, 2));

function Spark({ values }: { values: number[] }) {
  const d = useMemo(() => {
    if (values.length < 2) return '';
    const mx = Math.max(...values);
    const mn = Math.min(...values);
    const sp = mx - mn || 1;
    const pts = values.map((v, i) => [(i * 130) / (values.length - 1), 4 + ((mx - v) / sp) * 32] as const);
    let out = `M${pts[0]![0].toFixed(1)},${pts[0]![1].toFixed(1)}`;
    for (let i = 1; i < pts.length; i++) {
      const p0 = pts[i - 2] ?? pts[i - 1]!;
      const p1 = pts[i - 1]!;
      const p2 = pts[i]!;
      const p3 = pts[i + 1] ?? p2;
      const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
      const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
      out += ` C${c1[0]!.toFixed(1)},${c1[1]!.toFixed(1)} ${c2[0]!.toFixed(1)},${c2[1]!.toFixed(1)} ${p2[0].toFixed(1)},${p2[1].toFixed(1)}`;
    }
    return out;
  }, [values]);
  if (!d) return null;
  return (
    <svg width="130" height="40" viewBox="0 0 130 40" className="mt-auto block [direction:ltr]" aria-hidden="true" data-testid="spark">
      <path d={d} fill="none" stroke={GOLD} strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

function Title({ id, children }: { id: string; children: string }) {
  return (
    <h2 id={id} className="m-0 text-[13px] font-semibold text-muted">
      {children}
    </h2>
  );
}

function SmallWidget({ g }: { g: MetalNow }) {
  return (
    <figure
      className="m-0 box-border flex h-[158px] w-[158px] flex-col rounded-3xl border border-gold/28 bg-card-2 p-3.5"
      aria-label={`ودجت صغير: الذهب ${priceText(g)} دولار للأونصة، التغير ${changeText(g)}`}
      data-testid="w-small"
    >
      <div className="flex items-center justify-between">
        <span className="font-kufi text-sm font-semibold text-gold">الذهب</span>
        <span className="text-[10px] text-faint">أونصة</span>
      </div>
      <div dir="ltr" className="tnum mt-1.5 text-right text-[25px] font-light tracking-[-.5px]">
        {priceText(g)}
      </div>
      <div dir="ltr" className="tnum text-right text-xs font-semibold" style={{ color: tone(g.changePct) }}>
        {changeText(g)}
      </div>
      <Spark values={g.spark} />
    </figure>
  );
}

function MetalCol({ m }: { m: MetalNow }) {
  return (
    <div className="flex-1">
      <div className="text-[11px] text-muted">{NAME[m.metal]} · أونصة</div>
      <div dir="ltr" className="tnum mt-0.5 text-right text-[22px] font-light">
        {priceText(m, true)}
      </div>
      <div dir="ltr" className="tnum text-right text-[11.5px] font-semibold" style={{ color: tone(m.changePct) }}>
        {changeText(m)}
      </div>
    </div>
  );
}

function MediumWidget({ g, s, event, left }: { g: MetalNow; s: MetalNow | null; event: WidgetsDTO['event']; left: number }) {
  return (
    <figure className="m-0 box-border flex h-[158px] w-[338px] max-w-full flex-col rounded-3xl border border-gold/28 bg-card-2 px-4 py-3.5" aria-label="ودجت متوسط: الذهب والفضة والحدث القادم" data-testid="w-medium">
      <div className="flex gap-3">
        <MetalCol m={g} />
        {s ? (
          <>
            <div className="w-px bg-ink/8" />
            <MetalCol m={s} />
          </>
        ) : null}
      </div>
      <div className="mt-auto flex items-center gap-2.5 rounded-[14px] bg-gold/10 px-3 py-[9px]">
        <IconClock size={16} stroke={GOLD} strokeWidth={2} />
        {event ? (
          <>
            <span className="flex-1 text-xs font-semibold">{event.label}</span>
            <span className="text-xs font-bold text-gold" data-testid="w-medium-in">
              {left > 0 ? fmtRelativeShort(left) : 'يصدر الآن'}
            </span>
          </>
        ) : (
          <span className="flex-1 text-xs font-semibold text-muted">لا أحداث عالية التأثير قريبة</span>
        )}
      </div>
    </figure>
  );
}

function Watch({ g, event }: { g: MetalNow; event: WidgetsDTO['event'] }) {
  return (
    <figure
      className="m-0 box-border flex h-[240px] w-[200px] flex-col rounded-[52px] border-[6px] border-[#2A251C] bg-black px-4 py-[18px] shadow-[0_0_0_1px_rgba(226,190,106,.3)]"
      aria-label="معاينة ساعة اليد"
      data-testid="w-watch"
    >
      <div className="text-center font-kufi text-[13px] text-gold">معيار</div>
      <div className="mt-2.5 text-center text-[11px] text-muted">الذهب</div>
      <div dir="ltr" className="tnum text-center text-[34px] leading-[1.1] font-light tracking-[-1px]">
        {priceText(g)}
      </div>
      <div dir="ltr" className="tnum mt-0.5 text-center text-[13px] font-semibold" style={{ color: tone(g.changePct) }}>
        {changeText(g)}
      </div>
      {event ? (
        <div className="mt-auto rounded-2xl bg-tile px-2.5 py-2 text-center">
          <div className="text-[10.5px] text-muted">
            {event.tag} · <bdi dir="ltr">{event.time}</bdi>
          </div>
          <div className="text-xs font-bold text-gold">
            {event.primary ? (
              <>
                المتوقع <bdi dir="ltr">{event.primary}</bdi>
              </>
            ) : (
              event.label
            )}
          </div>
        </div>
      ) : null}
    </figure>
  );
}

function LiveActivity({ g, event, left }: { g: MetalNow; event: NonNullable<WidgetsDTO['event']>; left: number }) {
  const c = countdown(left);
  const big = c.d > 0 ? fmtRelativeShort(left).replace(/^بعد /, '') : fmtCountdownClock(left);
  return (
    <>
      <figure className="m-0 box-border w-full max-w-[370px] rounded-[26px] border border-gold/24 bg-tile px-[18px] py-4" aria-label={`نشاط مباشر: ${event.short}`} data-testid="w-live">
        <div className="flex items-center gap-2.5">
          <span className="box-border flex h-[30px] w-[30px] items-center justify-center rounded-[9px] border border-gold/40 bg-bg">
            <svg width="18" height="18" viewBox="0 0 34 34" aria-hidden="true">
              <path d="M11 13h12l4 7H7z" fill="none" stroke={GOLD} strokeWidth="2" strokeLinejoin="round" />
              <path d="M7 20h20l-1.6 3.4H8.6z" fill={GOLD} />
            </svg>
          </span>
          <span className="flex-1 text-[13.5px] font-bold">{event.short}</span>
          <span className="text-[11px] font-semibold" style={{ color: event.impact === 3 ? '#F2925F' : GOLD }}>
            {event.impact === 3 ? 'تأثير عالٍ' : 'تأثير متوسط'}
          </span>
        </div>
        <div className="mt-3 flex items-end justify-between">
          <div>
            <div className="text-[11px] text-muted">{left > 0 ? 'يصدر بعد' : 'صدر'}</div>
            <div
              dir={c.d > 0 ? 'rtl' : 'ltr'}
              className={`tnum text-right font-light tracking-[1px] text-gold ${c.d > 0 ? 'text-[26px]' : 'text-[34px]'}`}
              data-testid="w-live-count"
            >
              {left > 0 ? big : 'الآن'}
            </div>
          </div>
          <div className="text-left">
            <div className="text-[11px] text-muted">الذهب الآن</div>
            <div dir="ltr" className="tnum text-lg font-semibold">
              {priceText(g, true)}
            </div>
          </div>
        </div>
        {event.expected.length ? (
          <div className="mt-3 flex gap-2">
            {event.expected.map((x) => (
              <span key={x.label} className="flex-1 rounded-[11px] bg-ink/6 px-2.5 py-[7px] text-[11.5px] text-ink-2">
                {x.label}{' '}
                <b dir="ltr" className="text-ink">
                  {x.value}
                </b>
              </span>
            ))}
          </div>
        ) : null}
      </figure>
      <div
        className="mx-auto mt-4 box-border flex h-[38px] w-[250px] items-center gap-2.5 rounded-full border border-ink/8 bg-black px-3.5"
        aria-label={`الجزيرة الديناميكية: ${event.tag}`}
        role="img"
        data-testid="w-island"
      >
        <span className="box-border h-[18px] w-[18px] rounded-full border-2 border-gold" />
        <span className="flex-1 text-xs font-semibold text-ink-2">{event.tag}</span>
        <span dir={c.d > 0 ? 'rtl' : 'ltr'} className="tnum text-[13px] font-bold text-gold">
          {left <= 0 ? 'الآن' : c.d > 0 ? big : fmtCountdownClock(left, false)}
        </span>
      </div>
      <div className="mt-1.5 text-center text-[11px] text-faint">الجزيرة الديناميكية</div>
    </>
  );
}

function PriceRing({ m, color }: { m: MetalNow; color: string }) {
  const label =
    m.pos === null
      ? `${NAME[m.metal]} ${priceText(m)}`
      : `${NAME[m.metal]} ${priceText(m)}، عند ${fmtNum(m.pos * 100)}% من المسافة بين الدعم ${fmtNum(m.support!, DIGITS[m.metal])} والمقاومة ${fmtNum(m.resistance!, DIGITS[m.metal])}`;
  return (
    <div className="relative h-[78px] w-[78px]" role="img" aria-label={label} data-testid={`ring-${m.metal}`}>
      <svg width="78" height="78" viewBox="0 0 78 78" aria-hidden="true">
        <circle cx="39" cy="39" r="33" fill="rgba(243,238,227,.06)" stroke="rgba(243,238,227,.15)" strokeWidth="5" />
        {m.pos !== null ? (
          <circle
            cx="39"
            cy="39"
            r="33"
            fill="none"
            stroke={color}
            strokeWidth="5"
            strokeLinecap="round"
            strokeDasharray={`${(m.pos * RING_ARC).toFixed(1)} ${RING_C.toFixed(1)}`}
            transform="rotate(135 39 39)"
            data-testid={`ring-${m.metal}-arc`}
          />
        ) : null}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-[10px] text-muted">{m.metal === 'gold' ? 'ذهب' : 'فضة'}</span>
        <span dir="ltr" className="tnum text-[15px] font-bold">
          {priceText(m)}
        </span>
      </div>
    </div>
  );
}

function Back() {
  return (
    <Link
      to="/alerts"
      aria-label="رجوع"
      className="box-border flex h-11 w-11 shrink-0 items-center justify-center rounded-[14px] border border-gold/20 bg-card"
    >
      <IconBack size={18} stroke={GOLD} strokeWidth={1.9} />
    </Link>
  );
}

/** لوحة عرض بعرض 860 كما في التصميم، خارج إطار الجوال، وتلتف أقسامها على الشاشات الضيقة. */
function Board({ children, aside }: { children?: React.ReactNode; aside?: React.ReactNode }) {
  return (
    <div className="min-h-dvh bg-page">
      <div dir="rtl" className="relative mx-auto box-border min-h-[844px] w-full max-w-[860px] overflow-hidden bg-bg px-12 py-11 text-ink max-[620px]:px-5 max-[620px]:py-6">
        <svg width="520" height="520" viewBox="0 0 520 520" className="pointer-events-none absolute -bottom-[220px] -left-[160px]" aria-hidden="true">
          <circle cx="260" cy="260" r="258" fill="none" stroke="rgba(226,190,106,.07)" />
          <circle cx="260" cy="260" r="190" fill="none" stroke="rgba(226,190,106,.06)" />
          <circle cx="260" cy="260" r="122" fill="none" stroke="rgba(226,190,106,.05)" />
        </svg>
        <header className="relative flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <h1 className="m-0 font-kufi text-[30px] font-semibold text-gold">معيار خارج التطبيق</h1>
            <p className="mt-1.5 mb-0 text-sm text-muted">السعر والحدث القادم بنظرة واحدة، من دون فتح التطبيق</p>
          </div>
          {aside}
          <Back />
        </header>
        {children}
      </div>
    </div>
  );
}

export default function WidgetsScreen() {
  // اللوحة خارج إطار الجوال، فنبدأ البث هنا لنحصل على الأسعار اللحظية وساعة الخادم.
  useEffect(() => startLive(), []);
  const { data, error, reload } = useApi<WidgetsDTO>('/api/widgets', { refreshMs: 60_000 });
  const now = useNow(1000);
  const gold = useMetalNow(data?.gold ?? null);
  const silver = useMetalNow(data?.silver ?? null);
  const event = data?.event ?? null;
  const left = event ? Date.parse(event.startsAt) - now : 0;
  const near = event !== null && left > 0 && left <= (data?.nearEventHours ?? 0) * HOUR;

  // عند حلول موعد الحدث نعيد الطلب مرة واحدة لننتقل إلى الحدث التالي.
  const reloadedFor = useRef<string | null>(null);
  useEffect(() => {
    if (event && left <= 0 && reloadedFor.current !== event.id) {
      reloadedFor.current = event.id;
      reload();
    }
  }, [event, left, reload]);

  if (!data || !gold) {
    return (
      <Board>
        <div className="relative mt-9">{error || data ? <LoadState error={error ?? 'لا تتوفر أسعار حالياً'} retry={reload} /> : <LoadState />}</div>
      </Board>
    );
  }

  return (
    <Board aside={<SampleBadge show={data.meta.mode === 'fixture'} className="mt-2.5" />}>
      <div className="relative mt-9 flex flex-wrap items-start gap-x-12 gap-y-9">
        <section aria-labelledby="wg-home">
          <Title id="wg-home">ودجت الشاشة الرئيسية</Title>
          <div className="mt-3 flex flex-wrap gap-4">
            <SmallWidget g={gold} />
            <MediumWidget g={gold} s={silver} event={event} left={left} />
          </div>
        </section>
        <section aria-labelledby="wg-watch">
          <Title id="wg-watch">ساعة أبل</Title>
          <div className="mt-3">
            <Watch g={gold} event={event} />
          </div>
        </section>
      </div>

      <div className="relative mt-11 flex flex-wrap items-start gap-x-12 gap-y-9">
        {event ? (
          <section aria-labelledby="wg-live" className="w-[370px] max-w-full">
            <Title id="wg-live">نشاط مباشر على شاشة القفل</Title>
            <div className="mt-3">
              <LiveActivity g={gold} event={event} left={left} />
            </div>
          </section>
        ) : null}
        <section aria-labelledby="wg-lock">
          <Title id="wg-lock">ودجت شاشة القفل</Title>
          <div className="mt-3 flex gap-4">
            <PriceRing m={gold} color={GOLD} />
            {silver ? <PriceRing m={silver} color={SILVER} /> : null}
            {event ? (
              <div
                className="box-border flex h-[78px] w-[78px] flex-col items-center justify-center rounded-full border-[5px] bg-ink/6"
                style={{ borderColor: near ? 'rgba(242,146,95,.55)' : 'rgba(226,190,106,.3)' }}
                role="img"
                aria-label={`${event.short} الساعة ${event.time}${near ? '، يقترب موعده' : ''}`}
                data-testid="ring-event"
                data-near={near ? 'true' : 'false'}
              >
                <span className="text-[10px] text-muted">{event.tag}</span>
                <span dir="ltr" className="tnum text-[15px] font-bold">
                  {event.time}
                </span>
              </div>
            ) : null}
          </div>
          <p className="mt-3.5 mb-0 w-[266px] max-w-full text-xs leading-[1.75] text-muted">
            تتحول الحلقة إلى البرتقالي عند اقتراب حدث عالي التأثير، وتهتز الساعة لحظة صدور النتيجة.
          </p>
          <p className="mt-2 mb-0 w-[266px] max-w-full text-[11px] leading-[1.7] text-faint">
            معاينة للعرض فقط بالأسعار والحدث القادم الحاليين. حلقة السعر تبيّن موقع السعر بين أقرب دعم وأقرب مقاومة.
          </p>
        </section>
      </div>
    </Board>
  );
}
