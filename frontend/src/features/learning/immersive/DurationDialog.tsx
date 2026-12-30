import { useEffect, useId, useState, type FormEvent } from 'react';

import { Button } from '@/shared/primitive/Button';
import { Modal } from '@/shared/primitive/Modal';

import { IMMERSIVE_MAX_MINUTES, IMMERSIVE_MIN_MINUTES } from './useImmersive';
import s from './Immersive.module.css';

const PRESETS = [15, 25, 45, 60] as const;

export function DurationDialog({
  open,
  onOpenChange,
  title,
  description,
  submitLabel,
  activeNote,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  submitLabel: string;
  activeNote?: string;
  onConfirm: (minutes: number) => string | null;
}) {
  const formId = useId();
  const [minutes, setMinutes] = useState<number>(25);
  const [custom, setCustom] = useState('');
  const [error, setError] = useState<string | null>(null);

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
    const message = onConfirm(value);
    if (message) {
      setError(message);
      return;
    }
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
      title={title}
      description={description}
      footer={<>
        <Button variant="outline" onClick={() => onOpenChange(false)}>取消</Button>
        <Button variant="primary" type="submit" form={formId}>{submitLabel}</Button>
      </>}
    >
      <form id={formId} className={s.form} onSubmit={submit}>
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
        <label className={s.label} htmlFor={`${formId}-custom`}>自定义分钟</label>
        <input
          id={`${formId}-custom`}
          className={s.minutesInput}
          inputMode="numeric"
          value={custom}
          onChange={(event) => { setCustom(event.target.value.replace(/[^0-9]/g, '').slice(0, 3)); setError(null); }}
          placeholder={`${IMMERSIVE_MIN_MINUTES}–${IMMERSIVE_MAX_MINUTES}，例如 30`}
        />
        {activeNote && <p className={s.hint}>{activeNote}</p>}
        {error && <p className={s.error} role="alert">{error}</p>}
      </form>
    </Modal>
  );
}
