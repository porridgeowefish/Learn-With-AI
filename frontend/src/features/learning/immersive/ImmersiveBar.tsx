import { useEffect, useState, type FormEvent } from 'react';

import { Button } from '@/shared/primitive/Button';
import { Modal } from '@/shared/primitive/Modal';

import { IMMERSIVE_MAX_MINUTES, IMMERSIVE_MIN_MINUTES, type ImmersiveController } from './useImmersive';
import { UnlockDialog } from './UnlockDialog';
import s from './Immersive.module.css';

const PRESETS = [15, 25, 45, 60] as const;

function formatRemaining(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

export function ImmersiveBar({ immersive }: { immersive: ImmersiveController }) {
  const [unlockOpen, setUnlockOpen] = useState(false);
  const [durationOpen, setDurationOpen] = useState(false);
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
  const label = endsAt ? `剩余 ${formatRemaining(remaining)}` : '设置本次时长';

  return (
    <>
      <div className={s.bar} role="region" aria-label="沉浸式学习工具条">
        <span className={s.barTitle}>沉浸学习中</span>
        <button
          type="button"
          className={s.timerSlot}
          onClick={() => setDurationOpen(true)}
          aria-haspopup="dialog"
          aria-label={endsAt ? `${label}，点击修改本次时长` : '设置本次时长'}
        >
          <span className={s.timerReveal}>{label}</span>
          {endsAt && (
            <span className={s.timerTrack} aria-hidden="true">
              <span className={s.timerFill} style={{ width: `${Math.round(ratio * 100)}%` }} />
            </span>
          )}
        </button>
        <span className={s.barSpacer} />
        <button type="button" className={s.barAction} onClick={() => setUnlockOpen(true)}>解锁指南</button>
      </div>
      <DurationDialog open={durationOpen} onOpenChange={setDurationOpen} immersive={immersive} />
      <UnlockDialog open={unlockOpen} onOpenChange={setUnlockOpen} immersive={immersive} />
    </>
  );
}

function DurationDialog({
  open,
  onOpenChange,
  immersive,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  immersive: ImmersiveController;
}) {
  const [minutes, setMinutes] = useState<number>(25);
  const [custom, setCustom] = useState('');
  const [error, setError] = useState<string | null>(null);
  const timerActive = Boolean(immersive.timerEndsAt);

  useEffect(() => {
    if (open) {
      setMinutes(25);
      setCustom('');
      setError(null);
    }
  }, [open]);

  const apply = () => {
    const value = custom.trim() === '' ? minutes : Number(custom.trim());
    if (!Number.isInteger(value) || value < IMMERSIVE_MIN_MINUTES || value > IMMERSIVE_MAX_MINUTES) {
      setError(`请输入 ${IMMERSIVE_MIN_MINUTES}–${IMMERSIVE_MAX_MINUTES} 之间的整数分钟。`);
      return;
    }
    immersive.setDuration(value);
    onOpenChange(false);
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    apply();
  };

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title="设置本次学习时长"
      description="到达时间后会自动退出沉浸学习，不需要输入密文。"
      footer={<>
        {timerActive && (
          <Button variant="ghost" onClick={() => { immersive.clearDuration(); onOpenChange(false); }}>清除本次时长</Button>
        )}
        <span className={s.footerSpacer} />
        <Button variant="outline" onClick={() => onOpenChange(false)}>取消</Button>
        <Button variant="primary" type="submit" form="immersive-duration">{timerActive ? '更新时长' : '开始计时'}</Button>
      </>}
    >
      <form id="immersive-duration" className={s.form} onSubmit={submit}>
        <p className={s.label}>选择本次时长（分钟）</p>
        <div className={s.presets} role="group" aria-label="预设时长">
          {PRESETS.map((value) => {
            const selected = value === minutes && custom.trim() === '';
            return (
              <button
                key={value}
                type="button"
                className={selected ? s.presetActive : s.preset}
                aria-pressed={selected}
                onClick={() => { setMinutes(value); setCustom(''); setError(null); }}
              >{value} 分钟</button>
            );
          })}
        </div>
        <label className={s.label} htmlFor="immersive-custom-minutes">自定义分钟</label>
        <input
          id="immersive-custom-minutes"
          className={s.minutesInput}
          inputMode="numeric"
          value={custom}
          onChange={(event) => { setCustom(event.target.value.replace(/[^0-9]/g, '').slice(0, 3)); setError(null); }}
          placeholder={`${IMMERSIVE_MIN_MINUTES}–${IMMERSIVE_MAX_MINUTES}，例如 30`}
        />
        {timerActive && <p className={s.hint}>当前计时正在进行，修改时长会从此刻重新计算。</p>}
        {error && <p className={s.error} role="alert">{error}</p>}
      </form>
    </Modal>
  );
}
