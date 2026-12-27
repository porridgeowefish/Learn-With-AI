import { useEffect } from 'react';
import { AppRoutes } from './router';
import { useLocaleStore } from '@/shared/store/slices/locale';

// App is a thin shell: routing lives in router.tsx, providers live in
// main.tsx. Keep this file boring on purpose. The locale key remounts the
// route tree on language switch so every rendered string re-renders
// translated, including memoized components; the effect keeps <html lang>
// truthful for screen readers.
export function App() {
  const locale = useLocaleStore(state => state.locale);
  useEffect(() => {
    document.documentElement.lang = locale === 'en' ? 'en' : 'zh-CN';
  }, [locale]);
  return <AppRoutes key={locale} />;
}
