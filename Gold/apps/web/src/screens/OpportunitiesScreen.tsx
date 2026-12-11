/**
 * الفرص: حالة سوق الذهب، رادار مفاجأة التضخم، الحركة التي يسعّرها السوق حول الأحداث،
 * مناطق الدخول مع تنبيه بالجرس، حساسية الأسهم للنفط والفائدة والدولار (بلا عمود للذهب)، ومعنويات سوق الذهب.
 */
import { useState } from 'react';
import { Link } from 'react-router';
import {
  corrCellBg, fmtNum, MINUS, surpriseHeadline, surpriseReactions, surpriseSteps,
  type AlertDTO, type ImpliedMoveDTO, type OpportunitiesDTO, type RadarDTO, type SensitivityRowDTO, type SentimentItemDTO, type ZoneDTO,
} from '@meyar/core';
import { Bidi } from '../components/Bidi';
import { IconArrowUp, IconBell, IconCalendar, IconWave } from '../components/icons';
import { Disclaimer, LoadState, SampleBadge, ScrollMain, SectionNote, SectionTitle, SignalNote, TabHeader } from '../components/ui';
import { api } from '../lib/api';
import { askNotifyPermission } from '../lib/notify';
import { invalidate, useApi } from '../lib/useApi';
import { useLive } from '../state/live';

const UP = '#74D4A6';
const DOWN = '#F2925F';
const NEUTRAL = '#D9D2C3';
const toneColor = (v: number) => (v > 0 ? UP : v < 0 ? DOWN : '#A39C8E');
const price0 = (v: number) => fmtNum(Math.round(v));
const signedPct = (v: number, d = 1) => (v > 0 ? '+' : v < 0 ? MINUS : '') + fmtNum(Math.abs(v), d) + '%';
const corrText = (v: number) => (v < 0 ? MINUS : '') + fmtNum(Math.abs(v), 2);

function Radar({ r }: { r: RadarDTO }) {
  const [si, setSi] = useState(r.defaultIndex);
  const opt = r.options[si] ?? r.options[r.defaultIndex]!;
  const steps = surpriseSteps(opt.value, r.expected, r.step);
  const react = surpriseReactions(steps, r.coefs, r.maxAbs);
  const head = surpriseHeadline(steps, r.step, r.coefs);
  const headColor = head.tone === 'neutral' ? NEUTRAL : head.tone === 'negative' ? DOWN : UP;
  return (
    <section className="mt-3.5 rounded-[22px] border border-gold/28 bg-card-2 p-4" aria-labelledby="radar-title" data-testid="radar">
      <div className="flex items-center justify-between">
        <span className="flex items-center gap-1.5 rounded-full bg-gold/14 px-2.5 py-1 text-[11px] font-bold text-gold">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
            <circle cx="12" cy="12" r="9" />
            <path d="M12 12l6-4" />
          </svg>
          رادار المفاجأة
        </span>
        <span className="text-[11.5px] text-muted">
          {r.tag} · <Bidi text={r.when} />
        </span>
      </div>
      <h2 id="radar-title" className="mt-3 mb-0 text-base leading-[1.5] font-bold">
        ماذا لو جاء {r.measure}...
      </h2>
      <div role="group" aria-label="نتيجة افتراضية" dir="ltr" className="mt-3 flex gap-1 rounded-[13px] border border-ink/8 bg-bg p-1">
        {r.options.map((o, i) => {
          const on = i === si;
          return (
            <button
              key={o.value}
              type="button"
              aria-pressed={on}
              aria-label={`${o.label} ${o.sub}`}
              onClick={() => setSi(i)}
              className="flex h-11 flex-1 flex-col items-center justify-center rounded-[10px] border-0 text-[13px] leading-[1.2] font-bold"
              style={{ background: on ? '#E2BE6A' : 'transparent', color: on ? '#0A0907' : '#A39C8E' }}
            >
              {o.label}
              <span dir="rtl" className="text-[9.5px] font-semibold opacity-80">
                {o.sub}
              </span>
            </button>
          );
        })}
      </div>
      <div className="mt-3 text-[12.5px] font-semibold" style={{ color: headColor }} aria-live="polite" data-testid="radar-headline">
        <Bidi text={head.text} />
      </div>
      <ul className="m-0 mt-2.5 flex list-none flex-col gap-2.5 p-0" aria-label="رد الفعل المتوقع">
        {react.map((x) => (
          <li key={x.name} className="flex items-center gap-2.5" aria-label={`${x.name} ${x.text}`}>
            <span className="w-[92px] shrink-0 text-[12.5px] text-ink-2" aria-hidden="true">
              {x.name}
            </span>
            <span dir="ltr" className="flex h-2.5 flex-1 overflow-hidden rounded-md bg-ink/6" aria-hidden="true">
              <span className="flex flex-1 justify-end">
                <span className="h-full rounded-l-md transition-[width] duration-350" style={{ width: `${x.negPct}%`, background: DOWN }} />
              </span>
              <span className="w-0.5 bg-ink/25" />
              <span className="flex flex-1">
                <span className="h-full rounded-r-md transition-[width] duration-350" style={{ width: `${x.posPct}%`, background: UP }} />
              </span>
            </span>
            <span dir="ltr" className="tnum w-[50px] shrink-0 text-left text-[12.5px] font-bold" style={{ color: toneColor(x.value) }} aria-hidden="true">
              {x.text}
            </span>
          </li>
        ))}
      </ul>
      <p className="mt-3 mb-0 text-[11px] leading-[1.7] text-faint">
        <Bidi text={r.footnote} />
      </p>
    </section>
  );
}

