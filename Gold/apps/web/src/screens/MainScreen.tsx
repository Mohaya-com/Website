/** الشاشة الرئيسية: السعر اللحظي، الرسم حسب الفترة، الدعم والمقاومة، العيارات بالريال والدولار. */
import { Link } from 'react-router';
import { fmtHeaderDate, fmtNum, fmtTime, goldSilverRatio, metalRows, rowPriceText, MINUS, type HistoryDTO, type HomeDTO, type Metal, type Timeframe } from '@meyar/core';
import { IconBank, IconBell, IconClock, IconForecast, IconNext, IconRecord, IconTarget, Logo } from '../components/icons';
import { PriceChart } from '../components/PriceChart';
import { Bidi } from '../components/Bidi';
import { LoadState, SampleBadge, Segmented } from '../components/ui';
import { useApi } from '../lib/useApi';
import { useNow } from '../lib/useNow';
import { useLive } from '../state/live';
import { usePrefs } from '../state/prefs';

const TF: { key: Timeframe; label: string }[] = [
  { key: 'hour', label: 'ساعة' },
  { key: 'day', label: 'يوم' },
  { key: 'week', label: 'أسبوع' },
  { key: 'month', label: 'شهر' },
  { key: 'year', label: 'سنة' },
];
const GOLD = '#E2BE6A';
const SILVER = '#C8CDD4';

