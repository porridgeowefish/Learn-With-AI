import { t } from '@/shared/lib/i18n';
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
  allowOriginal = false,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  submitLabel: string;
  activeNote?: string;
  allowOriginal?: boolean;
  onConfirm: (minutes: number, original?: string) => string | null;
}) {
  const formId = useId();
  const [minutes, setMinutes] = useState<number>(25);
  const [custom, setCustom] = useState('');
  const [original, setOriginal] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setMinutes(25);
      setCustom('');
      setOriginal('');
      setError(null);
    }
  }, [open]);

  const apply = () => {
    const value = custom.trim() === '' ? minutes : Number(custom.trim());
    if (!Number.isInteger(value) || value < IMMERSIVE_MIN_MINUTES || value > IMMERSIVE_MAX_MINUTES) {
      setError(t('请输入 {min}–{max} 之间的整数分钟。', { min: IMMERSIVE_MIN_MINUTES, max: IMMERSIVE_MAX_MINUTES }));
      return;
    }
    const message = onConfirm(value, allowOriginal && original.trim() ? original : undefined);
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
        <Button variant="outline" onClick={() => onOpenChange(false)}>{t('取消')}</Button>
        <Button variant="primary" type="submit" form={formId}>{submitLabel}</Button>
      </>}
    >
      <form id={formId} className={s.form} onSubmit={submit}>
        <p className={s.label}>{t('选择本次时长（分钟）')}</p>
        <div className={s.presets} role="group" aria-label={t('预设时长')}>
          {PRESETS.map((value) => {
            const selected = value === minutes && custom.trim() === '';
            return (
              <button
                key={value}
                type="button"
                className={selected ? s.presetActive : s.preset}
                aria-pressed={selected}
                onClick={() => { setMinutes(value); setCustom(''); setError(null); }}
              >{t('{value} 分钟', { value })}</button>
            );
          })}
        </div>
        <label className={s.label} htmlFor={`${formId}-custom`}>{t('自定义分钟')}</label>
        <input
          id={`${formId}-custom`}
          className={s.minutesInput}
          inputMode="numeric"
          value={custom}
          onChange={(event) => { setCustom(event.target.value.replace(/[^0-9]/g, '').slice(0, 3)); setError(null); }}
          placeholder={t('{min}–{max}，例如 30', { min: IMMERSIVE_MIN_MINUTES, max: IMMERSIVE_MAX_MINUTES })}
        />
        {allowOriginal && (
          <details className={s.optional} onToggle={event => {
            if (!event.currentTarget.open) { setOriginal(''); setError(null); }
          }}>
            <summary>{t('自定义原文')}</summary>
            <label className={s.label} htmlFor={`${formId}-original`}>{t('本次原文')}</label>
            <input id={`${formId}-original`} className={s.codeInput} value={original} maxLength={6}
              autoComplete="off" spellCheck={false} placeholder={t('留空则自动生成')}
              onChange={event => { setOriginal(event.target.value.toUpperCase()); setError(null); }} />
            <p className={s.hint}>{t('可填 6 位字母或数字。原文会显示在解锁指南里，请勿使用账号密码。')}</p>
          </details>
        )}
        {activeNote && <p className={s.hint}>{activeNote}</p>}
        {error && <p className={s.error} role="alert">{error}</p>}
      </form>
    </Modal>
  );
}