function MoveRow({ m, current, first }: { m: ImpliedMoveDTO; current: number; first: boolean }) {
  const lo = current * (1 - m.pct / 100);
  const hi = current * (1 + m.pct / 100);
  return (
    <li className={`px-3.5 py-[13px] ${first ? '' : 'border-t border-ink/6'}`} aria-label={`${m.name}، ${m.when}: ±${fmtNum(m.pct, 1)}% · ${m.unusual ? 'أعلى من المعتاد' : 'معتاد'}`}>
      <div className="flex items-center justify-between" aria-hidden="true">
        <span className="text-[13.5px] font-semibold">{m.name}</span>
        <span dir="ltr" className="text-[15px] font-bold text-gold">
          ±{fmtNum(m.pct, 1)}%
        </span>
      </div>
      <div className="mt-0.5 flex items-center justify-between text-[11.5px] text-muted" aria-hidden="true">
        <span>
          <Bidi text={m.when} />
        </span>
        <span
          className="rounded-full px-2 py-px text-[10.5px] font-bold"
          style={m.unusual ? { background: 'rgba(242,146,95,.13)', color: DOWN } : { background: 'rgba(243,238,227,.07)', color: NEUTRAL }}
        >
          {m.unusual ? 'أعلى من المعتاد' : 'معتاد'}
        </span>
      </div>
      <div dir="ltr" className="relative mt-2.5 h-[22px]" aria-hidden="true">
        <div className="absolute top-[9px] right-0 left-0 h-1 rounded bg-ink/6" />
        <div
          className="absolute top-1.5 box-border h-2.5 rounded-md border border-gold/60 bg-gold/30"
          style={{ left: `${50 - m.halfWidth}%`, width: `${m.halfWidth * 2}%` }}
        />
        <div className="absolute top-[3px] left-1/2 -ml-px h-4 w-0.5 bg-ink" />
      </div>
      <div dir="ltr" className="tnum flex justify-between text-[11px] text-faint" aria-hidden="true">
        <span>{price0(lo)}</span>
        <span className="text-ink-2">{price0(current)}</span>
        <span>{price0(hi)}</span>
      </div>
    </li>
  );
}

