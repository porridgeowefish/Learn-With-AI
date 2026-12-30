import { useEffect } from 'react';
import { AppRoutes } from './router';
import { useLocaleStore } from '@/shared/store/slices/locale';

import s from './LanguageChoice.module.css';

// App is a thin shell: routing lives in router.tsx, providers live in
// main.tsx. Keep this file boring on purpose. The locale key remounts the
// route tree on language switch so every rendered string re-renders
// translated, including memoized components; the effect keeps <html lang>
// truthful for screen readers.
export function App() {
  const { locale, status, saving, saveFailed, loadLocale, setLocale } = useLocaleStore();
  useEffect(() => {
    document.documentElement.lang = locale === 'en' ? 'en' : 'zh-CN';
  }, [locale]);
  if (status === 'loading') return null;
  if (status !== 'ready') return (
    <main className={s.welcome}>
      <section aria-labelledby="language-title">
        <img width="64" height="64" src="/app-icon.svg" alt="" />
        <p lang="en">Learn-With-AI</p>
        <h1 id="language-title">选择语言<span lang="en">Choose your language</span></h1>
        {status === 'error' ? (
          <button onClick={loadLocale}>重新加载 / Retry</button>
        ) : (
          <div className={s.choices}>
            <button disabled={saving} lang="zh-CN" onClick={() => setLocale('zh')}>中文</button>
            <button disabled={saving} lang="en" onClick={() => setLocale('en')}>English</button>
          </div>
        )}
        {saveFailed && <p role="alert">保存失败，请重试。<span lang="en">Could not save. Please try again.</span></p>}
      </section>
    </main>
  );
  return <AppRoutes key={locale} />;
}
