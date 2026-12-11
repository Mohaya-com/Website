/** التنبؤ والإشارة: نطاقات الذهب لأسبوع/شهر/3 أشهر، مؤشر الاتجاه، والعوامل التي يزنها النموذج. */
import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import {
  GAUGE_COLORS, fmtNum, fmtTime, gaugeSegment, pct, smoothPath, spreadLabels,
  type DriverDTO, type ForecastDTO, type ForecastHorizonDTO, type Pt,
} from '@meyar/core';
import { Bidi } from '../components/Bidi';
import { IconNext, IconRecord, IconWave } from '../components/icons';
import { Disclaimer, LoadState, SampleBadge, SectionNote, SectionTitle, Segmented, SignalNote, SubHeader } from '../components/ui';
import { useApi } from '../lib/useApi';
import { useElementWidth } from '../lib/useElementWidth';

type HzKey = ForecastHorizonDTO['key'];

const W = 322;
const H = 186;
const PT = 10;
const PB = 10;
const TODAY_X = 180;
const END_X = 262;
const LABEL_GAP = 6;
/** أقصى عرض لتسمية السعر بجانب نهاية النطاق. */
const LABEL_W = 44;
const STEPS = [0, 0.1, 0.25, 0.45, 0.7, 1];
/** من هذا العرض فأكثر يتمدد الرسم أفقياً بدل أن يبقى بمقاس التصميم. */
const WIDE_FROM = 440;
const f1 = (n: number) => n.toFixed(1);

const REGIME_STYLE: Record<ForecastDTO['regime']['kind'], { color: string; bg: string; border: string }> = {
  range: { color: '#F2925F', bg: 'rgba(242,146,95,.08)', border: 'rgba(242,146,95,.25)' },
  up: { color: '#74D4A6', bg: 'rgba(116,212,166,.08)', border: 'rgba(116,212,166,.25)' },
  down: { color: '#8FB8DE', bg: 'rgba(143,184,222,.08)', border: 'rgba(143,184,222,.25)' },
};

/** أقواس المؤشر النصف دائري كما في التصميم (من بيع قوي إلى شراء قوي). */
const ARCS: { d: string; cap: boolean }[] = [
  { d: 'M30,130 A100,100 0 0 1 47.1,74.1', cap: true },
  { d: 'M49.1,71.2 A100,100 0 0 1 95.8,36', cap: false },
  { d: 'M99.1,34.9 A100,100 0 0 1 160.9,34.9', cap: false },
  { d: 'M164.2,36 A100,100 0 0 1 210.9,71.2', cap: false },
  { d: 'M212.9,74.1 A100,100 0 0 1 230,130', cap: true },
];
const ARC_COLORS = ['#E87A4C', '#F0B48A', '#7E786C', '#9EDFC0', '#4FBF8E'];

/** k: معامل العرض الأفقي (1 في إطار التصميم، وأقل على الشاشات الضيقة كي لا يخرج الرسم عنها). */
function useForecastGeometry(hist: number[], last: number, fc: ForecastHorizonDTO, k: number) {
  return useMemo(() => {
    const TX = TODAY_X * k;
    const EX = END_X * k;
    const vmax = Math.max(...hist, fc.hi80);
    const vmin = Math.min(...hist, fc.lo80);
    const pad = (vmax - vmin) * 0.04;
    const top = vmax + pad;
    const bot = vmin - pad;
    const y = (v: number) => PT + ((top - v) / (top - bot)) * (H - PT - PB);
    const pts: Pt[] = hist.map((v, i) => [(i * TX) / Math.max(1, hist.length - 1), y(v)]);
    const histLine = smoothPath(pts);
    const band = (hi: number, lo: number) => {
      const at = (t: number, off: number) => [TX + t * (EX - TX), y(last + (fc.median - last) * t + off * Math.sqrt(t))] as Pt;
      const up = STEPS.map((t) => at(t, hi - fc.median));
      const dn = STEPS.map((t) => at(t, -(fc.median - lo))).reverse();
      return 'M' + up.concat(dn).map((p) => f1(p[0]) + ',' + f1(p[1])).join(' L') + ' Z';
    };
    const tag = (v: number) => Math.round(y(v) - 8);
    const [hiTop, medTop, loTop] = spreadLabels(tag(fc.hi80), tag(fc.median), tag(fc.lo80), 18);
    return {
      histLine,
      tx: TX,
      ex: EX,
      w: W * k,
      histArea: histLine + ' L' + f1(TX) + ',' + H + ' L0,' + H + ' Z',
      band80: band(fc.hi80, fc.lo80),
      band50: band(fc.hi50, fc.lo50),
      todayY: y(last),
      medY: y(fc.median),
      hiTop,
      medTop,
      loTop,
    };
  }, [hist, last, fc, k]);
}

