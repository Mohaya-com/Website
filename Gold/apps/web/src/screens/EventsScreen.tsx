/** تقويم الأحداث: عدّ تنازلي للحدث القادم، تصفية، بطاقات قابلة للتوسيع بالسيناريوهات، وتذكير لكل حدث. */
import { useState } from 'react';
import { Link } from 'react-router';
import { countdown, fmtNum, matchesFilter, pad2, type EventDTO, type EventFilter, type EventsDTO } from '@meyar/core';
import { Bidi } from '../components/Bidi';
import { IconCheck, IconChevronDown, IconClock, IconNext } from '../components/icons';
import { ScenarioRow } from '../components/Scenario';
import { LoadState, SampleBadge, SubHeader } from '../components/ui';
import { api } from '../lib/api';
import { askNotifyPermission } from '../lib/notify';
import { useApi } from '../lib/useApi';
import { useNow } from '../lib/useNow';

const CHIPS: { key: EventFilter; label: string }[] = [
  { key: 'all', label: 'الكل' },
  { key: 'high', label: 'عالي التأثير' },
  { key: 'fed', label: 'الفيدرالي' },
  { key: 'cpi', label: 'التضخم' },
];

function impactTag(e: EventDTO): [string, string, string] {
  if (e.status === 'released') return ['صدر', 'rgba(116,212,166,.14)', '#74D4A6'];
  return e.impact === 3 ? ['تأثير عالٍ', 'rgba(242,146,95,.14)', '#F2925F'] : ['تأثير متوسط', 'rgba(226,190,106,.12)', '#E2BE6A'];
}

function EventCard({ e, open, onToggle }: { e: EventDTO; open: boolean; onToggle: () => void }) {
  const [tag, tagBg, tagFg] = impactTag(e);
  const panel = `ev-${e.id}`;
  return (
    <article className="mt-2.5 overflow-hidden rounded-[18px] border bg-card" style={{ borderColor: open ? 'rgba(226,190,106,.34)' : 'rgba(243,238,227,.06)' }}>
      <button type="button" onClick={onToggle} aria-expanded={open} aria-controls={panel} className="flex w-full items-center gap-3 border-0 bg-transparent p-3.5 text-right text-inherit">
        <span className="box-border flex h-[54px] w-[50px] shrink-0 flex-col items-center justify-center rounded-[14px] border border-gold/20 bg-bg">
          <span className="text-xl leading-none font-semibold" style={{ color: e.status === 'released' ? '#A39C8E' : '#E2BE6A' }}>
            {e.day}
          </span>
          <span className="mt-1 text-[10px] text-muted">{e.month}</span>
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm leading-[1.45] font-semibold">{e.title}</span>
          <span className="mt-[3px] flex flex-wrap items-center gap-2 text-xs text-muted">
            <span>{e.when}</span>
            <span dir="ltr" className="text-[10.5px] text-faint">
              {e.whenUtc}
            </span>
            <span className="rounded-full px-2 py-px text-[10.5px] font-bold" style={{ background: tagBg, color: tagFg }}>
              {tag}
            </span>
          </span>
        </span>
        <IconChevronDown size={18} stroke="#A39C8E" strokeWidth={1.8} style={{ transform: `rotate(${open ? 180 : 0}deg)`, transition: 'transform .2s' }} />
      </button>
      {open ? (
        <div id={panel} className="px-3.5 pb-4">
          <div className="grid grid-cols-2 gap-2">
            {e.rows.map((r) => (
              <div key={r.k} className="rounded-xl border border-ink/6 bg-bg px-[11px] py-[9px]">
                <div className="text-[10.5px] text-muted">{r.k}</div>
                <div className="tnum mt-0.5 text-[13.5px] font-semibold">
                  <Bidi text={r.v} />
                </div>
              </div>
            ))}
          </div>
          {e.scenarios.length ? (
            <>
              <div className="mt-3.5 text-xs text-muted">السيناريوهات وأثرها المتوقع على الذهب</div>
              {e.scenarios.map((s) => (
                <ScenarioRow key={s.name} {...s} />
              ))}
            </>
          ) : null}
          <p className="mx-0.5 mt-3 mb-0 text-xs leading-[1.75] text-ink-2">
            <Bidi text={e.note} />
          </p>
        </div>
      ) : null}
    </article>
  );
}