function ZoneRow({ z, current, first, busy, onToggle }: { z: ZoneDTO; current: number; first: boolean; busy: boolean; onToggle: () => void }) {
  const isNow = z.kind === 'now';
  const color = isNow ? '#E2BE6A' : z.kind === 'resistance' ? DOWN : UP;
  const halo = isNow ? 'rgba(226,190,106,.25)' : z.kind === 'resistance' ? 'rgba(242,146,95,.5)' : 'rgba(116,212,166,.5)';
  const price = isNow ? current : z.price;
  const on = !!z.alertId;
  const dist = isNow ? null : ((z.price - current) / current) * 100;
  return (
    <li className={`flex min-h-[52px] items-center gap-3 ${first ? '' : 'border-t border-ink/6'}`} data-testid={`zone-${z.key}`}>
      <span className="h-3 w-3 shrink-0 rounded-full" style={{ background: isNow ? '#E2BE6A' : 'transparent', boxShadow: `0 0 0 4px ${halo}` }} aria-hidden="true" />
      <span className="min-w-0 flex-1">
        <span className="block text-[13px]" style={{ fontWeight: isNow ? 700 : 600, color }}>
          {z.label}
        </span>
        {isNow ? (
          <span className="mt-1 flex h-[3px]" aria-hidden="true" />
        ) : (
          <span className="mt-1 flex gap-[3px]" role="img" aria-label={`قوة المستوى ${z.strength} من 3`}>
            {[1, 2, 3].map((k) => (
              <span key={k} className="h-[3px] w-3.5 rounded-sm" style={{ background: color, opacity: k === 1 || z.strength >= k ? 1 : 0.2 }} />
            ))}
          </span>
        )}
      </span>
      <span className="text-left">
        <span dir="ltr" className={`tnum block text-[15px] font-semibold ${isNow ? 'tick' : ''}`} key={isNow ? price : undefined}>
          {price0(price)}
        </span>
        <span dir={isNow ? 'rtl' : 'ltr'} className="block text-[11px] text-faint">
          {isNow ? z.sub : signedPct(dist!)}
        </span>
      </span>
      {isNow ? (
        <span className="w-11 shrink-0" />
      ) : (
        <button
          type="button"
          onClick={onToggle}
          disabled={busy}
          aria-pressed={on}
          aria-label={`تنبيه عند ${price0(z.price)}`}
          className="box-border flex h-11 w-11 shrink-0 items-center justify-center rounded-[13px] border disabled:opacity-60"
          style={on ? { background: '#E2BE6A', borderColor: '#E2BE6A', color: '#0A0907' } : { background: 'transparent', borderColor: 'rgba(243,238,227,.12)', color: '#A39C8E' }}
        >
          <IconBell size={17} strokeWidth={1.8} />
        </button>
      )}
    </li>
  );
}

