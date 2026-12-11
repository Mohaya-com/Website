/** سجل الأداء: كل إشارة ونتيجتها، الرابحة والخاسرة، مقابل الشراء والاحتفاظ. */
import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { fmtDayMonth, fmtNum, pct, type TrackPeriodDTO, type TrackRecordDTO, type TrackSignalDTO } from '@meyar/core';
import { Bidi } from '../components/Bidi';
import { Disclaimer, LoadState, SampleBadge, SectionNote, SectionTitle, Segmented, SignalNote, SubHeader } from '../components/ui';
import { useApi } from '../lib/useApi';
import { useElementWidth } from '../lib/useElementWidth';

type PeriodKey = TrackPeriodDTO['key'];

const REGIME_COLORS: Record<TrackRecordDTO['regimes'][number]['kind'], string> = { up: '#74D4A6', down: '#8FB8DE', range: '#F2925F' };
/** عرض المنحنى في إطار التصميم؛ يتسع لعرض البطاقة على الشاشات الأعرض. */
const DESIGN_W = 322;
const CH = 150;
const tone = (v: number) => (v >= 0 ? '#74D4A6' : '#F2925F');

function Curve({ p }: { p: TrackPeriodDTO }) {
  const [ref, W] = useElementWidth<HTMLDivElement>(DESIGN_W);
  const g = useMemo(() => {
    const all = [...p.stCurve, ...p.bhCurve, 0];
    const mx = Math.max(...all);
    const mn = Math.min(...all);
    const sp = mx - mn || 1;
    const y = (v: number) => 8 + ((mx - v) / sp) * 134;
    const path = (xs: number[]) => 'M' + xs.map((v, i) => ((i * W) / Math.max(1, xs.length - 1)).toFixed(1) + ',' + y(v).toFixed(1)).join(' L');
    return { st: path(p.stCurve), bh: path(p.bhCurve), zero: y(0).toFixed(1) };
  }, [p, W]);
  return (
    <div ref={ref}>
    <svg
      width={W}
      height={CH}
      viewBox={`0 0 ${W} ${CH}`}
      className="mt-3 block overflow-visible [direction:ltr]"
      role="img"
      aria-label={`منحنى أداء الإشارات · ${p.label}: الإشارات ${pct(p.strategy)} مقابل الشراء والاحتفاظ ${pct(p.buyHold)}`}
    >
      <line x1="0" y1={g.zero} x2={W} y2={g.zero} stroke="rgba(243,238,227,.18)" strokeDasharray="3 4" />
      <path d={g.bh} fill="none" stroke="#C8CDD4" strokeWidth="1.6" strokeLinejoin="round" opacity=".7" />
      <path d={g.st} fill="none" stroke="#E2BE6A" strokeWidth="2.2" strokeLinejoin="round" strokeLinecap="round" data-testid="st-path" />
    </svg>
    </div>
  );
}

function Metric({ label, value, note, color, accent, children }: { label: string; value: string; note?: string; color?: string; accent?: boolean; children?: React.ReactNode }) {
  return (
    <div className={`rounded-2xl border p-3.5 ${accent ? 'border-gold/22 bg-card-2' : 'border-ink/7 bg-card'}`}>
      <div className="text-[11.5px] text-muted">{label}</div>
      <div dir="ltr" className="tnum mt-0.5 text-right text-[28px] font-light" style={{ color }} data-testid={`metric-${label}`}>
        {value}
      </div>
      {note ? <div className="mt-0.5 text-[11px] text-faint">{note}</div> : null}
      {children}
    </div>
  );
}