export default function EventsScreen() {
  const { data, error, reload, setData } = useApi<EventsDTO>('/api/events', { refreshMs: 5 * 60_000 });
  const [filter, setFilter] = useState<EventFilter>('all');
  const [open, setOpen] = useState<string | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const now = useNow(1000);

  if (!data) return (
    <>
      <SubHeader title="تقويم الأحداث" subtitle="ما قد يحرّك الذهب والفضة · بتوقيت الرياض" back="/opportunities" />
      <LoadState error={error} retry={reload} />
    </>
  );

  const upcoming = data.upcoming.filter((e) => Date.parse(e.startsAt) > now);
  const hero = upcoming[0] ?? data.upcoming[data.upcoming.length - 1] ?? data.past[0] ?? null;
  const openId = open === undefined ? (hero?.id ?? null) : open;
  const cd = countdown(hero ? Date.parse(hero.startsAt) - now : 0);
  const reminded = hero ? data.reminders.includes(hero.id) : false;
  const canRemind = !!hero && Date.parse(hero.startsAt) > now;

  const toggleRemind = async () => {
    if (!hero || busy) return;
    setBusy(true);
    setMsg(null);
    try {
      const on = !reminded;
      if (on) {
        const p = await askNotifyPermission();
        if (p === 'denied') setMsg('الإشعارات معطلة في المتصفح؛ سيظهر التذكير داخل التطبيق فقط');
      }
      const r = await api<{ reminders: string[] }>(`/api/reminders/${encodeURIComponent(hero.id)}`, { method: 'PUT', json: { on } });
      setData({ ...data, reminders: r.reminders });
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const groups: { title: string; items: EventDTO[] }[] = [];
  const up = data.upcoming.filter((e) => matchesFilter(e, filter));
  const past = data.past.filter((e) => matchesFilter(e, filter));
  if (up.length) groups.push({ title: 'القادمة', items: up });
  if (past.length) groups.push({ title: 'صدرت مؤخراً', items: past });
  const isFixture = data.meta.mode === 'fixture';

  return (
    <>
      <SubHeader title="تقويم الأحداث" subtitle="ما قد يحرّك الذهب والفضة · بتوقيت الرياض" back="/opportunities" aside={<SampleBadge show={isFixture} />} />
      <main className="scroll page-x min-h-0 flex-1 overflow-y-auto pt-2.5 pb-7 lg:pb-12">
        {/* على الشاشات العريضة: الحدث القادم ثابت يميناً أثناء التمرير، والتقويم بجانبه */}
        <div className="xl:grid xl:grid-cols-[minmax(340px,420px)_minmax(0,1fr)] xl:items-start xl:gap-x-8">
        <div className="xl:sticky xl:top-0">
        {hero ? (
          <section className="relative overflow-hidden rounded-3xl border border-gold/28 bg-card-2 p-[18px]" aria-label="الحدث القادم">
            <svg width="180" height="180" viewBox="0 0 180 180" className="absolute -top-[70px] -left-[60px]" aria-hidden="true">
              <circle cx="90" cy="90" r="88" fill="none" stroke="rgba(226,190,106,.10)" />
              <circle cx="90" cy="90" r="64" fill="none" stroke="rgba(226,190,106,.08)" />
              <circle cx="90" cy="90" r="40" fill="none" stroke="rgba(226,190,106,.06)" />
            </svg>
            <div className="relative flex items-center justify-between">
              <span className="rounded-full bg-gold/14 px-2.5 py-1 text-[11px] font-bold text-gold">{canRemind ? 'الحدث القادم' : 'آخر حدث'}</span>
              <span className="flex items-center gap-1.5 text-[11px] font-semibold" style={{ color: hero.impact === 3 ? '#F2925F' : '#E2BE6A' }}>
                {hero.impact === 3 ? 'تأثير عالٍ' : 'تأثير متوسط'}
                <span className="flex items-end gap-0.5" aria-hidden="true">
                  <span className="h-1.5 w-[3px] rounded-sm bg-current" />
                  <span className="h-[9px] w-[3px] rounded-sm bg-current" style={{ opacity: hero.impact >= 2 ? 1 : 0.25 }} />
                  <span className="h-3 w-[3px] rounded-sm bg-current" style={{ opacity: hero.impact >= 3 ? 1 : 0.25 }} />
                </span>
              </span>
            </div>
            <h2 className="relative mt-3.5 mb-0 text-[19px] leading-[1.4] font-bold">{hero.title}</h2>
            <div className="relative mt-0.5 text-xs text-muted">
              {hero.day} {hero.month} · {hero.when} ·{' '}
              <span dir="ltr" className="text-faint">
                {hero.whenUtc}
              </span>
            </div>

            <div dir="ltr" className="relative mt-4 grid grid-cols-4 gap-2" role="timer" aria-label={`متبقٍ ${cd.d} يوم و${cd.h} ساعة و${cd.m} دقيقة`}>
              {(
                [
                  [cd.d, 'يوم'],
                  [cd.h, 'ساعة'],
                  [cd.m, 'دقيقة'],
                  [cd.s, 'ثانية'],
                ] as const
              ).map(([n, l], i) => (
                <div key={l} className="rounded-[14px] border border-gold/16 bg-bg pt-2.5 pb-2 text-center">
                  <div key={i === 3 ? n : undefined} className={`tnum text-[26px] leading-[1.1] font-light text-ink ${i === 3 ? 'tick' : ''}`} aria-hidden="true">
                    {pad2(n)}
                  </div>
                  <div className="mt-[3px] text-[10.5px] text-muted" dir="rtl" aria-hidden="true">
                    {l}
                  </div>
                </div>
              ))}
            </div>

            <div className="relative mt-3 grid grid-cols-2 gap-2">
              {hero.rows.slice(0, 2).map((r) => (
                <div key={r.k} className="rounded-[14px] bg-gold/6 px-3 py-2.5">
                  <div className="text-[11px] text-muted">{r.k}</div>
                  <div dir="ltr" className="mt-0.5 text-right text-base font-semibold">
                    {r.v}
                  </div>
                </div>
              ))}
            </div>

            <Link to="/opportunities" className="relative mt-2.5 flex items-center justify-between gap-2 rounded-[14px] border border-gold/22 px-3 py-2.5 text-ink">
              <span className="text-xs text-muted">
                الحركة المسعّرة للذهب{' '}
                <b dir="ltr" className="text-[13px] text-gold">
                  {hero.pricedMovePct !== null ? `±${fmtNum(hero.pricedMovePct, 1)}%` : '—'}
                </b>
              </span>
              <span className="flex items-center gap-1 text-xs font-bold text-gold">
                رادار المفاجأة
                <IconNext size={14} strokeWidth={2} />
              </span>
            </Link>

            {canRemind ? (
              <button
                type="button"
                onClick={toggleRemind}
                aria-pressed={reminded}
                disabled={busy}
                className="relative mt-3.5 flex h-[46px] w-full items-center justify-center gap-2 rounded-[14px] border border-gold text-sm font-bold disabled:opacity-70"
                style={{ background: reminded ? '#E2BE6A' : 'transparent', color: reminded ? '#0A0907' : '#E2BE6A' }}
              >
                {reminded ? <IconCheck size={18} strokeWidth={2} /> : <IconClock size={18} strokeWidth={2} />}
                <span>{reminded ? `سنذكّرك قبل الحدث ${remindText(data.remindMinutes)}` : `ذكّرني قبل الحدث ${remindText(data.remindMinutes)}`}</span>
              </button>
            ) : null}
            {msg ? (
              <p role="status" className="relative mt-2 mb-0 text-[11.5px] text-down">
                {msg}
              </p>
            ) : null}
          </section>
        ) : (
          <p className="text-sm text-muted">لا توجد أحداث قادمة في التقويم.</p>
        )}
        </div>

        <div>
        <div role="group" aria-label="تصفية الأحداث" className="scroll mt-5 flex gap-2 overflow-x-auto xl:mt-0">
          {CHIPS.map((c) => {
            const on = c.key === filter;
            return (
              <button
                key={c.key}
                type="button"
                aria-pressed={on}
                onClick={() => setFilter(c.key)}
                className="h-10 rounded-xl border px-3.5 text-[13px] font-semibold whitespace-nowrap"
                style={{ background: on ? '#E2BE6A' : '#13110D', color: on ? '#0A0907' : '#D9D2C3', borderColor: on ? '#E2BE6A' : 'rgba(243,238,227,.1)' }}
              >
                {c.label}
              </button>
            );
          })}
        </div>

        {groups.map((g) => (
          <section key={g.title} aria-label={g.title}>
            <h3 className="mx-0.5 mt-[22px] mb-0 text-[13px] font-semibold text-muted">{g.title}</h3>
            {g.items.map((e) => (
              <EventCard key={e.id} e={e} open={openId === e.id} onToggle={() => setOpen(openId === e.id ? null : e.id)} />
            ))}
          </section>
        ))}
        {!groups.length ? <p className="mt-5 text-center text-[13px] text-muted">لا توجد أحداث بهذا التصنيف حالياً.</p> : null}

        <p className="mx-1 mt-4 mb-0 text-[11px] leading-[1.7] text-faint">
          المصادر: {data.meta.sources.map((s) => s.name).join('، ')}. المواعيد بتوقيت الرياض مع الوقت الأصلي بتوقيت UTC. الحركة المسعّرة تقدير من مؤشر تذبذب الذهب GVZ، وتوقعات المحللين تُحدَّث يدوياً.
        </p>
        </div>
        </div>
      </main>
    </>
  );
}

function remindText(min: number): string {
  if (min === 60) return 'بساعة';
  if (min % 60 === 0) return `بـ${min / 60} ساعات`;
  return `بـ${min} دقيقة`;
}
