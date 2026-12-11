/** التنبيهات: آخر الإشعارات، تنبيه سعري جديد (معدن/اتجاه/هدف وأزرار ±%)، قائمة التنبيهات، وتنبيهات الأحداث. */
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import {
  distancePct, fmtDayMonth, fmtNum, fmtTime, pct, quickTarget,
  type AlertDTO, type AlertPrefDTO, type AlertsDTO, type HomeDTO, type Metal, type NotificationDTO, type NotificationsDTO,
} from '@meyar/core';
import { Link } from 'react-router';
import { Bidi } from '../components/Bidi';
import { IconNext, IconTrash } from '../components/icons';
import { Disclaimer, LoadState, SubHeader, Switch } from '../components/ui';
import { api, ApiError } from '../lib/api';
import { askNotifyPermission, enablePush, notifyPermission, type NotifyPermission } from '../lib/notify';
import { patchCached, useApi } from '../lib/useApi';
import { useLive } from '../state/live';

type Dir = 'up' | 'down';
const NAME: Record<Metal, string> = { gold: 'الذهب', silver: 'الفضة' };
const TONE: Record<Metal, string> = { gold: '#E2BE6A', silver: '#C8CDD4' };
const RING: Record<Metal, string> = { gold: 'rgba(226,190,106,.4)', silver: 'rgba(200,205,212,.4)' };
const digits = (m: Metal) => (m === 'gold' ? 0 : 2);
const money = (m: Metal, v: number) => '$' + fmtNum(v, digits(m));

/** أيقونات تنبيهات الأحداث كما في التصميم، بحسب المفتاح. */
const PREF_ICONS: Record<string, string> = {
  before: 'M12 8v4l2.5 2.5M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z',
  release: 'M13 3L5 13.5h6L10 21l8-10.5h-6z',
  spike: 'M3 17l5-5 4 3 8-8M15 7h5v5',
  surprise: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 12l6-4',
  zone: 'M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17zM12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z',
  picks: 'M7 3.5v17M17 3.5v17M4.5 8h5v7.5h-5zM14.5 6h5v9h-5z',
  divs: 'M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17zM12 7v10M9.5 9.5c0-1 1-1.5 2.5-1.5s2.5.7 2.5 1.8c0 2.7-5 1.5-5 4.2 0 1 1 1.8 2.5 1.8s2.5-.6 2.5-1.6',
  morning: 'M12 3v2M5.6 5.6l1.4 1.4M3 12h2M19 12h2M17 7l1.4-1.4M7 16a5 5 0 0 1 10 0M3 20h18',
};

const INBOX_SHOWN = 3;
/** أيقونات إشعارات لا تقابل تفضيلاً بعينه. */
const KIND_ICONS: Record<string, string> = {
  price: 'M18 8a6 6 0 1 0-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 0 1-3.4 0',
};
let pushTried = false;

function InboxItem({ n, fresh, first }: { n: NotificationDTO; fresh: boolean; first: boolean }) {
  const body = (
    <>
      <span className="relative flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-[10px] bg-gold/10">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#E2BE6A" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d={KIND_ICONS[n.kind] ?? PREF_ICONS[n.kind] ?? PREF_ICONS.before} />
        </svg>
        {fresh ? <span className="absolute -top-0.5 -left-0.5 h-2 w-2 rounded-full border-2 border-card bg-down" aria-hidden="true" /> : null}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[13px] font-semibold text-ink">
          {fresh ? <span className="sr-only">جديد: </span> : null}
          <Bidi text={n.title} />
        </span>
        <span className="mt-0.5 block text-[11.5px] leading-snug text-muted">
          <Bidi text={n.body} />
        </span>
        <span className="mt-1 block text-[10.5px] text-faint">
          {fmtDayMonth(n.createdAt)} · <bdi dir="ltr">{fmtTime(n.createdAt)}</bdi>
        </span>
      </span>
    </>
  );
  const cls = 'flex items-start gap-3 px-3.5 py-3';
  return (
    <li style={{ borderTop: first ? '0' : '1px solid rgba(243,238,227,.06)' }} data-testid="inbox-item" data-fresh={fresh || undefined}>
      {n.url ? (
        <Link to={n.url} className={`${cls} text-inherit hover:text-inherit`}>
          {body}
        </Link>
      ) : (
        <div className={cls}>{body}</div>
      )}
    </li>
  );
}

