/**
 * الأسهم: أفضل 10 فرص شراء اليوم في السوقين السعودي والأمريكي، بخطة صفقة (دخول/هدف/وقف) ولوحة تفاصيل بالمسار المتوقع.
 * لا علاقة لهذه الشاشة بالذهب في المنطق أو العرض.
 */
import { useCallback, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { fmtNum, levelPrice, pct, scoreRingColor, stockPathGeometry, type SessionDTO, type StockDTO, type StocksDTO } from '@meyar/core';
import { Bidi } from '../components/Bidi';
import { IconCheck, IconClose, IconWarning } from '../components/icons';
import { Sheet } from '../components/Sheet';
import { Disclaimer, LoadState, SampleBadge, Segmented, TabHeader } from '../components/ui';
import { useApi } from '../lib/useApi';
import { useElementWidth } from '../lib/useElementWidth';

type MarketKey = 'all' | 'sa' | 'us';

const MKT_TAG: Record<StockDTO['market'], [string, string, string]> = {
  sa: ['تداول', 'rgba(116,212,166,.12)', '#74D4A6'],
  us: ['أمريكي', 'rgba(226,190,106,.13)', '#E2BE6A'],
};
const DOT: Record<SessionDTO['state'], string> = { open: '#74D4A6', later: '#E2BE6A', closed: '#6B6457' };
const LIST_TITLE: Record<MarketKey, string> = { all: 'أفضل 10 للشراء اليوم', sa: 'أفضل الأسهم السعودية اليوم', us: 'أفضل الأسهم الأمريكية اليوم' };

const money = (s: StockDTO, v: number) => (s.currency === 'SAR' ? `${fmtNum(v, 2)} ر.س` : `$${fmtNum(v, 2)}`);

function CorporateIcon({ kind }: { kind: StocksDTO['corporate'][number]['kind'] }) {
  const map = {
    dividend: ['rgba(116,212,166,.1)', '#74D4A6', 'M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17zM12 7v10M9.5 9.5c0-1 1-1.5 2.5-1.5s2.5.7 2.5 1.8c0 2.7-5 1.5-5 4.2 0 1 1 1.8 2.5 1.8s2.5-.6 2.5-1.6'],
    assembly: ['rgba(226,190,106,.1)', '#E2BE6A', 'M9 5a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM17 6.6a2.4 2.4 0 1 0 0 4.8 2.4 2.4 0 0 0 0-4.8zM3.5 19c.6-3 2.8-5 5.5-5s4.9 2 5.5 5M14.5 14.6c2.5-.3 4.8 1.4 5.5 4.4'],
    earnings: ['rgba(143,184,222,.12)', '#8FB8DE', 'M6.5 5h11a3 3 0 0 1 3 3v9a3 3 0 0 1-3 3h-11a3 3 0 0 1-3-3V8a3 3 0 0 1 3-3zM8 3v4M16 3v4M3.5 10h17'],
  } as const;
  const [bg, fg, d] = map[kind];
  return (
    <span className="flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-[11px]" style={{ background: bg, color: fg }}>
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d={d} />
      </svg>
    </span>
  );
}

function StockCard({ s, onOpen }: { s: StockDTO; onOpen: () => void }) {
  const [mkt, mBg, mFg] = MKT_TAG[s.market];
  const stopW = (Math.abs(s.stopPct) / (Math.abs(s.stopPct) + s.tgtPct)) * 100;
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-haspopup="dialog"
      className="mt-2.5 block w-full rounded-[18px] border border-ink/7 bg-card p-3.5 text-right text-inherit"
    >
      <span className="flex items-center gap-3">
        <span className="w-[26px] shrink-0 text-center font-kufi text-[21px] font-semibold text-gold">
          <span className="sr-only">المرتبة </span>
          {s.rank}
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5">
            <span className="text-[15px] font-semibold">{s.name}</span>
            <span className="rounded-md px-[7px] py-px text-[10px] font-bold" style={{ background: mBg, color: mFg }}>
              {mkt}
            </span>
          </span>
          <span className="mt-0.5 block text-[11.5px] text-muted">
            {s.ticker} · {s.sector}
          </span>
        </span>
        <span dir="ltr" className="relative h-11 w-11 shrink-0">
          <svg width="44" height="44" viewBox="0 0 44 44" aria-hidden="true">
            <circle cx="22" cy="22" r="17" fill="none" stroke="rgba(243,238,227,.08)" strokeWidth="4" />
            <circle
              cx="22"
              cy="22"
              r="17"
              fill="none"
              stroke={scoreRingColor(s.tier)}
              strokeWidth="4"
              strokeLinecap="round"
              strokeDasharray={`${((s.score / 100) * 106.8).toFixed(1)} 106.8`}
              transform="rotate(-90 22 22)"
            />
          </svg>
          <span className="absolute inset-0 flex items-center justify-center text-[13px] font-bold">
            <span className="sr-only">تقييم </span>
            {s.score}
          </span>
        </span>
      </span>
      <span className="mt-3 flex items-center gap-2.5">
        <span className="shrink-0 rounded-[10px] bg-up/8 px-[9px] py-1.5 text-center">
          <span dir="ltr" className="block text-sm font-bold text-up">
            {pct(s.expPct, 1, '+')}
          </span>
          <span className="block text-[10px] text-muted">متوقع اليوم</span>
        </span>
        <span className="min-w-0 flex-1">
          <span dir="ltr" className="flex h-2 overflow-hidden rounded-[5px] bg-ink/6">
            <span style={{ width: `${stopW.toFixed(1)}%`, background: 'rgba(242,146,95,.7)' }} />
            <span className="w-[3px] bg-ink" />
            <span className="flex-1" style={{ background: 'rgba(116,212,166,.7)' }} />
          </span>
          <span dir="ltr" className="tnum mt-[5px] flex justify-between text-[10.5px]">
            <span className="text-down">
              <span className="sr-only">الوقف </span>
              {pct(s.stopPct)}
            </span>
            <span className="text-muted">الدخول</span>
            <span className="text-up">
              <span className="sr-only">الهدف </span>
              {pct(s.tgtPct, 1, '+')}
            </span>
          </span>
        </span>
      </span>
      <span className="mt-2.5 flex flex-wrap items-center gap-1.5">
        <span className="rounded-full bg-ink/7 px-[9px] py-[3px] text-[11px] font-semibold text-ink-2">{s.tag}</span>
        <span className="text-[11px] text-faint">
          ثقة <bdi dir="ltr">{s.confidence}%</bdi> · عائد/مخاطرة <bdi dir="ltr">{fmtNum(s.rr, 1)}</bdi>
        </span>
      </span>
    </button>
  );
}

