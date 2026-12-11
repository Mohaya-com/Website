/**
 * لوحة سفلية (role=dialog) كما في التصميم: خلفية معتمة تغلق عند الضغط، Esc يغلق،
 * التركيز يبقى داخل اللوحة ويعود إلى الزر الذي فتحها عند الإغلاق.
 */
import { useEffect, useRef, type ReactNode } from 'react';

const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select,textarea,[tabindex]:not([tabindex="-1"])';

export function Sheet({ label, onClose, children, height = 724 }: { label: string; onClose: () => void; children: ReactNode; height?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const opener = useRef<Element | null>(null);

  useEffect(() => {
    opener.current = document.activeElement;
    const el = ref.current;
    const auto = el?.querySelector<HTMLElement>('[data-autofocus]');
    if (auto) auto.focus();
    else el?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key !== 'Tab' || !el) return;
      const items = [...el.querySelectorAll<HTMLElement>(FOCUSABLE)];
      if (!items.length) return;
      const first = items[0]!;
      const last = items[items.length - 1]!;
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      (opener.current as HTMLElement | null)?.focus?.();
    };
  }, [onClose]);

  return (
    <>
      <button type="button" className="backdrop absolute inset-0 z-10 border-0 bg-black/62 p-0" aria-label="إغلاق التفاصيل" tabIndex={-1} onClick={onClose} />
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        tabIndex={-1}
        className="sheet scroll absolute inset-x-0 bottom-0 z-20 box-border max-h-[calc(100%-40px-env(safe-area-inset-top))] overflow-y-auto rounded-t-[28px] border-t border-gold/35 bg-sheet px-5 pt-2.5 pb-[calc(28px+env(safe-area-inset-bottom))] outline-none"
        style={{ height }}
      >
        <div className="mx-auto h-1 w-10 rounded bg-ink/20" />
        {children}
      </div>
    </>
  );
}
