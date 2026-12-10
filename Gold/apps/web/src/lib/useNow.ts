import { useEffect, useState } from 'react';
import { useLive } from '../state/live';

/** الوقت الحالي بساعة الخادم، يتحدث كل intervalMs ويتبع فارق الساعة فور معرفته. */
export function useNow(intervalMs = 1000): number {
  const offset = useLive((s) => s.offset);
  const [t, setT] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setT(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return t + offset;
}