/** مساحة التسميات يمين الرسم (الهدف، الدخول، الوقف): 60 من عرض التصميم 350. */
const PATH_LABELS_W = 60;

function PathChart({ s }: { s: StockDTO }) {
  const [ref, W] = useElementWidth<HTMLDivElement>(350);
  const plotW = W - PATH_LABELS_W;
  const g = useMemo(() => stockPathGeometry(s.expPct, s.tgtPct, s.stopPct, plotW), [s.expPct, s.tgtPct, s.stopPct, plotW]);
  const labelX = plotW + 8;
  return (
    <div ref={ref} dir="ltr" className="relative mt-3 h-40">
      <svg
        width={W}
        height="160"
        viewBox={`0 0 ${W} 160`}
        className="block max-w-full overflow-visible"
        role="img"
        aria-label={`المسار المتوقع للسهم خلال الجلسة: الأرجح ${pct(s.expPct, 1, '+')}، الهدف ${pct(s.tgtPct, 1, '+')}، الوقف ${pct(s.stopPct)}`}
      >
        <line x1="0" y1={g.yTgt} x2={plotW} y2={g.yTgt} stroke="#74D4A6" strokeDasharray="4 4" strokeWidth="1.4" />
        <line x1="0" y1={g.yEntry} x2={plotW} y2={g.yEntry} stroke="rgba(243,238,227,.35)" strokeDasharray="2 4" />
        <line x1="0" y1={g.yStop} x2={plotW} y2={g.yStop} stroke="#F2925F" strokeDasharray="4 4" strokeWidth="1.4" />
        <path d={g.b80} fill="rgba(226,190,106,.12)" />
        <path d={g.b50} fill="rgba(226,190,106,.24)" />
        <path d={g.med} fill="none" stroke="#E2BE6A" strokeWidth="2.2" strokeLinecap="round" />
        <circle cx="0" cy={g.yEntry} r="4.5" fill="#F3EEE3" stroke="#12100C" strokeWidth="2" />
      </svg>
      <div className="absolute text-[11px] font-bold text-up" style={{ top: g.tTgt, left: labelX }}>
        {pct(s.tgtPct, 1, '+')}
      </div>
      <div className="absolute text-[11px] font-semibold text-muted" style={{ top: g.tEntry, left: labelX }} dir="rtl">
        الدخول
      </div>
      <div className="absolute text-[11px] font-bold text-down" style={{ top: g.tStop, left: labelX }}>
        {pct(s.stopPct)}
      </div>
    </div>
  );
}

