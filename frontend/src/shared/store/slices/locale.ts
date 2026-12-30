import { create } from 'zustand';

export type Locale = 'zh' | 'en';

interface LocaleState {
  locale: Locale;
  status: 'loading' | 'choose' | 'ready' | 'error';
  saving: boolean;
  saveFailed: boolean;
  loadLocale: () => Promise<void>;
  setLocale: (locale: Locale) => Promise<void>;
}

// Desktop ports can change between launches. The workspace owns the choice.
export const useLocaleStore = create<LocaleState>((set, get) => ({
  locale: 'zh',
  status: 'loading',
  saving: false,
  saveFailed: false,
  loadLocale: async () => {
    set({ status: 'loading' });
    try {
      const response = await fetch('/api/locale', { cache: 'no-store' });
      if (!response.ok) throw Error();
      const { locale } = await response.json();
      if (locale === '') set({ status: 'choose' });
      else if (locale === 'zh' || locale === 'en') set({ locale, status: 'ready' });
      else throw Error();
    } catch {
      set({ status: 'error' });
    }
  },
  setLocale: async (locale) => {
    if (get().saving) return;
    set({ saving: true, saveFailed: false });
    try {
      const response = await fetch('/api/locale', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ locale }),
      });
      if (response.status !== 204) throw Error();
      set({ locale, saving: false, status: 'ready' });
    } catch {
      set({ saving: false, saveFailed: true });
    }
  },
}));