function SignalRow({ s, first }: { s: TrackSignalDTO; first: boolean }) {
  const r = s.returnPct;
  const open = r === null;
  const ok = !open && r > 0;
  const fg = open ? '#A39C8E' : ok ? '#74D4A6' : '#F2925F';
  const bg = open ? 'rgba(243,238,227,.07)' : ok ? 'rgba(116,212,166,.13)' : 'rgba(242,146,95,.13)';
  const icon = open ? 'M12 7v5l3 2' : ok ? 'M5 12.5l4.5 4.5L19 7.5' : 'M7 7l10 10M17 7L7 17';
  const state = open ? 'مفتوحة' : ok ? 'رابحة' : 'خاسرة';
  return (
    <li className="flex items-center gap-3 px-3.5 py-3" style={{ borderTop: first ? '0' : '1px solid rgba(243,238,227,.06)' }}>
      <span className="flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-full" style={{ background: bg, color: fg }} role="img" aria-label={state}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d={icon} />
        </svg>
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[13.5px] font-semibold">{s.title}</span>
        <span className="mt-px block text-[11.5px] text-muted">
          {s.sub}
          {s.source === 'backtest' ? <span className="text-faint"> · اختبار رجعي</span> : null}
        </span>
      </span>
      <span dir="ltr" className="tnum text-sm font-bold" style={{ color: fg }}>
        {open ? '—' : pct(r)}
      </span>
    </li>
  );
}

