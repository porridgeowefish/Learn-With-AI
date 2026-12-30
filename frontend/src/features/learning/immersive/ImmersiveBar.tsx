import { t } from '@/shared/lib/i18n';
import { useCallback, useEffect, useState } from 'react';

import { useStudyScreen } from './useStudyScreen';
import { DurationDialog } from './DurationDialog';
import { UnlockDialog } from './UnlockDialog';
import type { ImmersiveController } from './useImmersive';
import s from './Immersive.module.css';

function formatRemaining(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

export function ImmersiveBar({ immersive }: { immersive: ImmersiveController }) {
  const [unlockOpen, setUnlockOpen] = useState(false);
  const [durationOpen, setDurationOpen] = useState(false);
  const showUnlock = useCallback(() => setUnlockOpen(true), []);
  const screen = useStudyScreen(showUnlock);
  const endsAt = immersive.timerEndsAt;
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!endsAt) return undefined;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [endsAt]);

  const remaining = endsAt ? Math.max(0, endsAt - now) : 0;
  const ratio = endsAt && immersive.timerTotalMs ? Math.max(0, Math.min(1, remaining / immersive.timerTotalMs)) : 0;
  const label = endsAt ? t('剩余 {time}', { time: formatRemaining(remaining) }) : t('设置本次时长');

  return (
    <>
      <div className={s.bar} role="region" aria-label={t('沉浸式学习工具条')}>
        <span className={s.barTitle}>{t('沉浸学习中')}</span>
        <button
          type="button"
          className={s.timerSlot}
          onClick={() => setDurationOpen(true)}
          aria-haspopup="dialog"
          aria-label={endsAt ? t('{label}，点击修改本次时长', { label }) : t('设置本次时长')}
        >
          <span className={s.timerReveal}>{label}</span>
          {endsAt && (
            <span className={s.timerTrack} aria-hidden="true">
              <span className={s.timerFill} style={{ width: `${Math.round(ratio * 100)}%` }} />
            </span>
          )}
        </button>
        <span className={s.barSpacer} />
        {screen.error && <span role="status">{screen.error}</span>}
        {screen.available && !screen.locked && (
          <button type="button" className={s.barAction} onClick={screen.restore}>{t('恢复全屏')}</button>
        )}
        <button type="button" className={s.barAction} onClick={() => setUnlockOpen(true)}>{t('解锁指南')}</button>
      </div>
      <DurationDialog
        open={durationOpen}
        onOpenChange={setDurationOpen}
        title={t('修改本次学习时长')}
        description={t('到达时间后会自动退出沉浸学习，不需要输入密文。')}
        submitLabel={t('更新时长')}
        activeNote={endsAt ? t('修改后计时从此刻重新开始。') : undefined}
        onConfirm={(minutes) => immersive.setDuration(minutes)}
      />
      <UnlockDialog open={unlockOpen} onOpenChange={setUnlockOpen} immersive={immersive} />
    </>
  );
}