function StockSheet({ s, session, onClose }: { s: StockDTO; session: SessionDTO | undefined; onClose: () => void }) {
  const [mkt, mBg, mFg] = MKT_TAG[s.market];
  const lvl = (p: number) => (s.last ? `${money(s, levelPrice(s.last, p))} · ${pct(p, 1, '+')}` : pct(p, 1, '+'));
  return (
    <Sheet label={s.name} onClose={onClose}>
      <div className="mt-3 flex items-start justify-between">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="m-0 font-kufi text-[23px] leading-[1.25] font-semibold">{s.name}</h2>
            <span className="rounded-md px-2 py-0.5 text-[10.5px] font-bold" style={{ background: mBg, color: mFg }}>
              {mkt}
            </span>
          </div>
          <div className="mt-0.5 text-xs text-muted">
            {s.ticker} · {s.sector}
            {session ? (
              <>
                {' · '}
                <Bidi text={session.label} />
              </>
            ) : null}
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="إغلاق"
          data-autofocus
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[14px] border border-ink/12 bg-tile-2 text-ink-2"
        >
          <IconClose size={18} strokeWidth={2} />
        </button>
      </div>

      <div className="mt-3.5 grid grid-cols-3 gap-2">
        <div className="rounded-[13px] bg-tile p-2.5 text-center">
          <div className="text-[10.5px] text-muted">تقييم معيار</div>
          <div className="mt-0.5 text-xl font-bold" style={{ color: scoreRingColor(s.tier) }}>
            {s.score}
          </div>
        </div>
        <div className="rounded-[13px] bg-tile p-2.5 text-center">
          <div className="text-[10.5px] text-muted">ثقة التنبؤ</div>
          <div dir="ltr" className="mt-0.5 text-xl font-bold">
            {s.confidence}%
          </div>
        </div>
        <div className="rounded-[13px] bg-tile p-2.5 text-center">
          <div className="text-[10.5px] text-muted">عائد/مخاطرة</div>
          <div dir="ltr" className="mt-0.5 text-xl font-bold text-gold">
            {fmtNum(s.rr, 1)}
          </div>
        </div>
      </div>

      <h3 className="mt-5 mb-0 text-[15px] font-bold">المسار المتوقع خلال الجلسة</h3>
      <PathChart s={s} />
      {session ? (
        <div dir="ltr" className="mt-1.5 flex justify-between text-[10.5px] text-faint" style={{ width: `calc(100% - ${PATH_LABELS_W}px)` }}>
          {session.times.map((t) => (
            <span key={t}>{t}</span>
          ))}
        </div>
      ) : null}

      <dl className="m-0 mt-4 overflow-hidden rounded-2xl bg-tile">
        <div className="flex items-center justify-between px-3.5 py-3">
          <dt className="text-[13px] text-ink-2">الدخول</dt>
          <dd className="m-0 text-[13px] font-bold">
            {s.last ? (
              <>
                قرب الافتتاح · آخر إغلاق <bdi dir="ltr">{money(s, s.last)}</bdi>
              </>
            ) : (
              'قرب سعر الافتتاح'
            )}
          </dd>
        </div>
        <div className="flex items-center justify-between border-t border-ink/6 px-3.5 py-3">
          <dt className="text-[13px] text-ink-2">الهدف</dt>
          <dd className="m-0 text-[13px] font-bold text-up">
            <Bidi text={lvl(s.tgtPct)} />
          </dd>
        </div>
        <div className="flex items-center justify-between border-t border-ink/6 px-3.5 py-3">
          <dt className="text-[13px] text-ink-2">وقف الخسارة</dt>
          <dd className="m-0 text-[13px] font-bold text-down">
            <Bidi text={lvl(s.stopPct)} />
          </dd>
        </div>
      </dl>

      <h3 className="mt-5 mb-0 text-[15px] font-bold">لماذا في القائمة اليوم؟</h3>
      <ul className="m-0 list-none p-0">
        {s.reasons.map((r) => (
          <li key={r} className="mt-2.5 flex items-start gap-2.5">
            <span className="mt-px flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-[7px] bg-gold/12">
              <IconCheck size={12} stroke="#E2BE6A" strokeWidth={3} />
            </span>
            <span className="text-[13px] leading-[1.75] text-ink-2">
              <Bidi text={r} />
            </span>
          </li>
        ))}
      </ul>
      <div className="mt-3 flex items-start gap-2.5 rounded-[13px] bg-down/7 p-3">
        <IconWarning size={18} stroke="#F2925F" strokeWidth={1.9} className="mt-0.5 shrink-0" />
        <span className="text-[12.5px] leading-[1.7] text-ink-2">
          <Bidi text={s.risk} />
        </span>
      </div>

      <div className="mt-[18px] flex gap-2">
        <Link to="/alerts" className="flex h-[46px] flex-1 items-center justify-center rounded-[14px] bg-gold text-sm font-bold text-bg hover:text-bg">
          تنبيه عند الدخول
        </Link>
        <Link
          to={`/portfolio?view=paper&add=${encodeURIComponent(s.id)}`}
          className="box-border flex h-[46px] flex-1 items-center justify-center rounded-[14px] border border-blue text-sm font-bold text-blue hover:text-blue"
        >
          جرّبها تجريبياً
        </Link>
      </div>
      <Disclaimer className="mx-0.5 mt-3.5">تحليل آلي لأغراض المعلومات، وليس توصية استثمارية. راجع مستشاراً مرخصاً قبل أي قرار.</Disclaimer>
    </Sheet>
  );
}

