import { useCallback, useLayoutEffect, useRef, useState } from 'react';

/** عرض العنصر الفعلي كي تتسع الرسوم لعرض الشاشة (350 في إطار التصميم). */
export function useElementWidth<T extends HTMLElement>(fallback: number) {
  const ref = useRef<T>(null);
  const [w, setW] = useState(fallback);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setW(Math.max(200, Math.round(el.clientWidth) || fallback));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [fallback]);
  return [ref, w] as const;
}

/**
 * العرض الفعلي لعنصر يظهر ويختفي (مثل تسمية الحدث على الرسم)، ويتحدث عند تغيّر نصه أو تحميل الخط.
 * يعيد مرجعاً يُمرَّر إلى ref مباشرة.
 */
export function useBoxWidth<T extends HTMLElement>(fallback: number) {
  const [w, setW] = useState(fallback);
  const ro = useRef<ResizeObserver | null>(null);
  const ref = useCallback(
    (el: T | null) => {
      ro.current?.disconnect();
      ro.current = null;
      if (!el) return;
      const measure = () => setW(el.offsetWidth || fallback);
      measure();
      ro.current = new ResizeObserver(measure);
      ro.current.observe(el);
    },
    [fallback],
  );
  return [ref, w] as const;
}
