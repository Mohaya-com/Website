import type { Meta, SourceRef } from '@meyar/core';
import type { Ctx } from '../context';

/** وصف المصدر كما يظهر في الواجهة. في وضع العينة يُنسب كل شيء إلى "عينة توضيحية". */
export function sourceRef(ctx: Ctx, key: string): SourceRef {
  const k = ctx.mode === 'fixture' ? 'fixture' : key;
  const def = ctx.cfg.app.sources[k] ?? { name: k, label: k, delay: '' };
  const st = ctx.store.get().sources[key];
  return {
    key: k,
    name: def.name,
    label: def.label,
    delay: def.delay,
    ...(def.note ? { note: def.note } : {}),
    ...(def.url ? { url: def.url } : {}),
    asOf: st?.asOf ? new Date(st.asOf).toISOString() : null,
    ok: st?.ok ?? false,
  };
}

export function meta(ctx: Ctx, keys: string[]): Meta {
  const uniq = ctx.mode === 'fixture' ? ['fixture'] : [...new Set(keys)];
  return { mode: ctx.mode, now: new Date(ctx.clock.now()).toISOString(), sources: uniq.map((k) => sourceRef(ctx, k)) };
}