export default function StocksScreen() {
  const { data, error, reload } = useApi<StocksDTO>('/api/stocks', { refreshMs: 5 * 60_000 });
  const [mkt, setMkt] = useState<MarketKey>('all');
  const [how, setHow] = useState(false);
  const [selId, setSelId] = useState<string | null>(null);
  const close = useCallback(() => setSelId(null), []);

  if (!data) {
    return (
      <>
        <TabHeader title="الأسهم" subtitle="أفضل 10 فرص شراء اليوم · السعودية وأمريكا" />
        <LoadState error={error} retry={reload} />
      </>
    );
  }

  const counts = { all: data.items.length, sa: data.items.filter((x) => x.market === 'sa').length, us: data.items.filter((x) => x.market === 'us').length };
  const items = data.items.filter((x) => mkt === 'all' || x.market === mkt);
  const sel = data.items.find((x) => x.id === selId) ?? null;
  const w = data.weights;
  const pctW = (v: number) => `${Math.round(v * 100)}%`;

  return (
    <>
      <TabHeader
        title="الأسهم"
        subtitle={`أفضل ${data.items.length} فرص شراء اليوم · السعودية وأمريكا`}
        aside={<SampleBadge show={data.meta.mode === 'fixture'} />}
      />
      <main className="scroll page-x min-h-0 flex-1 overflow-y-auto pt-2.5 pb-7 lg:pb-12" aria-hidden={sel ? true : undefined}>
        {/* على الحاسوب: الجلستان ومحركات اليوم جنباً إلى جنب، والقائمة بطاقتان أو ثلاث في الصف */}
        <div className="xl:grid xl:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)] xl:items-stretch xl:gap-3">
        <div className="grid grid-cols-2 gap-2">
          {data.sessions.map((ss) => (
            <div key={ss.market} className="rounded-2xl border border-ink/7 bg-card p-3" data-testid={`session-${ss.market}`}>
              <div className="flex items-center gap-1.5 text-xs font-bold">
                <span className="h-[7px] w-[7px] rounded-full" style={{ background: DOT[ss.state] }} role="img" aria-label={ss.stateText} />
                {ss.name}
              </div>
              <div className="mt-1 text-[11.5px] text-muted">
                <Bidi text={ss.label} />
              </div>
              <div className="mt-0.5 text-[11px] text-faint">
                <Bidi text={ss.note} />
              </div>
            </div>
          ))}
        </div>

        {data.drivers.length || data.strong.length || data.weak.length ? (
          <section className="mt-3 rounded-[18px] border border-gold/26 bg-card-2 p-3.5 xl:mt-0" aria-labelledby="drivers-title">
            <h2 id="drivers-title" className="m-0 text-[13px] font-bold">
              محركات جلسة اليوم
            </h2>
            {data.drivers.length ? (
              <ul className="m-0 mt-2.5 flex list-none flex-col gap-2 p-0">
                {data.drivers.map((d) => (
                  <li key={d} className="flex items-start gap-2.5 text-[12.5px] leading-[1.65] text-ink-2">
                    <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-gold" />
                    <span>
                      <Bidi text={d} />
                    </span>
                  </li>
                ))}
              </ul>
            ) : null}
            <div className="mt-3 flex flex-wrap gap-1.5">
              {data.strong.length ? <span className="rounded-[10px] bg-up/10 px-2.5 py-[5px] text-[11.5px] font-semibold text-up">أقوى: {data.strong.join(' · ')}</span> : null}
              {data.weak.length ? <span className="rounded-[10px] bg-down/10 px-2.5 py-[5px] text-[11.5px] font-semibold text-down">أضعف: {data.weak.join(' · ')}</span> : null}
            </div>
          </section>
        ) : null}
        </div>

        <Segmented
          label="السوق"
          className="mt-[18px] lg:max-w-[560px]"
          value={mkt}
          onChange={setMkt}
          options={[
            { key: 'all', label: `الكل (${counts.all})` },
            { key: 'sa', label: `السعودي (${counts.sa})` },
            { key: 'us', label: `الأمريكي (${counts.us})` },
          ]}
        />

        <div className="mt-4 flex items-center justify-between gap-2">
          <h2 className="m-0 font-kufi text-lg font-semibold">{LIST_TITLE[mkt]}</h2>
          <button
            type="button"
            onClick={() => setHow(!how)}
            aria-expanded={how}
            aria-controls="how-ranked"
            aria-label="كيف نرتّب"
            className="h-9 w-9 rounded-[10px] border border-gold/25 bg-transparent text-[15px] font-bold text-gold"
          >
            ؟
          </button>
        </div>
        {how ? (
          <div id="how-ranked" className="mt-2.5 rounded-[14px] border border-gold/16 bg-gold/6 px-3.5 py-3 text-xs leading-[1.8] text-ink-2">
            يرتّب النموذج الأسهم بدرجة من 100 تجمع: أثر أحداث اليوم على القطاع (<bdi dir="ltr">{pctW(w.event)}</bdi>)، والزخم والسيولة قبل الجلسة (
            <bdi dir="ltr">{pctW(w.momentum)}</bdi>)، ونسبة العائد إلى المخاطرة في خطة الصفقة (<bdi dir="ltr">{pctW(w.plan)}</bdi>). الخطة تبدأ من سعر الافتتاح.
          </div>
        ) : null}

        <div data-testid="stock-list" className="lg:grid lg:grid-cols-2 lg:gap-x-3 2xl:grid-cols-3">
          {items.map((s) => (
            <StockCard key={s.id} s={s} onOpen={() => setSelId(s.id)} />
          ))}
        </div>
        {items.length === 0 ? <div className="mt-2.5 rounded-[18px] bg-card px-4 py-[22px] text-center text-[13px] text-muted">لا توجد أسهم بهذه التصفية اليوم</div> : null}

        <h2 className="mx-0.5 mt-6 mb-0 font-kufi text-lg font-semibold">توزيعات وجمعيات قادمة</h2>
        <ul className="m-0 mt-2.5 list-none overflow-hidden rounded-[18px] border border-ink/7 bg-card p-0">
          {data.corporate.map((c, i) => (
            <li key={c.title} className="flex items-center gap-3 px-3.5 py-3" style={{ borderTop: i ? '1px solid rgba(243,238,227,.06)' : '0' }}>
              <CorporateIcon kind={c.kind} />
              <span className="min-w-0 flex-1">
                <span className="block text-[13.5px] font-semibold">
                  <Bidi text={c.title} />
                </span>
                <span className="mt-px block text-[11.5px] text-muted">{c.sub}</span>
              </span>
            </li>
          ))}
        </ul>

        <Disclaimer>
          القائمة والدرجات والخطط مخرجات نموذج تحليلي توضيحية، وليست توصية بالبيع أو الشراء. التداول اليومي عالي المخاطر. المصادر:{' '}
          {data.meta.sources.map((s) => `${s.name} (${s.delay})`).join('، ')}.
        </Disclaimer>
      </main>
      {sel ? <StockSheet s={sel} session={data.sessions.find((x) => x.market === sel.market)} onClose={close} /> : null}
    </>
  );
}