function ForecastChart({ hist, last, fc }: { hist: number[]; last: number; fc: ForecastHorizonDTO }) {
  const [ref, avail] = useElementWidth<HTMLDivElement>(W);
  // في إطار التصميم يتسع الرسم كاملاً (k = 1)؛ على الشاشات الأضيق ينكمش أفقياً كي تبقى التسميات داخلها،
  // وفي البطاقات العريضة (الشاشات اللوحية والحاسوب) يتمدد ليملأ البطاقة
  const fit = (avail - LABEL_GAP - LABEL_W) / END_X;
  const g = useForecastGeometry(hist, last, fc, avail >= WIDE_FROM ? fit : Math.min(1, fit));
  const svgW = Math.min(g.w, avail);
  const aria = `الرسم البياني للتنبؤ · ${fc.name}: المسار الأرجح ${fmtNum(fc.median)} دولار، ونطاق 80% بين ${fmtNum(fc.lo80)} و${fmtNum(fc.hi80)}`;
  return (
    <div ref={ref} dir="ltr" className="relative mt-3.5 h-[186px]">
      <svg width={f1(svgW)} height={H} viewBox={`0 0 ${f1(svgW)} ${H}`} className="block overflow-visible" role="img" aria-label={aria}>
        <defs>
          <linearGradient id="hf" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#E2BE6A" stopOpacity="0.22" />
            <stop offset="100%" stopColor="#E2BE6A" stopOpacity="0" />
          </linearGradient>
        </defs>
        {[30, 93, 156].map((gy) => (
          <line key={gy} x1="0" y1={gy} x2={f1(g.ex)} y2={gy} stroke="rgba(243,238,227,.06)" strokeDasharray="2 5" />
        ))}
        <path d={g.histArea} fill="url(#hf)" />
        <path d={g.band80} fill="rgba(226,190,106,.13)" data-testid="band80" />
        <path d={g.band50} fill="rgba(226,190,106,.24)" />
        <line x1={f1(g.tx)} y1="0" x2={f1(g.tx)} y2={H} stroke="rgba(243,238,227,.22)" strokeDasharray="2 4" />
        <path d={g.histLine} fill="none" stroke="#E2BE6A" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        <path d={`M${f1(g.tx)},${f1(g.todayY)} L${f1(g.ex)},${f1(g.medY)}`} fill="none" stroke="#F3EEE3" strokeWidth="1.8" strokeDasharray="5 4" strokeLinecap="round" />
        <circle cx={f1(g.tx)} cy={f1(g.todayY)} r="4.5" fill="#E2BE6A" stroke="#13110D" strokeWidth="2" />
        <circle cx={f1(g.ex)} cy={f1(g.medY)} r="3.5" fill="#F3EEE3" />
      </svg>
      <div className="absolute -top-1 text-[10.5px] text-muted" style={{ left: g.tx - 30 }} dir="rtl">
        اليوم
      </div>
      <div className="tnum absolute text-[11px] font-semibold text-up" style={{ top: g.hiTop, left: g.ex + LABEL_GAP }}>
        {fmtNum(fc.hi80)}
      </div>
      <div className="tnum absolute text-xs font-bold text-ink" style={{ top: g.medTop, left: g.ex + LABEL_GAP }} data-testid="med-label">
        {fmtNum(fc.median)}
      </div>
      <div className="tnum absolute text-[11px] font-semibold text-down" style={{ top: g.loTop, left: g.ex + LABEL_GAP }}>
        {fmtNum(fc.lo80)}
      </div>
    </div>
  );
}

