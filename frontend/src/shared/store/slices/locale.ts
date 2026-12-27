// Locale slice — interface language. Persisted so a refresh keeps the
// choice; on a first visit the OS/browser language decides: a shipped
// language wins as-is, otherwise Latin-script locales fall back to English
// and CJK-script locales to Chinese (the product's default language).

import { create } from 'zustand';
import { persist } from 'zustand/middleware';

import { STORAGE_KEYS } from '@/shared/lib/constants';

export type Locale = 'zh' | 'en';

// Languages the app ships translations for.
const SUPPORTED: Record<string, true> = { zh: true, en: true };

// CJK-script primary language tags: unshipped ones fall back to Chinese.
const CJK_SCRIPT: Record<string, true> = { zh: true, yue: true, ja: true, ko: true };

// Latin-script primary language tags: unshipped ones fall back to English.
const LATIN_SCRIPT: Record<string, true> = {
  af: true, bs: true, ca: true, cs: true, cy: true, da: true, de: true, en: true,
  es: true, et: true, eu: true, fil: true, fr: true, fy: true, gl: true, hr: true,
  hu: true, id: true, is: true, it: true, ku: true, la: true, lv: true, lt: true,
  ms: true, mt: true, nl: true, no: true, nn: true, pl: true, pt: true, ro: true,
  sk: true, sl: true, so: true, sq: true, sr: true, sv: true, sw: true, tl: true,
  tr: true, uz: true, vi: true, xh: true, yo: true, zu: true,
};

export function detectLocale(language: string = navigator.language): Locale {
  const primary = (language || '').toLowerCase().split(/[-_]/)[0] ?? '';
  // `=== true` keeps inherited Object.prototype keys out of the lookup.
  if (SUPPORTED[primary] === true) return primary as Locale;
  if (CJK_SCRIPT[primary] === true) return 'zh';
  if (LATIN_SCRIPT[primary] === true) return 'en';
  // Scripts with no shipped translation (Cyrillic, Arabic, …) keep the
  // product default rather than guessing a family.
  return 'zh';
}

interface LocaleState {
  locale: Locale;
  setLocale: (locale: Locale) => void;
}

export const useLocaleStore = create<LocaleState>()(
  persist(
    (set) => ({
      locale: detectLocale(),
      setLocale: (locale) => {
        set({ locale });
        syncLocaleToBackend(locale);
      },
    }),
    {
      name: STORAGE_KEYS.locale,
      partialize: (s) => ({ locale: s.locale }),
    },
  ),
);

// Native desktop surfaces (tray menu, startup dialogs) read the locale the
// backend persisted; keep it in sync with the UI choice, fire-and-forget.
function syncLocaleToBackend(locale: Locale): void {
  try {
    void fetch('/api/locale', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ locale }),
    }).catch(() => {});
  } catch {
    // Backend unreachable (e.g. unit-test environment): native surfaces keep
    // their persisted value; nothing user-facing breaks.
  }
}

syncLocaleToBackend(useLocaleStore.getState().locale);