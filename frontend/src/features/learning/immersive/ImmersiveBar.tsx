import { t } from '@/shared/lib/i18n';
import { useCallback, useEffect, useState } from 'react';

import { useStudyScreen } from './useStudyScreen';
import { UnlockDialog } from './UnlockDialog';
import type { ImmersiveController } from './useImmersive';
import s from './Immersive.module.css';

const STUDY_MS = 25 * 60_000;
const CYCLE_MS = STUDY_MS + 5 * 60_000;

function formatRemaining(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

export function ImmersiveBar({ immersive }: { immersive: ImmersiveController }) {
  const [unlockOpen, setUnlockOpen] = useState(false);
  const showUnlock = useCallback(() => { setUnlockOpen(true); }, []);
  const screen = useStudyScreen(showUnlock);
  const endsAt = immersive.timerEndsAt;
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!endsAt) return undefined;
    const tick = () => setNow(Date.now());
    tick();
    const timer = window.setInterval(tick, 1000);
    document.addEventListener('visibilitychange', tick);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [endsAt]);

  const remaining = endsAt ? Math.max(0, endsAt - now) : 0;
  const ratio = endsAt && immersive.timerTotalMs ? Math.max(0, Math.min(1, remaining / immersive.timerTotalMs)) : 0;
  const label = endsAt ? t('剩余 {time}', { time: formatRemaining(remaining) }) : null;
  const start = immersive.startedAt ?? now;
  const elapsed = Math.max(0, now - start);
  const cycleStart = start + Math.floor(elapsed / CYCLE_MS) * CYCLE_MS;
  const breakAt = cycleStart + STUDY_MS;
  const showBreak = (!endsAt || remaining > 0) && now >= breakAt && immersive.record?.dismissedBreakAt !== breakAt;

  return (
    <>
      <div className={s.bar} role="region" aria-label={t('沉浸式学习工具条')}>
        <span className={s.barTitle}>{t('沉浸学习中')}</span>
        {endsAt !== null && (
          <div className={s.timerSlot} role="timer">
            <span>{label}</span>
            <span className={s.timerTrack} aria-hidden="true">
              <span className={s.timerFill} style={{ width: `${Math.round(ratio * 100)}%` }} />
            </span>
          </div>
        )}
        <span className={s.barSpacer} />
        {screen.error && <span className={s.screenError} role="status">{screen.error}</span>}
        {screen.available && !screen.locked && (
          <button type="button" className={s.barAction} onClick={screen.restore}>{t('恢复全屏')}</button>
        )}
        <button type="button" className={s.barAction} onClick={showUnlock}>{t('解锁指南')}</button>
      </div>
      {showBreak && (
        <div className={s.reminder}>
          <span role="status">{t('已学习 25 分钟，可以休息 5 分钟。计时继续。')}</span>
          <span className={s.breakClock}>{t('休息剩余 {time}', { time: formatRemaining(cycleStart + CYCLE_MS - now) })}</span>
          <button type="button" onClick={() => immersive.dismissBreak(breakAt)}>{t('知道了')}</button>
        </div>
      )}
      <UnlockDialog open={unlockOpen} onOpenChange={setUnlockOpen} immersive={immersive} />
    </>
  );
}