function Gauge({ fc }: { fc: ForecastHorizonDTO }) {
  const seg = gaugeSegment(fc.score);
  return (
    <section className="mt-3.5 rounded-[22px] border border-gold/24 bg-card-2 px-4 pt-[18px] pb-4 text-center">
      <div className="text-xs text-muted">مؤشر الاتجاه · أفق {fc.name}</div>
      <div dir="ltr" className="relative mx-auto mt-2 h-[140px] w-[260px]">
        <svg width="260" height="140" viewBox="0 0 260 140" role="img" aria-label={`مؤشر الاتجاه: ${fc.label}`}>
          {ARCS.map((a, i) => (
            <path key={i} d={a.d} fill="none" stroke={ARC_COLORS[i]} strokeWidth="14" strokeLinecap={a.cap ? 'round' : undefined} opacity={seg === i ? 1 : 0.35} />
          ))}
          <g
            data-testid="needle"
            style={{ transform: `rotate(${Math.round(fc.score * 90)}deg)`, transformOrigin: '130px 130px', transition: 'transform .7s cubic-bezier(.2,.8,.2,1)' }}
          >
            <path d="M127,130 L130,46 L133,130 Z" fill="#F3EEE3" />
          </g>
          <circle cx="130" cy="130" r="9" fill="#15120C" stroke="#F3EEE3" strokeWidth="2.5" />
        </svg>
        <div className="absolute -bottom-[18px] left-0 text-[10.5px] text-[#E87A4C]" dir="rtl">
          بيع قوي
        </div>
        <div className="absolute right-0 -bottom-[18px] text-[10.5px] text-[#4FBF8E]" dir="rtl">
          شراء قوي
        </div>
      </div>
      <div className="mt-6 font-kufi text-2xl font-semibold" style={{ color: GAUGE_COLORS[seg] }} data-testid="signal-label">
        {fc.label}
      </div>
      <SignalNote className="mt-1" />
      <div className="mt-2 flex items-center justify-center gap-2.5">
        <span className="text-xs text-muted">درجة الثقة</span>
        <span
          className="block h-1.5 w-[110px] overflow-hidden rounded-md bg-ink/8"
          role="meter"
          aria-label="درجة الثقة"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={fc.confidence}
        >
          <span className="block h-full rounded-md bg-gold transition-[width] duration-500" style={{ width: `${fc.confidence}%` }} />
        </span>
        <span dir="ltr" className="tnum text-[13px] font-bold">
          {fc.confidence}%
        </span>
      </div>
    </section>
  );
}

function driverStyle(dir: DriverDTO['dir']) {
  if (dir > 0) return { color: '#74D4A6', bg: 'rgba(116,212,166,.12)', tag: 'داعم للذهب', rot: 0 };
  if (dir < 0) return { color: '#F2925F', bg: 'rgba(242,146,95,.12)', tag: 'ضاغط', rot: 180 };
  return { color: '#E2BE6A', bg: 'rgba(226,190,106,.12)', tag: 'غير محسوم', rot: 90 };
}

function DriverRow({ d, first, open, onToggle }: { d: DriverDTO; first: boolean; open: boolean; onToggle: () => void }) {
  const s = driverStyle(d.dir);
  const panel = `drv-${d.id}`;
  return (
    <div style={{ borderTop: first ? '0' : '1px solid rgba(243,238,227,.06)' }}>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        aria-controls={panel}
        className="flex w-full items-center gap-3 border-0 bg-transparent px-3.5 py-[13px] text-right text-inherit"
      >
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px]" style={{ background: s.bg, color: s.color }}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" style={{ transform: `rotate(${s.rot}deg)` }} aria-hidden="true">
            <path d="M12 19V5M6 11l6-6 6 6" />
          </svg>
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[13.5px] leading-[1.45] font-semibold">
            <Bidi text={d.title} />
          </span>
          <span className="mt-1.5 flex items-center gap-2">
            <span className="min-w-[58px] text-[11px] font-semibold" style={{ color: s.color }}>
              {s.tag}
            </span>
            <span className="block h-1 flex-1 overflow-hidden rounded bg-ink/8" aria-label={`وزن العامل ${d.weight}%`}>
              <span className="block h-full rounded" style={{ width: `${d.weight}%`, background: s.color }} />
            </span>
          </span>
        </span>
      </button>
      {open ? (
        <p id={panel} className="m-0 pr-[58px] pb-3.5 pl-3.5 text-[12.5px] leading-[1.75] text-ink-2">
          <Bidi text={d.why} />
        </p>
      ) : null}
    </div>
  );
}

