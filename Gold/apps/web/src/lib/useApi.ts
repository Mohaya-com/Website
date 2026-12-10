import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api';

const cache = new Map<string, unknown>();

/** يعدّل النسخة المخزنة لمسار دون إعادة جلب (مثل تصفير عداد غير المقروء). */
export function patchCached<T>(path: string, fn: (d: T) => T) {
  const d = cache.get(path) as T | undefined;
  if (d !== undefined) cache.set(path, fn(d));
}

/** يمسح النسخ المخزنة لمسار يبدأ بـ prefix (بعد تعديل البيانات). */
export function invalidate(prefix: string) {
  for (const k of cache.keys()) if (k.startsWith(prefix)) cache.delete(k);
}

/**
 * جلب بيانات مع إبقاء آخر نتيجة ظاهرة أثناء التحديث (دون وميض)،
 * وتحديث دوري اختياري دون إعادة تركيب المكونات.
 */
export function useApi<T>(path: string | null, opts: { refreshMs?: number } = {}) {
  const [data, setData] = useState<T | undefined>(() => (path ? (cache.get(path) as T | undefined) : undefined));
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(!!path && !cache.has(path));
  const current = useRef(path);
  current.current = path;

  const load = useCallback(
    async (signal?: AbortSignal) => {
      if (!path) return;
      try {
        const d = await api<T>(path, { signal });
        cache.set(path, d);
        if (current.current === path) {
          setData(d);
          setError(null);
        }
      } catch (e) {
        if ((e as Error).name === 'AbortError') return;
        if (current.current === path) setError((e as Error).message);
      } finally {
        if (current.current === path) setLoading(false);
      }
    },
    [path],
  );

  useEffect(() => {
    if (!path) return;
    const cached = cache.get(path) as T | undefined;
    if (cached !== undefined) setData(cached);
    setLoading(cached === undefined);
    const ac = new AbortController();
    void load(ac.signal);
    let timer: ReturnType<typeof setInterval> | undefined;
    if (opts.refreshMs) timer = setInterval(() => void load(), opts.refreshMs);
    return () => {
      ac.abort();
      if (timer) clearInterval(timer);
    };
  }, [path, load, opts.refreshMs]);

  return { data, error, loading, reload: () => load(), setData };
}
