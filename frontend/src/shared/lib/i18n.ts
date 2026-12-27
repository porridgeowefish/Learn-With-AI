// Minimal i18n: the msgid is the Chinese source string itself. zh mode
// returns it unchanged (identity keeps the Chinese UI byte-identical);
// en mode looks it up in the flat dictionary and falls back to the msgid,
// so a missing translation degrades to Chinese, never to blanks. {name}
// placeholders are filled from params in both modes.

import en from '@/shared/lib/locales/en.json';
import { useLocaleStore, type Locale } from '@/shared/store/slices/locale';

const dictionary: Record<string, string> = en;

export function currentLocale(): Locale {
  return useLocaleStore.getState().locale;
}

export function formatLocale(): string {
  return currentLocale() === 'en' ? 'en-US' : 'zh-CN';
}

export function t(msgid: string, params?: Record<string, string | number>): string {
  const text = currentLocale() === 'en' ? dictionary[msgid] ?? msgid : msgid;
  if (!params) return text;
  let result = text;
  for (const [name, value] of Object.entries(params)) {
    result = result.replaceAll(`{${name}}`, String(value));
  }
  return result;
}