export default function ForecastScreen() {
  const { data, error, reload } = useApi<ForecastDTO>('/api/forecast', { refreshMs: 5 * 60_000 });
  const [hz, setHz] = useState<HzKey>('week');
  const [openD, setOpenD] = useState(0);

  if (!data) {
    return (
      <>
        <SubHeader title="التنبؤ والإشارة" subtitle="الذهب · نماذج إحصائية تتحدث مع كل حدث" back="/" />
        <LoadState error={error} retry={reload} />
      </>
    );
  }

  const fc = data.horizons.find((h) => h.key === hz) ?? data.horizons[0]!;
  const rs = REGIME_STYLE[data.regime.kind];
  const exp = fc.expPct;
  const t = data.track;

  return (
    <>
      <SubHeader
        title="التنبؤ والإشارة"
        subtitle="الذهب · نماذج إحصائية تتحدث مع كل حدث"
        back="/"
        aside={<SampleBadge show={data.meta.mode === 'fixture'} className="mt-1.5 self-start" />}
      />
      <main className="scroll page-x min-h-0 flex-1 overflow-y-auto pt-2.5 pb-7 lg:pb-12">
        {/* على الشاشات العريضة: الأفق والرسم يميناً، والمؤشر وأسباب الإشارة يساراً */}
        <div className="xl:grid xl:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)] xl:grid-rows-[auto_1fr_auto] xl:gap-x-8">
        <div className="xl:col-start-1 xl:row-span-2 xl:row-start-1">
        <Segmented
          label="أفق التنبؤ"
          value={hz}
          onChange={setHz}
          options={data.horizons.map((h) => ({ key: h.key, label: h.name }))}
        />

        <div
          className="mt-2.5 flex items-center gap-2 rounded-xl border px-3 py-[9px] text-xs text-ink-2"
          style={{ background: rs.bg, borderColor: rs.border }}
          role="status"
        >
          <IconWave size={16} stroke={rs.color} strokeWidth={1.8} />
          <span>
            حالة السوق: <b style={{ color: rs.color }}>{data.regime.label}</b> · {data.regime.note}
          </span>
        </div>

        <section className="mt-3.5 rounded-[22px] border border-gold/14 bg-card px-3.5 pt-4 pb-3">
          <div className="flex items-center gap-3.5 text-[11px] text-muted">
            <span className="flex items-center gap-1.5">
              <span className="h-0.5 w-3.5 bg-gold" />
              السعر
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-0 w-3.5 border-t-2 border-dashed border-ink" />
              المسار الأرجح
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-2.5 w-3 rounded-[3px] bg-gold/28" />
              <Bidi text="نطاق 50% و80%" />
            </span>
          </div>
          <ForecastChart hist={data.hist} last={data.last} fc={fc} />
          <div className="mt-3 grid grid-cols-3 gap-2">
            <div className="rounded-xl bg-bg p-2.5">
              <div className="text-[10.5px] text-muted">المسار الأرجح</div>
              <div dir="ltr" className="tnum mt-[3px] text-right text-sm font-semibold" data-testid="tile-med">
                ${fmtNum(fc.median)}
              </div>
            </div>
            <div className="rounded-xl bg-bg p-2.5">
              <div className="text-[10.5px] text-muted">
                <Bidi text="نطاق 80%" />
              </div>
              <div dir="ltr" className="tnum mt-[3px] text-right text-[13px] font-semibold">
                {fmtNum(fc.lo80)}–{fmtNum(fc.hi80)}
              </div>
            </div>
            <div className="rounded-xl bg-bg p-2.5">
              <div className="text-[10.5px] text-muted">التغير المتوقع</div>
              <div dir="ltr" className="mt-[3px] text-right text-sm font-semibold" style={{ color: exp >= 0 ? '#74D4A6' : '#F2925F' }}>
                {pct(exp, 1, '+')}
              </div>
            </div>
          </div>
        </section>

        </div>

        <div className="xl:col-start-2 xl:row-start-1 xl:[&>:first-child]:mt-0">
        <Gauge fc={fc} />
        </div>

        <div className="xl:col-start-2 xl:row-start-2 xl:self-start">
        <SectionTitle>لماذا هذه الإشارة؟</SectionTitle>
        <SectionNote>العوامل التي يزنها النموذج الآن · اضغط لمعرفة السبب</SectionNote>
        <div className="mt-2.5 overflow-hidden rounded-[18px] border border-ink/6 bg-card">
          {data.drivers.map((d, i) => (
            <DriverRow key={d.id} d={d} first={i === 0} open={openD === i} onToggle={() => setOpenD(openD === i ? -1 : i)} />
          ))}
        </div>

        </div>

        <div className="xl:col-span-2 xl:row-start-3">
        <Link to="/track-record" className="mt-3.5 flex items-center gap-3 rounded-[18px] border border-gold/22 bg-card p-3.5 text-ink hover:text-ink">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gold/12">
            <IconRecord size={19} stroke="#E2BE6A" strokeWidth={1.7} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-bold">سجل الأداء الكامل</span>
            <span className="mt-[3px] block text-xs text-muted" data-testid="track-summary">
              {t ? (
                <>
                  صدق <bdi dir="ltr">{t.hit}%</bdi> · عامل الربح <bdi dir="ltr">{t.pf === null ? '—' : fmtNum(t.pf, 1)}</bdi> · أكبر تراجع{' '}
                  <span dir="ltr">{pct(t.maxDD)}</span> · {t.label}
                </>
              ) : (
                'لا توجد إشارات مكتملة بعد'
              )}
            </span>
          </span>
          <IconNext size={18} stroke="#E2BE6A" strokeWidth={1.9} />
        </Link>
        <Disclaimer>
          آخر تحديث للنموذج <bdi dir="ltr">{fmtTime(data.updatedAt)}</bdi> · البيانات: {data.meta.sources.map((s) => s.label).join('، ')}. إشارات تحليلية
          مبنية على نماذج إحصائية، وليست توصية بالبيع أو الشراء.
        </Disclaimer>
        </div>
        </div>
      </main>
    </>
  );
}
