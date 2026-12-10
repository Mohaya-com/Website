/** تفضيلات العرض المحفوظة محلياً (المعدن، العملة، الفترة). */
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { Currency, Metal, Timeframe } from '@meyar/core';

interface Prefs {
  metal: Metal;
  currency: Currency;
  tf: Timeframe;
  set: (p: Partial<Pick<Prefs, 'metal' | 'currency' | 'tf'>>) => void;
}

export const usePrefs = create<Prefs>()(
  persist((set) => ({ metal: 'gold', currency: 'SAR', tf: 'hour', set: (p) => set(p) }), { name: 'meyar.prefs', partialize: ({ metal, currency, tf }) => ({ metal, currency, tf }) }),
);