/** آخر الإشعارات: تظهر فقط إن وُجدت، وتُعلَّم كمقروءة عند عرضها. */
function Inbox() {
  const { data, reload } = useApi<NotificationsDTO>('/api/notifications');
  const lastNote = useLive((s) => s.lastNotification);
  const [open, setOpen] = useState(false);
  const [fresh, setFresh] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    if (lastNote) void reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lastNote?.id]);

  useEffect(() => {
    if (!data?.unread) return;
    // نحتفظ بتمييز الجديد في هذه الزيارة ثم نصفّر العداد في الخادم والرئيسية
    setFresh((f) => new Set([...f, ...data.items.filter((i) => !i.read).map((i) => i.id)]));
    void api<{ unread: number }>('/api/notifications/read', { method: 'POST', json: {} })
      .then(() => {
        useLive.getState().setUnread(0);
        patchCached<HomeDTO>('/api/home', (h) => ({ ...h, unread: 0 }));
        patchCached<NotificationsDTO>('/api/notifications', (d) => ({ unread: 0, items: d.items.map((i) => ({ ...i, read: true })) }));
      })
      .catch(() => {});
  }, [data]);

  if (!data?.items.length) return null;
  const items = open ? data.items : data.items.slice(0, INBOX_SHOWN);
  const more = data.items.length - INBOX_SHOWN;
  return (
    <section className="mb-6" aria-labelledby="inbox-title">
      <div className="mx-0.5 flex items-baseline justify-between">
        <h3 id="inbox-title" className="m-0 text-[13px] font-semibold text-muted">
          آخر الإشعارات
        </h3>
        {more > 0 ? (
          <button
            type="button"
            aria-expanded={open}
            aria-controls="inbox-list"
            onClick={() => setOpen((v) => !v)}
            className="border-0 bg-transparent p-0 text-xs font-semibold text-gold"
          >
            {open ? 'عرض أقل' : <>عرض الكل (<bdi dir="ltr">{data.items.length}</bdi>)</>}
          </button>
        ) : null}
      </div>
      <ul id="inbox-list" className="m-0 mt-2.5 list-none overflow-hidden rounded-[18px] border border-ink/6 bg-card p-0" aria-label="آخر الإشعارات">
        {items.map((n, i) => (
          <InboxItem key={n.id} n={n} fresh={fresh.has(n.id)} first={i === 0} />
        ))}
      </ul>
    </section>
  );
}

function Toggle2({ label, children, className = 'flex-1' }: { label: string; children: ReactNode; className?: string }) {
  return (
    <div role="group" aria-label={label} className={`flex gap-[3px] rounded-xl border border-ink/8 bg-bg p-[3px] ${className}`}>
      {children}
    </div>
  );
}

function Opt({ on, onClick, bg, fg, children }: { on: boolean; onClick: () => void; bg: string; fg: string; children: ReactNode }) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick} className="h-[38px] flex-1 rounded-[9px] border-0 text-[13px] font-bold" style={{ background: bg, color: fg }}>
      {children}
    </button>
  );
}

function AlertRow({ a, live, first, onFlip, onRemove }: { a: AlertDTO; live: number | undefined; first: boolean; onFlip: () => void; onRemove: () => void }) {
  const title = `${NAME[a.metal]} ${a.dir === 'up' ? 'فوق' : 'تحت'} ${money(a.metal, a.target)}`;
  const dist = live ? distancePct(a.target, live) : a.distancePct;
  const sub = a.triggeredAt
    ? `تحقق ${fmtDayMonth(a.triggeredAt)} ${fmtTime(a.triggeredAt)} عند ${money(a.metal, a.triggeredPrice ?? a.target)}`
    : dist === null
      ? 'بانتظار السعر الحالي'
      : `يبعد ${pct(dist, 1, '+')} عن السعر الحالي`;
  return (
    <li className="flex items-center gap-3 px-3.5 py-3" style={{ borderTop: first ? '0' : '1px solid rgba(243,238,227,.06)', opacity: a.on ? 1 : 0.6 }}>
      <span className="flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-full border" style={{ borderColor: RING[a.metal], color: TONE[a.metal] }}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" style={{ transform: `rotate(${a.dir === 'up' ? 0 : 180}deg)` }} aria-hidden="true">
          <path d="M12 19V5M6 11l6-6 6 6" />
        </svg>
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold">
          {NAME[a.metal]} {a.dir === 'up' ? 'فوق' : 'تحت'} <bdi dir="ltr">{money(a.metal, a.target)}</bdi>
        </span>
        <span className="mt-0.5 block text-[11.5px] text-muted" data-testid="alert-sub">
          <Bidi text={sub} />
        </span>
      </span>
      <Switch on={a.on} onToggle={onFlip} label={`تفعيل تنبيه ${title}`} />
      <button
        type="button"
        onClick={onRemove}
        aria-label={`حذف تنبيه ${title}`}
        className="flex h-11 w-9 shrink-0 items-center justify-center border-0 bg-transparent text-faint hover:text-ink-2"
      >
        <IconTrash size={17} strokeWidth={1.8} />
      </button>
    </li>
  );
}

