/**
 * المحفظة الحقيقية والتجريبية: القيمة والتوزيع، التعرّض لبيان التضخم، محاكي «ماذا لو»، حاسبة حجم الصفقة، والمقتنيات.
 * التجريبية تشتري وتبيع بسعر السوق من رصيد افتراضي. القيم تعيد التقييم مع كل سعر لحظي للمعادن.
 */
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router';
import {
  allocationSegments, exposureRange, fmtNum, MINUS, portfolioTotals, positionSize, scenarioImpacts,
  type HoldingDTO, type PortfolioDTO,
} from '@meyar/core';
import { Bidi } from '../components/Bidi';
import { IconPlus, IconTrophy } from '../components/icons';
import { Sheet } from '../components/Sheet';
import { Disclaimer, LoadState, SampleBadge, SectionNote, SectionTitle, Segmented } from '../components/ui';
import { api } from '../lib/api';
import { useApi } from '../lib/useApi';
import { useLive } from '../state/live';

type Mode = PortfolioDTO['mode'];
const UP = '#74D4A6';
const DOWN = '#F2925F';
const fmt = (n: number) => fmtNum(Math.round(n));
const sgn = (n: number, f: (x: number) => string) => (n > 0 ? '+' : n < 0 ? MINUS : '') + f(Math.abs(n));
const toneBg = (v: number) => (v >= 0 ? 'rgba(116,212,166,.13)' : 'rgba(242,146,95,.13)');
const toneFg = (v: number) => (v >= 0 ? UP : DOWN);
const parse = (s: string) => (s.trim() === '' ? NaN : Number(s));
const UNIT: Record<HoldingDTO['asset']['type'], string> = { metal: 'غرام', stock: 'سهم', cash: 'ر.س' };

const inputCls =
  'mt-1 box-border h-11 w-full rounded-[11px] border border-gold/24 bg-bg px-3 text-left text-[15px] font-semibold text-ink';

function Field({ id, label, value, onChange, step, border, placeholder }: { id: string; label: string; value: string; onChange: (v: string) => void; step?: string; border?: string; placeholder?: string }) {
  return (
    <div>
      <label htmlFor={id} className="block text-[11.5px] text-muted">
        {label}
      </label>
      <input
        id={id}
        type="number"
        inputMode="decimal"
        step={step}
        dir="ltr"
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        className={inputCls}
        style={border ? { borderColor: border } : undefined}
      />
    </div>
  );
}

/** يعيد تقييم المعادن بسعر الأونصة اللحظي دون انتظار تحديث الخادم. */
function useLiveHoldings(data: PortfolioDTO | undefined): HoldingDTO[] {
  const quotes = useLive((s) => s.quotes);
  return useMemo(() => {
    if (!data) return [];
    return data.holdings.map((h) => {
      if (h.asset.type !== 'metal') return h;
      const base = data.spot[h.asset.metal];
      const live = quotes[h.asset.metal]?.price;
      if (!base || !live || live === base) return h;
      const f = live / base;
      return { ...h, value: h.value * f, unitPrice: h.unitPrice !== null ? h.unitPrice * f : null };
    });
  }, [data, quotes]);
}

type SheetState = { type: 'add'; kind?: 'metal-gold' | 'metal-silver' | 'stock' | 'cash'; stockId?: string } | { type: 'edit'; id: string } | null;

