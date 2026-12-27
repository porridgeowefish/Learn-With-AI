// Locale slice — interface language. Persisted so a refresh keeps the
// choice; on a first visit the browser language decides (English → en,
// everything else → zh, the product's default language).

import { create } from 'zustand';
import { persist } from 'zustand/middleware';

import { STORAGE_KEYS } from '@/shared/lib/constants';

export type Locale = 'zh' | 'en';

export function detectLocale(language: string = navigator.language): Locale {
  return language.toLowerCase().startsWith('en') ? 'en' : 'zh';
}

interface LocaleState {
  locale: Locale;
  setLocale: (locale: Locale) => void;
}

export const useLocaleStore = create<LocaleState>()(
  persist(
    (set) => ({ locale: detectLocale(), setLocale: (locale) => set({ locale }) }),
    {
      name: STORAGE_KEYS.locale,
      partialize: (s) => ({ locale: s.locale }),
    },
  ),
);