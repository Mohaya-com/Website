import { Link } from 'react-router';
import type { CSSProperties, ReactNode } from 'react';
import { IconBack } from './icons';

/** شارة "عينة توضيحية" — تظهر فقط حين تكون البيانات تجريبية. */
export function SampleBadge({ show, label = 'عينة توضيحية', className = '' }: { show: boolean; label?: string; className?: string }) {
  if (!show) return null;
  return (
    <span
      className={`rounded-full border border-dashed border-gold/45 px-2.5 py-1 text-[10.5px] font-semibold whitespace-nowrap text-gold ${className}`}
    >
      {label}
    </span>
  );
}

/** ترويسة شاشة رئيسية (الأسهم، الفرص...). */
export function TabHeader({ title, subtitle, aside }: { title: string; subtitle?: ReactNode; aside?: ReactNode }) {
  return (
    <header className="page-x flex items-start justify-between pt-[22px] pb-1.5 lg:pt-8 lg:pb-3">
      <div>
        <h1 className="m-0 font-kufi text-[26px] leading-[1.2] font-semibold">{title}</h1>
        {subtitle ? <p className="mt-1 mb-0 text-xs text-muted">{subtitle}</p> : null}
      </div>
      {aside ? <div className="mt-1.5">{aside}</div> : null}
    </header>
  );
}

/** ترويسة شاشة فرعية بزر رجوع. */
export function SubHeader({ title, subtitle, back, aside }: { title: string; subtitle?: ReactNode; back: string; aside?: ReactNode }) {
  return (
    <header className="page-x flex items-center gap-3 pt-[18px] pb-1.5 lg:pt-8 lg:pb-3">
      <Link
        to={back}
        aria-label="رجوع"
        className="box-border flex h-11 w-11 shrink-0 items-center justify-center rounded-[14px] border border-gold/20 bg-card"
      >
        <IconBack size={18} stroke="#E2BE6A" strokeWidth={1.9} />
      </Link>
      <div className="min-w-0 flex-1">
        <h1 className="m-0 font-kufi text-[26px] leading-[1.2] font-semibold">{title}</h1>
        {subtitle ? <p className="mt-1 mb-0 text-xs text-muted">{subtitle}</p> : null}
      </div>
      {aside}
    </header>
  );
}

export function ScrollMain({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <main className={`scroll page-x min-h-0 flex-1 overflow-y-auto pt-2.5 pb-7 lg:pb-12 ${className}`}>{children}</main>;
}

export type SegOption<K extends string> = { key: K; label: ReactNode; sub?: ReactNode };

/**
 * مجموعة أزرار تبديل (aria-pressed). نمطان من التصميم:
 * "accent": الخيار المفعّل بخلفية ملوّنة ونص داكن. "soft": خلفية #2A241A ونص فاتح.
 */
export function Segmented<K extends string>({
  label,
  options,
  value,
  onChange,
  accent = '#E2BE6A',
  variant = 'accent',
  className = 'mt-0',
  groupClassName = 'gap-1 p-1 rounded-[14px] bg-card border border-gold/10',
  buttonClassName = 'h-10 rounded-[10px] text-[13px]',
  dir,
  boldInactive = false,
}: {
  label: string;
  options: SegOption<K>[];
  value: K;
  onChange: (k: K) => void;
  accent?: string;
  variant?: 'accent' | 'soft';
  className?: string;
  groupClassName?: string;
  buttonClassName?: string;
  dir?: 'ltr' | 'rtl';
  boldInactive?: boolean;
}) {
  return (
    <div role="group" aria-label={label} dir={dir} className={`flex ${groupClassName} ${className}`}>
      {options.map((o) => {
        const on = o.key === value;
        const style: CSSProperties =
          variant === 'accent'
            ? { background: on ? accent : 'transparent', color: on ? '#0A0907' : '#A39C8E', fontWeight: on || boldInactive ? 700 : 500 }
            : { background: on ? '#2A241A' : 'transparent', color: on ? '#F3EEE3' : '#A39C8E' };
        return (
          <button
            key={o.key}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(o.key)}
            className={`flex-1 border-0 ${buttonClassName}`}
            style={style}
          >
            {o.label}
            {o.sub}
          </button>
        );
      })}
    </div>
  );
}

/** مفتاح تشغيل/إيقاف (role=switch) بنفس شكل التصميم. */
export function Switch({ on, onToggle, label }: { on: boolean; onToggle: () => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      onClick={onToggle}
      className="flex h-11 w-[52px] shrink-0 items-center justify-center border-0 bg-transparent p-0"
    >
      <span
        className="box-border flex h-7 w-[46px] rounded-full p-[3px] transition-[background] duration-200"
        style={{ background: on ? '#E2BE6A' : 'rgba(243,238,227,.14)' }}
      >
        <span
          className="h-[22px] w-[22px] rounded-full transition-transform duration-200"
          style={{ background: on ? '#0A0907' : '#D9D2C3', transform: `translateX(${on ? -18 : 0}px)` }}
        />
      </span>
    </button>
  );
}

/** نص الامتثال تحت كل إشارة. */
export function Disclaimer({ children, className = 'mt-3.5 mx-1' }: { children: ReactNode; className?: string }) {
  return <p className={`mb-0 text-[11px] leading-[1.7] text-faint ${className}`}>{children}</p>;
}

export function SectionTitle({ children, className = 'mt-6 mx-0.5' }: { children: ReactNode; className?: string }) {
  return <h2 className={`mb-0 font-kufi text-lg font-semibold ${className}`}>{children}</h2>;
}

export function SectionNote({ children }: { children: ReactNode }) {
  return <p className="mx-0.5 mt-1 mb-0 text-xs text-muted">{children}</p>;
}

/** حالة تحميل/خطأ موحّدة داخل الشاشة. */
export function LoadState({ error, retry }: { error?: string | null; retry?: () => void }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center text-[13px] text-muted" role="status">
      {error ? (
        <>
          <span>تعذّر تحميل البيانات: {error}</span>
          {retry ? (
            <button type="button" onClick={retry} className="h-10 rounded-xl border border-gold/40 bg-transparent px-4 text-[13px] font-semibold text-gold">
              إعادة المحاولة
            </button>
          ) : null}
        </>
      ) : (
        <span>جارٍ التحميل…</span>
      )}
    </div>
  );
}

/** وسم الامتثال: كل إشارة شراء أو بيع تُعرض كتحليل آلي لأغراض المعلومات، لا كتوصية. */
export function SignalNote({ className = '' }: { className?: string }) {
  return <p className={`mb-0 text-[10.5px] text-faint ${className}`}>تحليل آلي لأغراض المعلومات</p>;
}