function AddSheet({ data, preset, onDone, onClose }: { data: PortfolioDTO; preset: Extract<SheetState, { type: 'add' }>; onDone: (d: PortfolioDTO) => void; onClose: () => void }) {
  const paper = data.mode === 'paper';
  const kinds = [
    { key: 'metal-gold' as const, label: 'ذهب' },
    { key: 'metal-silver' as const, label: 'فضة' },
    { key: 'stock' as const, label: 'سهم' },
    ...(paper ? [] : [{ key: 'cash' as const, label: 'نقد' }]),
  ];
  const [kind, setKind] = useState(preset.kind ?? 'metal-gold');
  const metals = data.assets.metals.filter((m) => m.metal === (kind === 'metal-silver' ? 'silver' : 'gold'));
  const [metalKey, setMetalKey] = useState(metals[0]?.key ?? '');
  const [stockId, setStockId] = useState(preset.stockId ?? data.assets.stocks[0]?.id ?? '');
  const stock = data.assets.stocks.find((s) => s.id === stockId);
  const metal = data.assets.metals.find((m) => m.key === metalKey);
  const unitPrice = kind === 'stock' ? (stock?.unitPrice ?? null) : kind === 'cash' ? 1 : (metal?.unitPrice ?? null);
  const initialQty = (() => {
    if (!paper || preset.kind !== 'stock' || !stock?.unitPrice || !data.paper) return '';
    const budget = Math.min(data.paper.cash, (data.paper.capital * data.paper.tradePct) / 100);
    const n = Math.floor(budget / stock.unitPrice);
    return n > 0 ? String(n) : '';
  })();
  const [qty, setQty] = useState(initialQty);
  const [cost, setCost] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const q = parse(qty);
  const market = unitPrice !== null && Number.isFinite(q) && q > 0 ? unitPrice * q : null;
  const unit = kind === 'stock' ? 'سهم' : kind === 'cash' ? 'ر.س' : 'غرام';

  const pickKind = (k: typeof kind) => {
    setKind(k);
    const first = data.assets.metals.find((m) => m.metal === (k === 'metal-silver' ? 'silver' : 'gold'));
    if (first) setMetalKey(first.key);
    setError(null);
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const c = parse(cost);
    const body =
      kind === 'stock'
        ? { kind: 'stock', stockId, qty: q, ...(!paper && Number.isFinite(c) ? { cost: c } : {}) }
        : kind === 'cash'
          ? { kind: 'cash', qty: q }
          : { kind: 'metal', metalKey, qty: q, ...(!paper && Number.isFinite(c) ? { cost: c } : {}) };
    try {
      if (!Number.isFinite(q) || q <= 0) throw new Error('أدخل كمية صحيحة أكبر من صفر');
      onDone(await api<PortfolioDTO>(`/api/portfolio/${data.mode}/holdings`, { method: 'POST', json: body }));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet label={paper ? 'شراء تجريبي' : 'إضافة مقتنى'} onClose={onClose} height={560}>
      <form onSubmit={submit} noValidate>
        <div className="mt-3.5 flex items-center justify-between">
          <h2 className="m-0 font-kufi text-xl font-semibold">{paper ? 'شراء تجريبي' : 'إضافة مقتنى'}</h2>
          <button type="button" onClick={onClose} className="h-10 rounded-xl border border-ink/12 bg-transparent px-3.5 text-[13px] font-semibold text-muted">
            إغلاق
          </button>
        </div>
        <Segmented label="نوع المقتنى" className="mt-3.5" value={kind} onChange={pickKind} options={kinds} variant="soft" />
        {kind === 'metal-gold' || kind === 'metal-silver' ? (
          <Segmented
            label={kind === 'metal-gold' ? 'العيار' : 'النقاء'}
            className="mt-2.5"
            value={metalKey}
            onChange={setMetalKey}
            options={metals.map((m) => ({ key: m.key, label: m.short }))}
            dir="ltr"
          />
        ) : null}
        {kind === 'stock' ? (
          <div className="mt-2.5">
            <label htmlFor="add-stock" className="block text-[11.5px] text-muted">
              السهم
            </label>
            <select id="add-stock" value={stockId} onChange={(e) => setStockId(e.target.value)} className={`${inputCls} text-right`} dir="rtl">
              {data.assets.stocks.map((s) => (
                <option key={s.id} value={s.id} disabled={s.unitPrice === null}>
                  {s.name} · {s.market === 'sa' ? 'تداول' : 'أمريكي'}
                </option>
              ))}
            </select>
          </div>
        ) : null}
        <div className="mt-2.5 grid grid-cols-2 gap-2.5">
          <Field id="add-qty" label={`الكمية (${unit})`} value={qty} onChange={setQty} step={kind === 'stock' ? '1' : '0.01'} />
          {!paper && kind !== 'cash' ? (
            <Field id="add-cost" label="التكلفة الإجمالية (ر.س)" value={cost} onChange={setCost} step="0.01" placeholder={market !== null ? String(Math.round(market)) : ''} />
          ) : null}
        </div>
        <p className="mt-2.5 mb-0 text-[12px] text-muted" aria-live="polite">
          {unitPrice !== null && kind !== 'cash' ? (
            <>
              سعر {kind === 'stock' ? 'السهم' : 'الغرام'} الآن <bdi dir="ltr">{fmtNum(unitPrice, 2)}</bdi> ر.س
              {market !== null ? (
                <>
                  {' '}
                  · القيمة <bdi dir="ltr">{fmt(market)}</bdi> ر.س
                </>
              ) : null}
            </>
          ) : null}
          {paper && data.paper ? (
            <>
              <br />
              النقد الافتراضي المتاح <bdi dir="ltr">{fmt(data.paper.cash)}</bdi> ر.س
            </>
          ) : null}
        </p>
        {!paper && kind !== 'cash' ? <p className="mt-1 mb-0 text-[11px] text-faint">اترك التكلفة فارغة لاعتماد القيمة الحالية</p> : null}
        {error ? (
          <p role="alert" className="mt-2.5 mb-0 rounded-[11px] bg-down/10 px-3 py-2.5 text-[12px] font-semibold text-down">
            <Bidi text={error} />
          </p>
        ) : null}
        <button type="submit" disabled={busy} className="mt-3.5 h-12 w-full rounded-[14px] border-0 bg-gold text-[15px] font-bold text-bg disabled:opacity-60">
          {paper ? 'شراء تجريبي' : 'إضافة'}
        </button>
      </form>
    </Sheet>
  );
}

function EditSheet({ data, h, onDone, onClose }: { data: PortfolioDTO; h: HoldingDTO; onDone: (d: PortfolioDTO) => void; onClose: () => void }) {
  const paper = data.mode === 'paper';
  const [qty, setQty] = useState(String(h.qty));
  const [cost, setCost] = useState(String(Math.round(h.cost * 100) / 100));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const unit = UNIT[h.asset.type];
  const isCash = h.asset.type === 'cash';

  const run = async (fn: () => Promise<PortfolioDTO>) => {
    setBusy(true);
    setError(null);
    try {
      onDone(await fn());
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const save = (e: FormEvent) => {
    e.preventDefault();
    const q = parse(qty);
    const c = parse(cost);
    void run(() => {
      if (!Number.isFinite(q) || q <= 0) return Promise.reject(new Error('أدخل كمية صحيحة أكبر من صفر'));
      return api<PortfolioDTO>(`/api/portfolio/${data.mode}/holdings/${h.id}`, { method: 'PATCH', json: { qty: q, ...(!paper && !isCash && Number.isFinite(c) ? { cost: c } : {}) } });
    });
  };
  const remove = () => void run(() => api<PortfolioDTO>(`/api/portfolio/${data.mode}/holdings/${h.id}`, { method: 'DELETE' }));

  return (
    <Sheet label={`تعديل ${h.label}`} onClose={onClose} height={480}>
      <form onSubmit={save} noValidate>
        <div className="mt-3.5 flex items-center justify-between">
          <div>
            <h2 className="m-0 font-kufi text-xl font-semibold">{h.label}</h2>
            <p className="mt-0.5 mb-0 text-[12px] text-muted">
              {h.qtyLabel} · <bdi dir="ltr">{fmt(h.value)}</bdi> ر.س
            </p>
          </div>
          <button type="button" onClick={onClose} className="h-10 rounded-xl border border-ink/12 bg-transparent px-3.5 text-[13px] font-semibold text-muted">
            إغلاق
          </button>
        </div>
        <div className="mt-3.5 grid grid-cols-2 gap-2.5">
          <Field id="edit-qty" label={`الكمية (${unit})`} value={qty} onChange={setQty} step={h.asset.type === 'stock' ? '1' : '0.01'} />
          {!paper && !isCash ? <Field id="edit-cost" label="التكلفة الإجمالية (ر.س)" value={cost} onChange={setCost} step="0.01" /> : null}
        </div>
        {paper && h.unitPrice !== null ? (
          <p className="mt-2.5 mb-0 text-[12px] text-muted">
            الشراء والبيع بسعر السوق الحالي <bdi dir="ltr">{fmtNum(h.unitPrice, 2)}</bdi> ر.س لكل {unit}
          </p>
        ) : null}
        {error ? (
          <p role="alert" className="mt-2.5 mb-0 rounded-[11px] bg-down/10 px-3 py-2.5 text-[12px] font-semibold text-down">
            <Bidi text={error} />
          </p>
        ) : null}
        <div className="mt-3.5 flex gap-2">
          <button type="submit" disabled={busy} className="h-12 flex-1 rounded-[14px] border-0 bg-gold text-[15px] font-bold text-bg disabled:opacity-60">
            حفظ
          </button>
          <button type="button" disabled={busy} onClick={remove} className="h-12 flex-1 rounded-[14px] border border-down/50 bg-transparent text-[14px] font-bold text-down disabled:opacity-60">
            {paper ? 'بيع الكل تجريبياً' : 'حذف من المحفظة'}
          </button>
        </div>
      </form>
    </Sheet>
  );
}

function Sizing({ data, total }: { data: PortfolioDTO; total: number }) {
  const insts = data.sizing.instruments;
  const [inst, setInst] = useState<'gold' | 'stock'>(insts[0]?.key ?? 'gold');
  const [cap, setCap] = useState<string | undefined>();
  const [risk, setRisk] = useState<string | undefined>();
  const [entry, setEntry] = useState<string | undefined>();
  const [stop, setStop] = useState<string | undefined>();
  useEffect(() => {
    setCap(undefined);
    setEntry(undefined);
    setStop(undefined);
  }, [data.mode]);
  const d = insts.find((i) => i.key === inst) ?? insts[0];
  if (!d) return null;
  const capS = cap ?? String(Math.round(total));
  const riskS = risk ?? String(data.sizing.riskPct);
  const entryS = entry ?? String(d.entry);
  const stopS = stop ?? String(d.stop);
  const r = positionSize({ capital: parse(capS), riskPct: parse(riskS), entry: parse(entryS), stop: parse(stopS), maxRiskWarnPct: data.sizing.maxRiskWarnPct });
  const pick = (k: 'gold' | 'stock') => {
    setInst(k);
    setEntry(undefined);
    setStop(undefined);
  };
  return (
    <section className="mt-2.5 rounded-[18px] border border-gold/16 bg-card p-3.5" data-testid="sizing">
      <Segmented
        label="الأداة"
        value={inst}
        onChange={pick}
        variant="soft"
        groupClassName="gap-1 p-1 rounded-xl bg-bg"
        buttonClassName="h-[38px] rounded-[9px] text-[12.5px] font-bold"
        options={insts.map((i) => ({ key: i.key, label: i.label }))}
      />
      <div className="mt-3 grid grid-cols-2 gap-2.5">
        <Field id="cap" label="رأس المال (ر.س)" value={capS} onChange={setCap} />
        <Field id="risk" label="المخاطرة القصوى (%)" value={riskS} onChange={setRisk} step="0.1" />
        <Field id="entry" label="سعر الدخول (ر.س)" value={entryS} onChange={setEntry} step="0.01" />
        <Field id="stop" label="وقف الخسارة (ر.س)" value={stopS} onChange={setStop} step="0.01" border="rgba(242,146,95,.4)" />
      </div>
      <div className="mt-2 text-[11px] text-faint">
        <Bidi text={d.hint} />
      </div>
      <div className="mt-3.5 grid grid-cols-3 gap-2" aria-live="polite">
        <div className="rounded-xl bg-bg p-2.5 text-center">
          <div className="text-[10.5px] text-muted">الكمية</div>
          <div dir="ltr" className="mt-[3px] text-[17px] font-bold text-gold" data-testid="size-units">
            {r.warn && r.units === 0 ? '—' : fmt(r.units)}
          </div>
          <div className="text-[10.5px] text-faint">{d.unit}</div>
        </div>
        <div className="rounded-xl bg-bg p-2.5 text-center">
          <div className="text-[10.5px] text-muted">قيمة الصفقة</div>
          <div dir="ltr" className="mt-1 text-[15px] font-bold" data-testid="size-value">
            {fmt(r.posVal)}
          </div>
          <div className="text-[10.5px] text-faint">
            <bdi dir="ltr">{r.valid && r.posPct !== null ? `${fmtNum(r.posPct, 0)}%` : '—'}</bdi> من رأس المال
          </div>
        </div>
        <div className="rounded-xl bg-bg p-2.5 text-center">
          <div className="text-[10.5px] text-muted">أقصى خسارة</div>
          <div dir="ltr" className="mt-1 text-[15px] font-bold text-down" data-testid="size-loss">
            {r.maxLoss !== null ? fmt(r.maxLoss) : '—'}
          </div>
          <div className="text-[10.5px] text-faint">عند الوقف</div>
        </div>
      </div>
      {r.warn ? (
        <div role="alert" className="mt-2.5 rounded-[11px] bg-down/10 px-3 py-2.5 text-[12px] font-semibold text-down">
          <Bidi text={r.warn} />
        </div>
      ) : null}
    </section>
  );
}

function WhatIf({ data, hs, total }: { data: PortfolioDTO; hs: HoldingDTO[]; total: number }) {
  const [ev, setEv] = useState(data.scenarios[0]?.key ?? 'cpi');
  const [oi, setOi] = useState(0);
  const sc = data.scenarios.find((s) => s.key === ev) ?? data.scenarios[0];
  if (!sc) return null;
  const sim = scenarioImpacts(hs, sc.sens, oi);
  const simTotal = sim.reduce((a, b) => a + b, 0);
  const maxAbs = Math.max(1, ...sim.map(Math.abs));
  const color = simTotal > 0 ? UP : simTotal < 0 ? DOWN : '#D9D2C3';
  const bg = simTotal > 0 ? 'rgba(116,212,166,.08)' : simTotal < 0 ? 'rgba(242,146,95,.08)' : 'rgba(243,238,227,.05)';
  return (
    <section className="mt-2.5 rounded-[18px] border border-gold/16 bg-card p-3.5" data-testid="whatif">
      <Segmented
        label="الحدث"
        value={ev}
        onChange={(k) => {
          setEv(k);
          setOi(0);
        }}
        groupClassName="gap-1 p-1 rounded-xl bg-bg"
        buttonClassName="h-10 rounded-[9px] text-[12.5px]"
        boldInactive
        options={data.scenarios.map((s) => ({ key: s.key, label: s.label }))}
      />
      <div role="group" aria-label="النتيجة" className="mt-2.5 flex gap-1.5">
        {sc.outcomes.map((o, i) => {
          const on = i === oi;
          return (
            <button
              key={o}
              type="button"
              aria-pressed={on}
              onClick={() => setOi(i)}
              className="min-h-11 flex-1 rounded-[11px] border px-1.5 py-1 text-[12px] leading-[1.35] font-semibold"
              style={{ borderColor: on ? '#E2BE6A' : 'rgba(243,238,227,.1)', background: on ? 'rgba(226,190,106,.14)' : 'transparent', color: on ? '#E2BE6A' : '#D9D2C3' }}
            >
              {o}
            </button>
          );
        })}
      </div>
      <div className="mt-4 flex items-center justify-between rounded-[13px] p-3" style={{ background: bg }}>
        <span className="text-[13px] text-ink-2">الأثر التقديري على المحفظة</span>
        <span className="text-left" data-testid="sim-total">
          <span dir="ltr" className="tnum block text-xl font-bold" style={{ color }}>
            {sgn(simTotal, fmt)} ر.س
          </span>
          <span dir="ltr" className="block text-[11.5px]" style={{ color }}>
            {sgn(total ? (simTotal / total) * 100 : 0, (x) => fmtNum(x, 2) + '%')}
          </span>
        </span>
      </div>
      <ul className="m-0 mt-3 flex list-none flex-col gap-[9px] p-0" aria-label="الأثر على كل مقتنى">
        {hs.map((h, i) => {
          if (h.category === 'cash') return null;
          const v = sim[i]!;
          const txt = Math.round(v) === 0 ? '0' : sgn(v, fmt);
          return (
            <li key={h.id} className="flex items-center gap-2.5" aria-label={`${h.label}: ${txt} ر.س`}>
              <span className="w-24 shrink-0 overflow-hidden text-[12px] text-ink-2 text-ellipsis whitespace-nowrap" aria-hidden="true">
                {h.label}
              </span>
              <span dir="ltr" className="flex h-2 flex-1 overflow-hidden rounded-[5px] bg-ink/5" aria-hidden="true">
                <span className="flex flex-1 justify-end">
                  <span className="h-full transition-[width] duration-350" style={{ width: `${v < 0 ? (Math.abs(v) / maxAbs) * 100 : 0}%`, background: DOWN }} />
                </span>
                <span className="w-0.5 bg-ink/22" />
                <span className="flex flex-1">
                  <span className="h-full transition-[width] duration-350" style={{ width: `${v > 0 ? (v / maxAbs) * 100 : 0}%`, background: UP }} />
                </span>
              </span>
              <span dir="ltr" className="tnum w-[62px] shrink-0 text-left text-[12px] font-bold" style={{ color: v > 0 ? UP : v < 0 ? DOWN : '#A39C8E' }} aria-hidden="true">
                {txt}
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export default function PortfolioScreen() {
  const [params, setParams] = useSearchParams();
  const mode: Mode = params.get('view') === 'paper' ? 'paper' : 'real';
  const addParam = params.get('add');
  const { data: fetched, error, reload, setData } = useApi<PortfolioDTO>(`/api/portfolio?mode=${mode}`, { refreshMs: 60_000 });
  const data = fetched?.mode === mode ? fetched : undefined;
  const hs = useLiveHoldings(data);
  const [sheet, setSheet] = useState<SheetState>(null);
  const close = useCallback(() => setSheet(null), []);

  const setMode = (m: Mode) => {
    setSheet(null);
    setParams(m === 'paper' ? { view: 'paper' } : {}, { replace: true });
  };

  // رابط "جرّبها تجريبياً" من شاشة الأسهم: يفتح الشراء التجريبي للسهم مرة واحدة
  useEffect(() => {
    if (!data || mode !== 'paper' || !addParam) return;
    if (data.assets.stocks.some((s) => s.id === addParam)) setSheet({ type: 'add', kind: 'stock', stockId: addParam });
    setParams({ view: 'paper' }, { replace: true });
  }, [data, mode, addParam, setParams]);

  const [confirmReset, setConfirmReset] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  useEffect(() => setConfirmReset(false), [mode]);
  const resetPaper = async () => {
    if (!confirmReset) {
      setConfirmReset(true);
      return;
    }
    setConfirmReset(false);
    setActionError(null);
    try {
      setData(await api<PortfolioDTO>('/api/portfolio/paper/reset', { method: 'POST' }));
    } catch (e) {
      setActionError((e as Error).message);
    }
  };

  const done = (d: PortfolioDTO) => {
    setData(d);
    setSheet(null);
  };

  const header = (
    <header className="page-x flex flex-wrap items-center justify-between gap-x-2 gap-y-2 pt-[22px] pb-1.5 lg:pt-8 lg:pb-3">
      <div className="flex items-center gap-2">
        <h1 className="m-0 font-kufi text-[26px] leading-[1.2] font-semibold">المحفظة</h1>
        <SampleBadge show={data?.meta.mode === 'fixture'} />
      </div>
      <Segmented
        label="نوع المحفظة"
        value={mode}
        onChange={setMode}
        accent={mode === 'paper' ? '#8FB8DE' : '#E2BE6A'}
        groupClassName="gap-[3px] p-[3px] rounded-[13px] bg-card border border-gold/14"
        buttonClassName="h-[38px] px-3.5 rounded-[10px] text-[13px] font-bold"
        boldInactive
        options={[
          { key: 'real', label: 'حقيقية' },
          { key: 'paper', label: 'تجريبية' },
        ]}
      />
    </header>
  );

  if (!data) {
    return (
      <>
        {header}
        <LoadState error={error} retry={reload} />
      </>
    );
  }

  const t = portfolioTotals(hs);
  const alloc = allocationSegments(hs, data.categories);
  const cpi = data.exposure ? data.scenarios.find((s) => s.key === data.exposure!.scenario) : undefined;
  const range = cpi ? exposureRange(hs, cpi.sens, cpi.outcomes.length) : null;
  const editing = sheet?.type === 'edit' ? hs.find((h) => h.id === sheet.id) : undefined;
  const empty = hs.length === 0;

  return (
    <>
      {header}
      <main className="scroll page-x min-h-0 flex-1 overflow-y-auto pt-2.5 pb-7 lg:pb-12" aria-hidden={sheet ? true : undefined}>
        {/* على الشاشات العريضة: القيمة والتعرض والمقتنيات يميناً، والمحاكي وحاسبة الحجم يساراً */}
        <div className="xl:grid xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] xl:grid-rows-[auto_1fr_auto] xl:gap-x-8">
        <div className="xl:col-start-1 xl:row-start-1">
        {empty ? (
          <section className="rounded-[22px] border border-gold/26 bg-card-2 p-[18px] text-center" data-testid="empty">
            <h2 className="m-0 font-kufi text-lg font-semibold">محفظتك الحقيقية فارغة</h2>
            <p className="mx-auto mt-1.5 mb-0 max-w-[280px] text-[12.5px] leading-[1.75] text-muted">
              أضف ذهبك وفضتك وأسهمك ونقدك لتتابع قيمتها بالأسعار الحية وتعرف أثر الأحداث عليها.
            </p>
            <button
              type="button"
              aria-haspopup="dialog"
              onClick={() => setSheet({ type: 'add' })}
              className="mt-3.5 inline-flex h-11 items-center justify-center gap-1.5 rounded-[14px] border-0 bg-gold px-5 text-[13px] font-bold text-bg"
            >
              <IconPlus size={16} strokeWidth={2} />
              إضافة أول مقتنى
            </button>
          </section>
        ) : (
        <section className="rounded-[22px] border border-gold/26 bg-card-2 p-4" data-testid="total">
          <div className="text-xs text-muted">{mode === 'real' ? 'القيمة الإجمالية' : 'قيمة المحفظة التجريبية'}</div>
          <div className="mt-1 flex items-baseline gap-1.5">
            <span dir="ltr" className="tnum text-4xl font-light tracking-[-1px]">
              {fmt(t.total)}
            </span>
            <span className="text-[13px] text-muted">ر.س</span>
          </div>
          <div className="mt-2 flex flex-wrap gap-2">
            <span className="rounded-full px-2.5 py-1 text-xs font-semibold" style={{ background: toneBg(t.dayAbs), color: toneFg(t.dayAbs) }}>
              اليوم <bdi dir="ltr">{sgn(t.dayAbs, fmt)}</bdi>
            </span>
            <span className="rounded-full px-2.5 py-1 text-xs font-semibold" style={{ background: toneBg(t.plAbs), color: toneFg(t.plAbs) }}>
              منذ الشراء <bdi dir="ltr">{`${sgn(t.plAbs, fmt)} (${sgn(t.plPct, (x) => fmtNum(x, 1) + '%')})`}</bdi>
            </span>
          </div>
          <div className="mt-4 flex items-center gap-[18px]">
            <svg width="112" height="112" viewBox="0 0 112 112" className="shrink-0" role="img" aria-label={`توزيع المحفظة: ${alloc.map((a) => `${a.name} ${a.pct}`).join('، ')}`}>
              <circle cx="56" cy="56" r="44" fill="none" stroke="rgba(243,238,227,.06)" strokeWidth="14" />
              {alloc.map((a) => (
                <circle key={a.key} cx="56" cy="56" r="44" fill="none" stroke={a.color} strokeWidth="14" strokeDasharray={a.dash} strokeDashoffset={a.off} transform="rotate(-90 56 56)" />
              ))}
            </svg>
            <div className="grid flex-1 grid-cols-2 gap-x-2 gap-y-2.5" aria-hidden="true">
              {alloc.map((a) => (
                <div key={a.key}>
                  <div className="flex items-center gap-1.5 text-xs text-muted">
                    <span className="h-2 w-2 rounded-[2px]" style={{ background: a.color }} />
                    {a.name}
                  </div>
                  <div className="mt-0.5 text-[15px] font-bold">
                    <bdi dir="ltr">{a.pct}</bdi>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>
        )}

        {data.paper ? (
          <div className="mt-3 flex items-center gap-3 rounded-2xl border border-blue/30 bg-blue/8 px-3.5 py-3" data-testid="paper-banner">
            <span className="flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-xl bg-blue/14">
              <IconTrophy size={20} stroke="#8FB8DE" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[13px] font-bold">
                {data.paper.rank ? (
                  <>
                    ترتيبك <bdi dir="ltr">{fmtNum(data.paper.rank)}</bdi> من <bdi dir="ltr">{fmtNum(data.paper.of)}</bdi> في المحافظ التجريبية
                  </>
                ) : (
                  'المحفظة التجريبية'
                )}
              </span>
              <span className="mt-0.5 block text-[11.5px] text-muted">
                رأس مال افتراضي <bdi dir="ltr">{fmtNum(data.paper.capital)}</bdi> ريال · جرّب الإشارات بلا مخاطرة
              </span>
            </span>
          </div>
        ) : null}

        {!empty && data.exposure && range ? (
          <section className="mt-3.5 rounded-[18px] border border-ink/7 bg-card p-3.5" data-testid="exposure">
            <div className="flex items-center justify-between">
              <span className="text-[13px] font-bold">{data.exposure.title}</span>
              <span dir="ltr" className="text-[11px] text-muted">
                {data.exposure.time}
              </span>
            </div>
            <div className="mt-2.5 flex flex-wrap items-baseline gap-2">
              <span dir="ltr" className="tnum text-xl font-bold text-down">
                {sgn(range.lo, fmt)}
              </span>
              <span className="text-[13px] text-muted">إلى</span>
              <span dir="ltr" className="tnum text-xl font-bold text-up">
                {sgn(range.hi, fmt)}
              </span>
              <span className="text-[13px] text-muted">ر.س</span>
            </div>
            <div className="mt-1.5 text-xs leading-[1.7] text-ink-2">
              <Bidi text={data.exposure.note} />
            </div>
          </section>
        ) : null}

        </div>

        <div className="xl:col-start-2 xl:row-span-2 xl:row-start-1 xl:[&>:first-child]:mt-0">
        {!empty ? (
          <>
            <SectionTitle>محاكي «ماذا لو»</SectionTitle>
            <SectionNote>اختر الحدث والنتيجة، وشاهد أثرها التقديري على محفظتك</SectionNote>
            <WhatIf key={mode} data={data} hs={hs} total={t.total} />
          </>
        ) : null}

        <SectionTitle>حاسبة حجم الصفقة</SectionTitle>
        <SectionNote>كم تشتري بحيث لا تخسر أكثر من النسبة التي تحددها</SectionNote>
        <Sizing data={data} total={t.total} />
        </div>

        <div className="xl:col-start-1 xl:row-start-2 xl:self-start">
        {!empty ? <SectionTitle>المقتنيات</SectionTitle> : null}
        {!empty ? (
        <ul className="m-0 mt-2.5 list-none overflow-hidden rounded-[18px] border border-ink/7 bg-card p-0" aria-label="المقتنيات">
          {hs.map((h, i) => {
            const pl = h.cost ? ((h.value - h.cost) / h.cost) * 100 : 0;
            const color = data.categories.find((c) => c.key === h.category)?.color ?? '#6B6457';
            const locked = mode === 'paper' && h.asset.type === 'cash';
            const body = (
              <>
                <span className="h-9 w-2.5 shrink-0 rounded" style={{ background: color }} />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold">{h.label}</span>
                  <span className="mt-px block text-[11.5px] text-muted">{h.qtyLabel}</span>
                </span>
                <span className="text-left">
                  <span dir="ltr" className="tnum block text-[14.5px] font-semibold">
                    {fmt(h.value)} ر.س
                  </span>
                  <span dir="ltr" className="block text-[11.5px] font-semibold" style={{ color: h.asset.type === 'cash' ? '#A39C8E' : pl > 0 ? UP : pl < 0 ? DOWN : '#A39C8E' }}>
                    {h.asset.type === 'cash' ? '—' : sgn(pl, (x) => fmtNum(x, 1) + '%')}
                  </span>
                </span>
              </>
            );
            const cls = `flex w-full items-center gap-3 px-3.5 py-3 text-right text-inherit ${i ? 'border-t border-ink/6' : ''}`;
            return (
              <li key={h.id}>
                {locked ? (
                  <div className={cls}>{body}</div>
                ) : (
                  <button type="button" aria-haspopup="dialog" aria-label={`تعديل ${h.label} · ${h.qtyLabel}`} onClick={() => setSheet({ type: 'edit', id: h.id })} className={`${cls} bg-transparent`}>
                    {body}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
        ) : null}
        {!empty ? (
        <div className="mt-2.5 flex gap-2">
          <button
            type="button"
            aria-haspopup="dialog"
            onClick={() => setSheet({ type: 'add' })}
            className="flex h-11 flex-1 items-center justify-center gap-1.5 rounded-[14px] border border-gold/40 bg-transparent text-[13px] font-bold text-gold"
          >
            <IconPlus size={16} strokeWidth={2} />
            {mode === 'paper' ? 'شراء تجريبي' : 'إضافة مقتنى'}
          </button>
          {mode === 'paper' ? (
            <button
              type="button"
              onClick={() => void resetPaper()}
              className={`h-11 flex-1 rounded-[14px] border bg-transparent text-[13px] font-semibold ${confirmReset ? 'border-down/50 text-down' : 'border-ink/12 text-muted'}`}
            >
              {confirmReset ? 'تأكيد: إعادة الضبط' : 'إعادة ضبط المحفظة التجريبية'}
            </button>
          ) : null}
        </div>
        ) : null}
        {actionError ? (
          <p role="alert" className="mx-1 mt-2 mb-0 text-[12px] text-down">
            {actionError}
          </p>
        ) : null}
        </div>

        <div className="xl:col-span-2 xl:row-start-3">
        <Disclaimer className="mx-1 mt-3.5">
          <Bidi text={data.pricesNote} />
        </Disclaimer>
        </div>
        </div>
      </main>
      {sheet?.type === 'add' ? <AddSheet data={data} preset={sheet} onDone={done} onClose={close} /> : null}
      {editing ? <EditSheet key={editing.id} data={data} h={editing} onDone={done} onClose={close} /> : null}
    </>
  );
}