function PrefRow({ p, first, onFlip }: { p: AlertPrefDTO; first: boolean; onFlip: () => void }) {
  return (
    <li className="flex items-center gap-3 px-3.5 py-3" style={{ borderTop: first ? '0' : '1px solid rgba(243,238,227,.06)' }}>
      <span className="flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-[11px] bg-gold/10">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#E2BE6A" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d={PREF_ICONS[p.key] ?? PREF_ICONS.before} />
        </svg>
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold">{p.title}</span>
        <span className="mt-0.5 block text-[11.5px] text-muted">
          <Bidi text={p.sub} />
        </span>
      </span>
      <Switch on={p.on} onToggle={onFlip} label={p.title} />
    </li>
  );
}

export default function AlertsScreen() {
  const { data, error, reload, setData } = useApi<AlertsDTO>('/api/alerts');
  const quotes = useLive((s) => s.quotes);
  const lastNote = useLive((s) => s.lastNotification);
  const [metal, setMetal] = useState<Metal>('gold');
  const [dir, setDir] = useState<Dir>('up');
  const [draft, setDraft] = useState('');
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);
  const [perm, setPerm] = useState<NotifyPermission>(() => notifyPermission());
  const [busy, setBusy] = useState(false);

  // عند تحقق تنبيه أثناء فتح الشاشة نحدّث القائمة
  useEffect(() => {
    if (lastNote?.kind === 'price') void reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lastNote?.id]);

  // إذن ممنوح سابقاً: نجدد اشتراك Push مرة في الجلسة (إن كان الخادم يدعمه)
  useEffect(() => {
    if (pushTried || !data?.pushKey || notifyPermission() !== 'granted') return;
    pushTried = true;
    void enablePush(data.pushKey);
  }, [data?.pushKey]);

  if (!data) {
    return (
      <>
        <SubHeader title="التنبيهات" back="/" />
        <LoadState error={error} retry={reload} />
      </>
    );
  }

  const price = (m: Metal) => quotes[m]?.price ?? data.prices[m];
  const base = price(metal);
  const activeCount = data.alerts.filter((a) => a.on).length + data.prefs.filter((p) => p.on).length;
  const patch = (fn: (d: AlertsDTO) => AlertsDTO) => setData((d) => (d ? fn(d) : d));
  const fail = (e: unknown) => setMsg({ text: e instanceof ApiError ? e.message : 'تعذّر الحفظ، حاول مجدداً', ok: false });
  const ensurePermission = async () => {
    const p = await askNotifyPermission();
    setPerm(p);
    if (p === 'granted') void enablePush(data.pushKey);
  };

  const add = async (e?: FormEvent) => {
    e?.preventDefault();
    const v = parseFloat(draft);
    if (!Number.isFinite(v) || v <= 0) {
      setMsg({ text: 'أدخل سعراً صحيحاً بالدولار', ok: false });
      return;
    }
    setBusy(true);
    try {
      const a = await api<AlertDTO>('/api/alerts', { method: 'POST', json: { metal, dir, target: v } });
      patch((d) => ({ ...d, alerts: [a, ...d.alerts] }));
      setDraft('');
      setMsg({ text: 'تمت إضافة التنبيه وسيصلك إشعار فور تحققه', ok: true });
      void ensurePermission();
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  const flip = async (a: AlertDTO) => {
    const on = !a.on;
    patch((d) => ({ ...d, alerts: d.alerts.map((x) => (x.id === a.id ? { ...x, on } : x)) }));
    try {
      const upd = await api<AlertDTO>(`/api/alerts/${a.id}`, { method: 'PATCH', json: { on } });
      patch((d) => ({ ...d, alerts: d.alerts.map((x) => (x.id === a.id ? upd : x)) }));
      if (on) void ensurePermission();
    } catch (err) {
      patch((d) => ({ ...d, alerts: d.alerts.map((x) => (x.id === a.id ? a : x)) }));
      fail(err);
    }
  };

  const remove = async (a: AlertDTO) => {
    patch((d) => ({ ...d, alerts: d.alerts.filter((x) => x.id !== a.id) }));
    try {
      await api(`/api/alerts/${a.id}`, { method: 'DELETE' });
    } catch (err) {
      void reload();
      fail(err);
    }
  };

  const flipPref = async (p: AlertPrefDTO) => {
    const on = !p.on;
    patch((d) => ({ ...d, prefs: d.prefs.map((x) => (x.key === p.key ? { ...x, on } : x)) }));
    try {
      const r = await api<{ prefs: AlertPrefDTO[] }>(`/api/alert-prefs/${p.key}`, { method: 'PUT', json: { on } });
      patch((d) => ({ ...d, prefs: r.prefs }));
      if (on) void ensurePermission();
    } catch (err) {
      patch((d) => ({ ...d, prefs: d.prefs.map((x) => (x.key === p.key ? p : x)) }));
      fail(err);
    }
  };

  const pickMetal = (m: Metal) => {
    setMetal(m);
    setDraft('');
    setMsg(null);
  };

  const subtitle = (
    <>
      <bdi dir="ltr">{activeCount}</bdi> تنبيهات نشطة
      {price('gold') ? (
        <>
          {' '}
          · الذهب الآن <bdi dir="ltr">{money('gold', price('gold')!)}</bdi>
        </>
      ) : null}
      {price('silver') ? (
        <>
          {' '}
          · الفضة <bdi dir="ltr">{money('silver', price('silver')!)}</bdi>
        </>
      ) : null}
    </>
  );

  return (
    <>
      <SubHeader title="التنبيهات" subtitle={subtitle} back="/" />
      <main className="scroll page-x min-h-0 flex-1 overflow-y-auto pt-2.5 pb-7 lg:pb-12">
        {/* على الشاشات العريضة: إنشاء التنبيه وتنبيهات الأسعار يميناً، وآخر الإشعارات وتنبيهات الأحداث يساراً */}
        <div className="xl:grid xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] xl:grid-rows-[auto_1fr] xl:gap-x-8">
        <div className="peer/inbox xl:col-start-2 xl:row-start-1 xl:[&>:first-child]:mb-0">
        <Inbox />
        </div>
        <div className="xl:col-start-1 xl:row-span-2 xl:row-start-1">
        <section className="rounded-[22px] border border-gold/26 bg-card-2 p-4" aria-labelledby="new-alert">
          <h2 id="new-alert" className="m-0 text-[15px] font-bold">
            تنبيه سعري جديد
          </h2>
          <form onSubmit={add} noValidate>
            <div className="mt-3 flex gap-2">
              <Toggle2 label="المعدن">
                {(['gold', 'silver'] as const).map((m) => (
                  <Opt key={m} on={metal === m} onClick={() => pickMetal(m)} bg={metal === m ? TONE[m] : 'transparent'} fg={metal === m ? '#0A0907' : '#A39C8E'}>
                    {m === 'gold' ? 'ذهب' : 'فضة'}
                  </Opt>
                ))}
              </Toggle2>
              <Toggle2 label="الاتجاه" className="flex-[1.25]">
                <Opt on={dir === 'up'} onClick={() => setDir('up')} bg={dir === 'up' ? '#2A241A' : 'transparent'} fg={dir === 'up' ? '#74D4A6' : '#A39C8E'}>
                  فوق
                </Opt>
                <Opt on={dir === 'down'} onClick={() => setDir('down')} bg={dir === 'down' ? '#2A241A' : 'transparent'} fg={dir === 'down' ? '#F2925F' : '#A39C8E'}>
                  تحت
                </Opt>
              </Toggle2>
            </div>
            <label htmlFor="target" className="mt-3.5 block text-xs text-muted">
              السعر المستهدف · دولار للأونصة
            </label>
            <div className="mt-1.5 flex gap-2">
              <input
                id="target"
                type="number"
                inputMode="decimal"
                step="0.01"
                min="0"
                value={draft}
                onChange={(e) => {
                  setDraft(e.target.value);
                  setMsg(null);
                }}
                placeholder={base ? fmtNum(base, digits(metal)) : ''}
                dir="ltr"
                className="tnum box-border h-12 min-w-0 flex-1 rounded-[13px] border border-gold/28 bg-bg px-3.5 text-left text-lg font-semibold text-ink placeholder:text-faint focus:outline-2 focus:outline-offset-1 focus:outline-gold"
              />
              <button type="submit" disabled={busy} className="h-12 rounded-[13px] border-0 bg-gold px-[18px] text-sm font-bold whitespace-nowrap text-bg disabled:opacity-60">
                إضافة
              </button>
            </div>
          </form>
          <div className="mt-2.5 flex gap-1.5" role="group" aria-label="أهداف سريعة">
            {data.quickPcts.map((q) => (
              <button
                key={q}
                type="button"
                dir="ltr"
                disabled={!base}
                aria-label={`هدف ${q > 0 ? 'أعلى' : 'أقل'} بـ ${Math.abs(q)}% من السعر الحالي`}
                onClick={() => {
                  if (!base) return;
                  setDraft(String(quickTarget(base, q, metal).toFixed(digits(metal))));
                  setDir(q > 0 ? 'up' : 'down');
                  setMsg(null);
                }}
                className="h-9 flex-1 rounded-[10px] border border-ink/10 bg-transparent text-[12.5px] font-semibold"
                style={{ color: q > 0 ? '#74D4A6' : '#F2925F' }}
              >
                {pct(q, 0)}
              </button>
            ))}
          </div>
          <div aria-live="polite" className="text-xs">
            {msg ? (
              <div className="mt-2.5" style={{ color: msg.ok ? '#74D4A6' : '#F2925F' }} role={msg.ok ? 'status' : 'alert'}>
                {msg.text}
              </div>
            ) : null}
          </div>
        </section>

        <h3 className="mx-0.5 mt-6 mb-0 text-[13px] font-semibold text-muted">تنبيهات الأسعار</h3>
        <div className="mt-2.5 overflow-hidden rounded-[18px] border border-ink/6 bg-card">
          {data.alerts.length ? (
            <ul className="m-0 list-none p-0" aria-label="تنبيهات الأسعار">
              {data.alerts.map((a, i) => (
                <AlertRow key={a.id} a={a} live={quotes[a.metal]?.price} first={i === 0} onFlip={() => void flip(a)} onRemove={() => void remove(a)} />
              ))}
            </ul>
          ) : (
            <div className="px-4 py-[22px] text-center text-[13px] text-muted">لا توجد تنبيهات سعرية · أضف أول تنبيه من الأعلى</div>
          )}
        </div>

        </div>

        <div className="xl:col-start-2 xl:row-start-2 xl:self-start xl:peer-empty/inbox:[&>:first-child]:mt-0">
        <h3 className="mx-0.5 mt-6 mb-0 text-[13px] font-semibold text-muted">تنبيهات الأحداث</h3>
        <ul className="m-0 mt-2.5 list-none overflow-hidden rounded-[18px] border border-ink/6 bg-card p-0" aria-label="تنبيهات الأحداث">
          {data.prefs.map((p, i) => (
            <PrefRow key={p.key} p={p} first={i === 0} onFlip={() => void flipPref(p)} />
          ))}
        </ul>
        <Disclaimer>
          تصلك التنبيهات كإشعار فوري على الجوال، ويمكن إيقافها مؤقتاً في أي وقت.
          {perm === 'denied' ? ' إشعارات المتصفح محظورة حالياً؛ فعّلها من إعدادات المتصفح، وستجد التنبيهات داخل التطبيق.' : null}
          {perm === 'unsupported' ? ' هذا المتصفح لا يدعم الإشعارات، وستجد التنبيهات داخل التطبيق.' : null}
          {perm === 'granted' && !data.pushKey ? ' الإشعارات الفورية تصل أثناء فتح التطبيق، وتُحفظ كلها في «آخر الإشعارات».' : null}
        </Disclaimer>
        <Link to="/widgets" className="mt-4 flex items-center gap-3 rounded-[18px] border border-gold/22 bg-card p-3.5 text-ink hover:text-ink">
          <span className="flex-1">
            <span className="block text-sm font-bold">الودجت وشاشة القفل والساعة</span>
            <span className="mt-0.5 block text-xs text-muted">السعر والحدث القادم بنظرة واحدة</span>
          </span>
          <IconNext size={18} stroke="#E2BE6A" strokeWidth={1.8} />
        </Link>
        </div>
        </div>
      </main>
    </>
  );
}
