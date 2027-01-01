import { t } from '@/shared/lib/i18n';
import { useCallback, useEffect, useRef, useState } from 'react';

declare global {
  interface Window {
    lllStudyFullscreen?: (active: boolean) => Promise<void>;
  }
}

// Mounted only for the current teacher round. Browser fullscreen can be revoked by Esc.
export function useStudyScreen(onBlocked: () => void) {
  const native = window.lllStudyFullscreen;
  const [locked, setLocked] = useState(Boolean(document.fullscreenElement));
  const [error, setError] = useState('');
  const owned = useRef(false);
  const sequence = useRef(0);
  const change = useCallback(async (active: boolean) => {
    const id = ++sequence.current;
    try {
      if (native) {
        await native(active);
      } else if (active && !document.fullscreenElement) {
        if (!document.documentElement.requestFullscreen) return;
        owned.current = true;
        await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
      } else if (!active && owned.current && document.fullscreenElement === document.documentElement) {
        await document.exitFullscreen();
      }
      if (id === sequence.current) {
        setLocked(native ? active : Boolean(document.fullscreenElement));
        setError('');
      }
    } catch {
      if (id === sequence.current) setError(active ? t('未能全屏，计时继续。') : t('窗口还原失败，请重试。'));
    }
  }, [native]);

  useEffect(() => {
    // A restored browser tab has no activation for requestFullscreen. The
    // study session remains active and the toolbar can request it on click.
    if (native || (document.fullscreenEnabled && navigator.userActivation?.isActive !== false)) {
      void change(true);
    }
    const sync = () => {
      if (!document.fullscreenElement) owned.current = false;
      if (!native) setLocked(Boolean(document.fullscreenElement));
    };
    const key = (event: KeyboardEvent) => {
      if (event.ctrlKey && event.shiftKey && (event.code === 'KeyF' || event.key?.toLowerCase() === 'f')) {
        event.preventDefault();
        event.stopImmediatePropagation();
        if (!event.repeat) onBlocked();
      } else if (event.altKey && ['ArrowLeft', 'ArrowRight'].includes(event.key)) {
        event.preventDefault();
        event.stopImmediatePropagation();
        onBlocked();
      }
    };
    const link = (event: MouseEvent) => {
      const anchor = event.target instanceof Element && event.target.closest('a[href]');
      if (!anchor || anchor.hasAttribute('download') || anchor.getAttribute('href')?.startsWith('#')) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      onBlocked();
    };
    document.addEventListener('fullscreenchange', sync);
    window.addEventListener('keydown', key, true);
    window.addEventListener('click', link, true);
    window.addEventListener('auxclick', link, true);
    return () => {
      document.removeEventListener('fullscreenchange', sync);
      window.removeEventListener('keydown', key, true);
      window.removeEventListener('click', link, true);
      window.removeEventListener('auxclick', link, true);
      void change(false);
      ++sequence.current;
    };
  }, [change, onBlocked]);

  return { locked, error, available: Boolean(native || document.fullscreenEnabled), restore: () => void change(true) };
}
