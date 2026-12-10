/** الأسعار اللحظية عبر SSE، وفارق ساعة الخادم، وعدّاد الإشعارات غير المقروءة. */
import { create } from 'zustand';
import type { LiveDTO, Metal } from '@meyar/core';
import { api } from '../lib/api';
import { deviceId } from '../lib/device';

export interface LiveQuote {
  price: number;
  at: number;
  prevClose: number | null;
}

export interface IncomingNotification {
  id: string;
  kind: string;
  title: string;
  body: string;
  url: string | null;
  createdAt: string;
}

interface LiveState {
  quotes: Partial<Record<Metal, LiveQuote>>;
  /** ساعة الخادم − ساعة الجهاز (في وضع العينة الساعة ثابتة). */
  offset: number;
  mode: LiveDTO['mode'] | null;
  usdSar: number | null;
  source: LiveDTO['source'] | null;
  connected: boolean;
  unread: number;
  lastNotification: IncomingNotification | null;
  setUnread: (n: number) => void;
}

export const useLive = create<LiveState>((set) => ({
  quotes: {},
  offset: 0,
  mode: null,
  usdSar: null,
  source: null,
  connected: false,
  unread: 0,
  lastNotification: null,
  setUnread: (n) => set({ unread: n }),
}));

/** الوقت الحالي بحسب ساعة الخادم. */
export const serverNow = () => Date.now() + useLive.getState().offset;

let started = false;
let notifyHandler: ((n: IncomingNotification) => void) | null = null;

export function onNotification(cb: (n: IncomingNotification) => void) {
  notifyHandler = cb;
}

export function startLive() {
  if (started || typeof window === 'undefined') return;
  started = true;
  const applyLive = (l: LiveDTO) => {
    const quotes: Partial<Record<Metal, LiveQuote>> = {};
    for (const m of ['gold', 'silver'] as const) {
      const q = l[m];
      if (q) quotes[m] = { price: q.price, at: Date.parse(q.at), prevClose: q.prevClose };
    }
    useLive.setState((s) => ({ quotes: { ...s.quotes, ...quotes }, offset: Date.parse(l.now) - Date.now(), mode: l.mode, usdSar: l.usdSar, source: l.source }));
  };
  void api<LiveDTO>('/api/live').then(applyLive).catch(() => {});
  // EventSource يعيد الاتصال تلقائياً؛ لا نعيد تحميل الصفحة ولا نقطع الاتصال عند كل تحديث.
  const es = new EventSource(`/api/stream?device=${encodeURIComponent(deviceId())}`);
  es.addEventListener('open', () => useLive.setState({ connected: true }));
  es.addEventListener('error', () => useLive.setState({ connected: false }));
  es.addEventListener('tick', (ev) => {
    const d = JSON.parse((ev as MessageEvent<string>).data) as { metal: Metal; price: number; at: string; prevClose: number | null };
    useLive.setState((s) => ({ quotes: { ...s.quotes, [d.metal]: { price: d.price, at: Date.parse(d.at), prevClose: d.prevClose } } }));
  });
  es.addEventListener('notification', (ev) => {
    const n = JSON.parse((ev as MessageEvent<string>).data) as IncomingNotification;
    useLive.setState((s) => ({ unread: s.unread + 1, lastNotification: n }));
    notifyHandler?.(n);
  });
  // تحديث دوري احتياطي لفارق الساعة والأسعار إن انقطع البث
  setInterval(() => {
    if (!useLive.getState().connected) void api<LiveDTO>('/api/live').then(applyLive).catch(() => {});
  }, 30_000);
}