export default function MainScreen() {
  const { metal, currency, tf, set } = usePrefs();
  const home = useApi<HomeDTO>('/api/home', { refreshMs: 60_000 });
  const hist = useApi<HistoryDTO>(`/api/history?metal=${metal}&tf=${tf}`, { refreshMs: tf === 'hour' || tf === 'day' ? 60_000 : 15 * 60_000 });
  const quotes = useLive((s) => s.quotes);
  const unreadLive = useLive((s) => s.unread);
  const mode = useLive((s) => s.mode) ?? home.data?.meta.mode;
  const now = useNow(30_000);

  const isGold = metal === 'gold';
  const accent = isGold ? GOLD : SILVER;
  const h = hist.data;
  const live = quotes[metal]?.price ?? null;
  const price = live ?? h?.last ?? null;
  const usdSar = home.data?.usdSar ?? useLive.getState().usdSar ?? null;
  const ratio = quotes.gold && quotes.silver ? goldSilverRatio(quotes.gold.price, quotes.silver.price) : null;
  const unread = (home.data?.unread ?? 0) + unreadLive;
  const source = useLive((s) => s.source);
  const updatedAt = quotes[metal]?.at;

  const chg = h && price !== null ? price - h.first : null;
  const chgPct = h && chg !== null ? (chg / h.first) * 100 : null;
  const up = (chg ?? 0) >= 0;
  const sign = up ? '+' : MINUS;
  const [pInt, pDec] = price !== null ? fmtNum(price, 2).split('.') : ['—', '—'];

  const rows = price !== null && usdSar ? metalRows(metal, price, usdSar) : [];
  const vals = h ? [...h.values.slice(0, -1), price ?? h.last] : [];
  const hi = vals.length ? Math.max(...vals) : null;
  const lo = vals.length ? Math.min(...vals) : null;

  return (
    <>
      <header className="page-x flex items-center justify-between pt-5 pb-2 lg:pt-8 lg:pb-3">
        <div className="flex items-center gap-2.5">
          {/* على الحاسوب الشعار في الشريط الجانبي، والترويسة باسم القسم */}
          <span className="lg:hidden">
            <Logo />
          </span>
          <div>
            <h1 className="m-0 font-kufi text-2xl leading-none font-semibold text-gold lg:text-[28px] lg:text-ink">
              <span className="lg:hidden">معيار</span>
              <span className="hidden lg:inline">الأسعار</span>
            </h1>
            <div className="mt-1 flex items-center gap-1.5 text-[11px] text-muted">
              <span>{fmtHeaderDate(now)}</span>
              <SampleBadge show={mode === 'fixture'} className="!px-1.5 !py-0 !text-[9.5px]" />
            </div>
          </div>
        </div>
        <Link
          to="/alerts"
          aria-label={unread ? `التنبيهات، ${unread} غير مقروءة` : 'التنبيهات'}
          className="relative box-border flex h-11 w-11 items-center justify-center rounded-[14px] border border-gold/20 bg-card"
        >
          <IconBell size={20} stroke={GOLD} strokeWidth={1.6} />
          {unread > 0 ? <span className="absolute top-2.5 left-[11px] h-[7px] w-[7px] rounded-full border-2 border-card bg-down" /> : null}
        </Link>
      </header>

      <main className="scroll page-x min-h-0 flex-1 overflow-y-auto pt-2 pb-7 lg:pb-12">
        {/* على الشاشات العريضة (من 1280) عمودان: السعر والرسم يميناً، والحدث والأدوات وأسعار العيارات يساراً.
            المجموعات بترتيب الجوال نفسه، والشبكة تضعها في أماكنها. */}
        <div className="xl:grid xl:grid-cols-[minmax(0,1fr)_minmax(340px,400px)] xl:items-start xl:gap-x-10">
        <div className="xl:col-start-1 xl:row-start-1">
        <div className="flex items-center justify-between">
          <Segmented<Metal>
            label="المعدن"
            value={metal}
            onChange={(m) => set({ metal: m })}
            accent={accent}
            boldInactive
            groupClassName="gap-1 p-1 rounded-2xl bg-card border border-gold/12"
            buttonClassName="!flex-none w-[78px] h-10 rounded-xl text-sm"
            options={[
              { key: 'gold', label: 'ذهب' },
              { key: 'silver', label: 'فضة' },
            ]}
          />
          <div className="text-left">
            <div className="text-[11px] text-muted">نسبة الذهب إلى الفضة</div>
            <div className="tnum mt-0.5 text-base font-semibold" dir="ltr">{ratio !== null ? ratio.toFixed(1) : '—'}</div>
          </div>
        </div>

        <section className="mt-[22px]" aria-live="polite" aria-atomic="false">
          <div className="flex items-center gap-2 text-xs text-muted">
            <span className="live h-[7px] w-[7px] shrink-0 rounded-full bg-up" />
            <span>مباشر · {isGold ? 'الذهب' : 'الفضة'} · السعر الفوري للأونصة</span>
          </div>
          <div dir="ltr" className="tnum mt-2 text-right text-[52px] leading-[1.1] font-light tracking-[-1.5px]" aria-label={price !== null ? `السعر ${fmtNum(price, 2)} دولار للأونصة` : undefined}>
            <span className="mr-1.5 align-[20px] text-2xl tracking-normal" style={{ color: accent }}>
              $
            </span>
            {pInt}
            <span className="text-[30px] text-faint">.{pDec}</span>
          </div>
          <div className="mt-2 flex items-center gap-2.5">
            {chg !== null && chgPct !== null ? (
              <span dir="ltr" className="tnum rounded-full px-[11px] py-[5px] text-[13px] font-semibold" style={{ background: up ? 'rgba(116,212,166,.13)' : 'rgba(242,146,95,.13)', color: up ? '#74D4A6' : '#F2925F' }}>
                {sign}
                {fmtNum(Math.abs(chg), 2)} ({sign}
                {Math.abs(chgPct).toFixed(2)}%)
              </span>
            ) : null}
            <span className="text-xs text-muted">{h?.label ?? ''}</span>
          </div>
          <div className="mt-2.5 flex items-center gap-1.5 text-[11px] text-faint">
            <IconClock size={12} strokeWidth={2} />
            <span>
              المصدر: {source?.label ?? '—'} · آخر تحديث {updatedAt ? fmtTime(updatedAt) : '—'} · {source?.delay ?? ''}
            </span>
          </div>
        </section>
        </div>

        <div className="xl:col-start-2 xl:row-start-1 xl:pt-1">
        {home.data?.banner ? (
          <Link to="/events" className="mt-[18px] flex items-center gap-3 rounded-2xl border border-gold/22 bg-card-2 px-3.5 py-3 xl:mt-0">
            <span className="flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-xl bg-gold/12">
              <IconBank size={20} stroke={GOLD} strokeWidth={1.6} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[13px] font-semibold text-ink">
                <Bidi text={home.data.banner.title} />
              </span>
              <span className="mt-0.5 block text-xs text-muted">
                <Bidi text={home.data.banner.text} />
              </span>
            </span>
            <IconNext size={18} stroke={GOLD} strokeWidth={1.8} />
          </Link>
        ) : null}

        <div className="mt-2.5 grid grid-cols-3 gap-2">
          {[
            { to: '/forecast', label: 'التنبؤ والإشارة', Icon: IconForecast },
            { to: '/opportunities', label: 'مناطق الدخول', Icon: IconTarget },
            { to: '/track-record', label: 'سجل الأداء', Icon: IconRecord },
          ].map(({ to, label, Icon }) => (
            <Link key={to} to={to} className="flex flex-col items-center gap-1.5 rounded-[14px] border border-ink/8 bg-card px-1.5 py-[11px] text-center text-xs font-semibold text-ink hover:text-ink">
              <Icon size={20} stroke={GOLD} />
              <span>{label}</span>
            </Link>
          ))}
        </div>

        </div>

        <div className="xl:col-start-1 xl:row-start-2">
        {h && home.data ? (
          <PriceChart history={h} live={live} levels={home.data.levels[metal]} metal={metal} accent={accent} />
        ) : (
          <div className="mt-3.5 h-[220px]">{hist.error ? <LoadState error={hist.error} retry={hist.reload} /> : <LoadState />}</div>
        )}

        <Segmented<Timeframe>
          label="الفترة الزمنية"
          value={tf}
          onChange={(t) => set({ tf: t })}
          accent={accent}
          className="mt-3.5"
          options={TF.map((t) => ({ key: t.key, label: t.label }))}
        />

        <div className="mt-3 grid grid-cols-3 gap-2">
          {[
            ['الأعلى', hi !== null ? fmtNum(hi, 2) : '—'],
            ['الأدنى', lo !== null ? fmtNum(lo, 2) : '—'],
            ['نطاق التذبذب', hi !== null && lo !== null ? (((hi - lo) / lo) * 100).toFixed(2) + '%' : '—'],
          ].map(([k, v]) => (
            <div key={k} className="rounded-[14px] border border-ink/6 bg-card px-3 py-[11px]">
              <div className="text-[11px] text-muted">{k}</div>
              <div dir="ltr" className="tnum mt-1 text-right text-sm font-semibold">
                {v}
              </div>
            </div>
          ))}
        </div>

        </div>

        <div className="xl:col-start-2 xl:row-start-2">
        <div className="mt-[26px] flex items-center justify-between xl:mt-3.5">
          <h2 className="m-0 font-kufi text-[19px] font-semibold">{isGold ? 'أسعار الذهب اليوم' : 'أسعار الفضة اليوم'}</h2>
          <Segmented
            label="العملة"
            variant="soft"
            value={currency}
            onChange={(c) => set({ currency: c })}
            groupClassName="gap-0.5 p-[3px] rounded-xl bg-card border border-gold/12"
            buttonClassName="!flex-none min-w-12 h-9 rounded-[9px] text-xs font-semibold"
            options={[
              { key: 'SAR', label: 'ريال' },
              { key: 'USD', label: 'دولار' },
            ]}
          />
        </div>

        <div className="mt-3 overflow-hidden rounded-[18px] border border-gold/12 bg-card">
          {rows.map((r, i) => (
            <div key={r.badge} className="flex items-center gap-3 px-4 py-[13px]" style={{ borderTop: i === 0 ? '0' : '1px solid rgba(243,238,227,.06)' }}>
              <div
                className="box-border flex h-11 w-11 items-center justify-center rounded-[13px] font-kufi text-sm font-semibold"
                style={{ border: `1px solid ${isGold ? 'rgba(226,190,106,.32)' : 'rgba(200,205,212,.32)'}`, background: isGold ? 'rgba(226,190,106,.07)' : 'rgba(200,205,212,.07)', color: accent }}
              >
                {r.badge}
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-sm font-semibold">{r.label}</div>
                <div className="mt-2 h-[3px] overflow-hidden rounded-[3px] bg-ink/8">
                  <div className="h-full rounded-[3px]" style={{ width: `${r.purityPct}%`, background: accent }} />
                </div>
              </div>
              <div className="min-w-[92px] text-left">
                <div dir="ltr" className="tnum text-base font-semibold">
                  {usdSar ? rowPriceText(r.priceSar, currency, usdSar) : '—'}
                </div>
                <div className="mt-0.5 text-[11px] text-faint">{r.unit}</div>
              </div>
            </div>
          ))}
        </div>
        <p className="mx-1 mt-3 mb-0 text-[11px] leading-[1.7] text-faint">
          سعر السوق قبل المصنعية والضريبة · سعر الصرف <span dir="ltr">{usdSar ?? '—'}</span> ريال للدولار
        </p>
        </div>
        </div>
      </main>
    </>
  );
}
