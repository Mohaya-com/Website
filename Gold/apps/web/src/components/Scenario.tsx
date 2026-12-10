/** صف سيناريو باتجاه الأثر وقوته (1–3) كما في بطاقات الأحداث. */
import { IconArrowUp } from './icons';

export function ScenarioRow({ name, note, dir, strength }: { name: string; note: string; dir: -1 | 0 | 1; strength: 1 | 2 | 3 }) {
  const color = dir > 0 ? '#74D4A6' : dir < 0 ? '#F2925F' : '#A39C8E';
  const bg = dir > 0 ? 'rgba(116,212,166,.07)' : dir < 0 ? 'rgba(242,146,95,.07)' : 'rgba(243,238,227,.04)';
  const rot = dir > 0 ? 0 : dir < 0 ? 180 : 90;
  const dirText = dir > 0 ? 'داعم للذهب' : dir < 0 ? 'ضاغط على الذهب' : 'أثر محدود';
  return (
    <div className="mt-2 flex items-center gap-2.5 rounded-xl px-3 py-2.5" style={{ background: bg }}>
      <span className="flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-[9px] bg-bg/60" style={{ color }} title={dirText}>
        <IconArrowUp size={16} strokeWidth={2} style={{ transform: `rotate(${rot}deg)` }} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[13px] font-semibold">{name}</span>
        <span className="mt-px block text-[11.5px] text-muted">{note}</span>
      </span>
      <span className="flex shrink-0 items-end gap-0.5" role="img" aria-label={`${dirText} · قوة الأثر ${strength} من 3`}>
        <span className="h-[7px] w-1 rounded-sm" style={{ background: color }} />
        <span className="h-[11px] w-1 rounded-sm" style={{ background: color, opacity: strength >= 2 ? 1 : 0.2 }} />
        <span className="h-[15px] w-1 rounded-sm" style={{ background: color, opacity: strength >= 3 ? 1 : 0.2 }} />
      </span>
    </div>
  );
}