function SensitivityTable({ rows }: { rows: SensitivityRowDTO[] }) {
  const cols = [
    ['oil', 'النفط'],
    ['rates', 'الفائدة'],
    ['dollar', 'الدولار'],
  ] as const;
  return (
    <table className="corr mt-2.5 text-[12.5px]">
      <caption className="sr-only">ارتباط عوائد كل سهم اليومية بالنفط والفائدة والدولار، من −1 إلى 1</caption>
      <thead>
        <tr>
          <th scope="col" className="w-[34%] px-3 py-2.5 text-right text-[11.5px] font-semibold text-muted">
            السهم
          </th>
          {cols.map(([k, name]) => (
            <th key={k} scope="col" className="w-[22%] px-1.5 py-2.5 text-center font-bold text-ink-2">
              {name}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => {
          const vals = cols.map(([k]) => r[k]);
          const maxAbs = Math.max(...vals.map((v) => (v === null ? -1 : Math.abs(v))));
          return (
            <tr key={r.id}>
              <th scope="row" className="px-3 py-[11px] text-right font-semibold">
                {r.name}
              </th>
              {vals.map((v, i) => (
                <td key={cols[i]![0]} className="text-center" style={{ background: corrCellBg(v), fontWeight: v !== null && Math.abs(v) === maxAbs ? 700 : undefined }}>
                  {v === null ? <span aria-label="غير متاح">—</span> : <span dir="ltr">{corrText(v)}</span>}
                </td>
              ))}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function SentimentRow({ s }: { s: SentimentItemDTO }) {
  const color = s.dir > 0 ? UP : s.dir < 0 ? DOWN : NEUTRAL;
  const bg = s.dir > 0 ? 'rgba(116,212,166,.12)' : s.dir < 0 ? 'rgba(242,146,95,.12)' : 'rgba(243,238,227,.07)';
  return (
    <li className="flex items-center gap-3">
      <span className="flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-[9px]" style={{ background: bg, color }}>
        <IconArrowUp size={14} strokeWidth={2.4} style={{ transform: `rotate(${s.dir > 0 ? 0 : s.dir < 0 ? 180 : 90}deg)` }} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[13px] font-semibold">{s.name}</span>
        <span className="mt-px block text-[11.5px] text-muted">{s.note}</span>
      </span>
      <span className="text-[12.5px] font-bold" style={{ color }}>
        {s.value}
      </span>
    </li>
  );
}

export default function OpportunitiesScreen() {
  const { data, error, reload, setData } = useApi<OpportunitiesDTO>('/api/opportunities', { refreshMs: 5 * 60_000 });
  const liveGold = useLive((s) => s.quotes.gold?.price);
  const [busy, setBusy] = useState<string | null>(null);
  const [zoneError, setZoneError] = useState<string | null>(null);

  const header = <TabHeader title="الفرص" subtitle="ما يستحق انتباهك قبل أن يتحرك السوق" aside={<SampleBadge show={data?.meta.mode === 'fixture'} />} />;
  if (!data) {
    return (
      <>
        {header}
        <LoadState error={error} retry={reload} />
      </>
    );
  }

  const current = liveGold ?? data.current;
  const patchZone = (key: string, alertId: string | null) =>
    setData((d) => (d ? { ...d, zones: d.zones.map((z) => (z.key === key ? { ...z, alertId } : z)) } : d));

  const toggleZone = async (z: ZoneDTO) => {
    if (busy || current === null) return;
    setBusy(z.key);
    setZoneError(null);
    try {
      if (z.alertId) {
        patchZone(z.key, null);
        await api(`/api/alerts/${z.alertId}`, { method: 'DELETE' });
      } else {
        const a = await api<AlertDTO>('/api/alerts', { method: 'POST', json: { metal: 'gold', dir: z.price > current ? 'up' : 'down', target: z.price } });
        patchZone(z.key, a.id);
        void askNotifyPermission();
      }
      invalidate('/api/alerts');
    } catch (e) {
      patchZone(z.key, z.alertId);
      setZoneError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      {header}
      <ScrollMain>
        {/* على الشاشات العريضة: الحالة والرادار والحركة المسعّرة يميناً، ومناطق الدخول والمعنويات يساراً،
            وجدول الحساسية بعرض الصفحة. المجموعات بترتيب الجوال نفسه. */}
        <div className="xl:grid xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] xl:grid-rows-[auto_1fr_auto_auto] xl:gap-x-8">
        <div className="xl:col-start-1 xl:row-span-2 xl:row-start-1">
        <div className="flex items-center gap-3 rounded-2xl border border-ink/7 bg-card px-3.5 py-3" data-testid="regime">
          <span className="flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-xl bg-gold/12">
            <IconWave size={20} stroke="#E2BE6A" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[13px] font-semibold">{data.regime.title}</span>
            <span className="mt-0.5 block text-[11.5px] leading-[1.6] text-muted">{data.regime.note}</span>
          </span>
        </div>

        {data.radar ? <Radar r={data.radar} /> : null}

        {data.moves.length && current !== null ? (
          <>
            <SectionTitle>الحركة التي يسعّرها السوق</SectionTitle>
            <SectionNote>نطاق تحرك الذهب المتوقع حول كل حدث، من أسعار عقود الخيارات</SectionNote>
            <ul className="m-0 mt-2.5 list-none overflow-hidden rounded-[18px] border border-ink/7 bg-card p-0" aria-label="الحركة المسعّرة حول الأحداث">
              {data.moves.map((m, i) => (
                <MoveRow key={m.eventId} m={m} current={current} first={i === 0} />
              ))}
            </ul>
          </>
        ) : null}

        </div>

        <div className="xl:col-start-2 xl:row-start-1 xl:[&>:first-child]:mt-0">
        {data.zones.length && current !== null ? (
          <>
            <SectionTitle>مناطق الدخول · الذهب</SectionTitle>
            <SectionNote>اضغط الجرس لتصلك إشارة عند وصول السعر للمستوى</SectionNote>
            <SignalNote className="mx-0.5 mt-1" />
            <ul className="m-0 mt-2.5 list-none rounded-[18px] border border-ink/7 bg-card px-3.5 py-1.5" aria-label="مستويات الدعم والمقاومة للذهب">
              {data.zones.map((z, i) => (
                <ZoneRow key={z.key} z={z} current={current} first={i === 0} busy={busy === z.key} onToggle={() => void toggleZone(z)} />
              ))}
            </ul>
            {zoneError ? (
              <p role="alert" className="mx-1 mt-2 mb-0 text-[12px] text-down">
                <Bidi text={zoneError} />
              </p>
            ) : null}
          </>
        ) : null}

        </div>

        <div className="xl:col-span-2 xl:row-start-3">
        {data.sensitivity.rows.length ? (
          <>
            <SectionTitle>حساسية الأسهم للعوامل الكبرى</SectionTitle>
            <SectionNote>
              كم يتحرك كل سهم مع النفط والفائدة والدولار · آخر <bdi dir="ltr">{data.sensitivity.windowDays}</bdi> يوماً
            </SectionNote>
            <SensitivityTable rows={data.sensitivity.rows} />
            <div className="mt-2 flex items-center gap-3.5 text-[11px] text-muted">
              <span className="flex items-center gap-1.5">
                <span className="h-3 w-3 rounded-[3px] bg-up/40" />
                يتحرك معه
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-3 w-3 rounded-[3px] bg-down/40" />
                يتحرك عكسه
              </span>
            </div>
          </>
        ) : null}

        </div>

        <div className="xl:col-start-2 xl:row-start-2 xl:self-start">
        {data.sentiment.items.length ? (
          <>
            <SectionTitle>معنويات سوق الذهب</SectionTitle>
            <div className="mt-2.5 rounded-[18px] border border-ink/7 bg-card p-3.5" data-testid="sentiment">
              <div className="flex items-center justify-between">
                <span className="text-[13px] text-muted">المحصلة</span>
                <span className="text-sm font-bold text-gold">{data.sentiment.label}</span>
              </div>
              <div dir="ltr" className="relative mt-2.5 h-2 rounded-lg bg-ink/6" role="img" aria-label={`مؤشر المعنويات: ${data.sentiment.label}`}>
                <div className="absolute inset-0 flex overflow-hidden rounded-lg">
                  <span className="flex-1 bg-down/45" />
                  <span className="flex-1 bg-ink/14" />
                  <span className="flex-1 bg-up/45" />
                </div>
                <div className="absolute -top-1 -ml-0.5 h-4 w-1 rounded-sm bg-ink" style={{ left: `${data.sentiment.markerPct}%` }} />
              </div>
              <ul className="m-0 mt-4 flex list-none flex-col gap-3 p-0">
                {data.sentiment.items.map((s) => (
                  <SentimentRow key={s.id} s={s} />
                ))}
              </ul>
            </div>
          </>
        ) : null}

        </div>

        <div className="xl:col-span-2 xl:row-start-4">
        <Link to="/events" className="mt-[18px] box-border flex h-[50px] items-center justify-center gap-2 rounded-2xl border border-gold text-sm font-bold lg:max-w-[360px]">
          <IconCalendar size={18} strokeWidth={1.8} />
          التقويم الكامل للأحداث
        </Link>
        <Disclaimer className="mx-1 mt-3">
          {data.sourcesNote} المستويات والنطاقات مخرجات تحليل آلي لأغراض المعلومات، وليست توصية بالبيع أو الشراء.
        </Disclaimer>
        </div>
        </div>
      </ScrollMain>
    </>
  );
}
