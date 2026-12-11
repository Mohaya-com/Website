/** إشعار داخل التطبيق عند وصول تنبيه عبر SSE، وإشعار النظام إن كانت الصفحة في الخلفية والإذن ممنوحاً. */
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { onNotification, type IncomingNotification } from '../state/live';
import { notifyPermission, showSystemNotification } from '../lib/notify';
import { Bidi } from './Bidi';
import { IconBell, IconClose } from './icons';

const SHOW_MS = 7000;

export function NotificationToast() {
  const [n, setN] = useState<IncomingNotification | null>(null);
  const navigate = useNavigate();

  useEffect(() => {
    onNotification((x) => {
      if (document.visibilityState === 'hidden' && notifyPermission() === 'granted') {
        void showSystemNotification(x, (url) => navigate(url));
      }
      setN(x);
    });
  }, [navigate]);

  useEffect(() => {
    if (!n) return;
    const t = setTimeout(() => setN(null), SHOW_MS);
    return () => clearTimeout(t);
  }, [n]);

  if (!n) return null;
  return (
    <div className="pointer-events-none absolute inset-x-0 top-[calc(12px+env(safe-area-inset-top))] z-50 flex justify-center px-4 lg:top-5 lg:justify-end lg:px-6" role="status" aria-live="polite">
      <div className="pointer-events-auto flex w-full items-center gap-2.5 lg:max-w-[400px] rounded-2xl border border-gold/30 bg-sheet px-3 py-2.5 shadow-[0_12px_30px_rgba(0,0,0,.5)]">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] bg-gold/12">
          <IconBell size={16} stroke="#E2BE6A" strokeWidth={1.8} />
        </span>
        <button
          type="button"
          className="min-w-0 flex-1 border-0 bg-transparent p-0 text-right text-inherit"
          onClick={() => {
            if (n.url) navigate(n.url);
            setN(null);
          }}
        >
          <span className="block text-[13px] font-bold">
            <Bidi text={n.title} />
          </span>
          <span className="block text-[11.5px] text-muted">
            <Bidi text={n.body} />
          </span>
        </button>
        <button type="button" aria-label="إغلاق الإشعار" onClick={() => setN(null)} className="flex h-9 w-9 shrink-0 items-center justify-center border-0 bg-transparent text-faint">
          <IconClose size={16} strokeWidth={1.8} />
        </button>
      </div>
    </div>
  );
}