export default function TrackRecordScreen() {
  const { data, error, reload } = useApi<TrackRecordDTO>('/api/track-record', { refreshMs: 15 * 60_000 });
  const [per, setPer] = useState<PeriodKey>('y');

  if (!data) {
    return (
      <>
        <SubHeader title="سجل الأداء" subtitle="كل إشارة ونتيجتها، الرابحة والخاسرة" back="/forecast" />
        <LoadState error={error} retry={reload} />
      </>
    );
  }

  const p = data.periods.find((x) => x.key === per) ?? data.periods[0]!;
  const { holdDays, costBps } = data.rules;

  return (
    <>
      <SubHeader title="سجل الأداء" subtitle="كل إشارة ونتيجتها، الرابحة والخاسرة" back="/forecast" aside={<SampleBadge show={data.meta.mode === 'fixture'} />} />
      <main className="scroll page-x min-h-0 flex-1 overflow-y-auto pt-2.5 pb-7 lg:pb-12">
        <Segmented label="الفترة" className="mt-0 lg:max-w-[560px]" value={per} onChange={setPer} options={data.periods.map((x) => ({ key: x.key, label: x.label }))} />

        <div className="mt-3.5 grid grid-cols-2 gap-2 lg:grid-cols-4">
          <Metric label="نسبة صدق الإشارات" value={`${p.hit}%`} color="#E2BE6A" accent>
            <div className="mt-1.5 h-1 overflow-hidden rounded bg-ink/8">
              <div className="h-full rounded bg-gold transition-[width] duration-400" style={{ width: `${p.hit}%` }} />
            </div>
          </Metric>
          <Metric label="عامل الربح" value={p.pf === null ? '—' : fmtNum(p.pf, 1)} note="إجمالي الأرباح ÷ إجمالي الخسائر" />
          <Metric label="أكبر تراجع" value={pct(p.maxDD)} note="من القمة إلى القاع" color="#F2925F" />
          <Metric label="عدد الإشارات" value={fmtNum(p.n)} note="ذهب وفضة" />
        </div>

        {/* على الشاشات العريضة: المنحنى يميناً، والدقة حسب حالة السوق وآخر الإشارات يساراً */}
        <div className="xl:grid xl:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] xl:grid-rows-[auto_1fr] xl:gap-x-8">
        <div className="xl:col-start-1 xl:row-span-2 xl:row-start-1">
        <section className="mt-3.5 rounded-[20px] border border-ink/7 bg-card px-3.5 pt-4 pb-3">
          <div className="text-[13.5px] font-bold">الإشارات مقابل الشراء والاحتفاظ</div>
          <div className="mt-2 flex gap-4 text-xs">
            <span className="flex items-center gap-1.5 text-ink-2">
              <span className="h-0.5 w-3.5 bg-gold" />
              إشارات معيار{' '}
              <b dir="ltr" style={{ color: tone(p.strategy) }} data-testid="st-total">
                {pct(p.strategy)}
              </b>
            </span>
            <span className="flex items-center gap-1.5 text-ink-2">
              <span className="h-0.5 w-3.5 bg-silver" />
              شراء الذهب والاحتفاظ{' '}
              <b dir="ltr" style={{ color: tone(p.buyHold) }}>
                {pct(p.buyHold)}
              </b>
            </span>
          </div>
          <Curve p={p} />
          <p className="mt-2.5 mb-0 text-xs leading-[1.75] text-ink-2" data-testid="insight">
            <Bidi text={p.insight} />
          </p>
          {p.backtestShare > 0 ? (
            <p className="mt-1.5 mb-0 text-[11px] leading-[1.7] text-faint">
              منذ {fmtDayMonth(p.from)} · <bdi dir="ltr">{Math.round(p.backtestShare * 100)}%</bdi> من إشارات هذه الفترة اختبار رجعي على
              البيانات التاريخية بالقواعد نفسها، قبل إطلاق التطبيق.
            </p>
          ) : null}
        </section>

        </div>

        <div className="xl:col-start-2 xl:row-start-1 xl:[&>:first-child]:mt-3.5">
        <SectionTitle>الدقة حسب حالة السوق</SectionTitle>
        <SectionNote>لهذا يخبرك التطبيق بحالة السوق قبل أن تعتمد على الإشارة</SectionNote>
        <div className="mt-2.5 flex flex-col gap-3 rounded-[18px] border border-ink/7 bg-card p-3.5">
          {data.regimes.map((r) => (
            <div key={r.kind}>
              <div className="flex justify-between text-[12.5px]">
                <span className="text-ink-2">{r.name}</span>
                <span dir="ltr" className="font-bold" style={{ color: REGIME_COLORS[r.kind] }}>
                  {r.hit === null ? '—' : `${r.hit}%`}
                </span>
              </div>
              <div className="mt-1.5 h-1.5 overflow-hidden rounded-md bg-ink/7" role="meter" aria-label={`الدقة في ${r.name}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={r.hit ?? 0}>
                <div className="h-full rounded-md" style={{ width: `${r.hit ?? 0}%`, background: REGIME_COLORS[r.kind] }} />
              </div>
            </div>
          ))}
        </div>

        </div>

        <div className="xl:col-start-2 xl:row-start-2 xl:self-start">
        <SectionTitle>آخر الإشارات</SectionTitle>
        <SignalNote className="mx-0.5 mt-1" />
        <ul className="m-0 mt-2.5 list-none overflow-hidden rounded-[18px] border border-ink/7 bg-card p-0" aria-label="آخر الإشارات">
          {data.signals.map((s, i) => (
            <SignalRow key={s.id} s={s} first={i === 0} />
          ))}
        </ul>
        </div>
        </div>
        <Disclaimer className="mx-1 mt-3">
          يُحسب العائد من سعر الإشارة حتى الإغلاق بعد <bdi dir="ltr">{holdDays}</bdi> أيام تداول أو عند الوقف أو الهدف، بعد خصم فروق الأسعار (
          <bdi dir="ltr">{costBps}</bdi> نقطة أساس). الإشارات قبل {fmtDayMonth(data.launchDate)} نتائج اختبار رجعي. الأداء السابق لا يضمن
          النتائج المستقبلية، وهذه إشارات تحليلية وليست توصية بالبيع أو الشراء.
        </Disclaimer>

        <Link to="/portfolio?view=paper" className="mt-4 flex h-[50px] items-center justify-center gap-2 rounded-2xl bg-gold text-sm font-bold text-bg hover:text-bg lg:max-w-[420px]">
          جرّب الإشارات في المحفظة التجريبية
        </Link>
      </main>
    </>
  );
}
