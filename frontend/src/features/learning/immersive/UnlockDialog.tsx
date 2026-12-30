import { t } from '@/shared/lib/i18n';
import { useEffect, useRef, useState, type ClipboardEvent, type KeyboardEvent } from 'react';

import { Button } from '@/shared/primitive/Button';
import { Modal } from '@/shared/primitive/Modal';

import type { ImmersiveController } from './useImmersive';
import s from './Immersive.module.css';

const BOX_COUNT = 6;

export function UnlockDialog({
  open,
  onOpenChange,
  immersive,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  immersive: ImmersiveController;
}) {
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);
  const guide = immersive.guide;
  const secret = immersive.record?.secret ?? '';

  useEffect(() => {
    if (open) {
      setValue('');
      setError(null);
    }
  }, [open]);

  if (!guide) return null;

  const submit = () => {
    const message = immersive.unlock(value);
    if (message) {
      setError(message);
      return;
    }
    onOpenChange(false);
  };

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={t('解锁沉浸学习')}
      description={t('如需跳转，请先按本轮规则算出 6 位密文并解锁。按 Ctrl+Shift+F 仅还原窗口，计时继续。')}
      footer={<>
        <Button variant="outline" onClick={() => onOpenChange(false)}>{t('取消')}</Button>
        <Button variant="primary" type="submit" form="immersive-unlock">{t('解锁并退出')}</Button>
      </>}
    >
        <form id="immersive-unlock" className={s.unlockForm} onSubmit={(event) => { event.preventDefault(); submit(); }}>
          <div className={s.compareRow}>
            <span className={s.rowLabel}>{t('原文')}</span>
            <div className={s.cells} role="group" aria-label={t('原文')}>
              {Array.from(secret).map((ch, index) => <span key={index} className={s.charCell}>{ch}</span>)}
            </div>
          </div>
          <div className={s.compareRow}>
            <span className={s.rowLabel}>{t('密文')}</span>
            <CipherBoxes value={value} onChange={(next) => { setValue(next); setError(null); }} />
          </div>
          {error && <p className={s.error} role="alert">{error}</p>}
          <section className={s.guide} aria-label={t('本轮解密指南')}>
            <p className={s.guideIntro}>{guide.intro}</p>
            <div className={s.rule}>
              <h3>{guide.digit.title}</h3>
              <p>{guide.digit.text}</p>
            </div>
            <div className={s.rule}>
              <h3>{guide.letter.title}</h3>
              <p>{guide.letter.text}</p>
            </div>
            <div className={s.sample}>
              <h3>{t('算例（虚构密码 {secret}）', { secret: guide.sample.secret })}</h3>
              <p className={s.sampleTotal}>{guide.sample.secret} → {guide.sample.ciphertext}</p>
              <ol className={s.steps}>
                {guide.sample.steps.map((step) => (
                  <li key={step.index}>{step.input} → {step.output}：{step.note}</li>
                ))}
              </ol>
            </div>
          </section>
      </form>
    </Modal>
  );
}

function CipherBoxes({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const refs = useRef<Array<HTMLInputElement | null>>([]);
  const chars = Array.from({ length: BOX_COUNT }, (_, index) => {
    const ch = value[index];
    return ch && ch !== ' ' ? ch : '';
  });

  const setAt = (index: number, ch: string) => {
    const next = chars.slice();
    next[index] = ch || ' ';
    onChange(next.join(''));
  };

  const handleChange = (index: number, raw: string) => {
    const clean = raw.replace(/[^0-9a-zA-Z]/g, '').toUpperCase();
    const ch = clean.slice(-1);
    setAt(index, ch);
    if (ch && index < BOX_COUNT - 1) refs.current[index + 1]?.focus();
  };

  const handleKeyDown = (index: number, event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Backspace') {
      if (chars[index]) {
        event.preventDefault();
        setAt(index, '');
        return;
      }
      if (index > 0) {
        event.preventDefault();
        setAt(index - 1, '');
        refs.current[index - 1]?.focus();
      }
      return;
    }
    if (event.key === 'ArrowLeft' && index > 0) {
      event.preventDefault();
      refs.current[index - 1]?.focus();
    }
    if (event.key === 'ArrowRight' && index < BOX_COUNT - 1) {
      event.preventDefault();
      refs.current[index + 1]?.focus();
    }
  };

  const handlePaste = (index: number, event: ClipboardEvent<HTMLInputElement>) => {
    const clean = event.clipboardData.getData('text').replace(/[^0-9a-zA-Z]/g, '').toUpperCase().slice(0, BOX_COUNT - index);
    if (!clean) return;
    event.preventDefault();
    const next = chars.slice();
    Array.from(clean).forEach((ch, offset) => { next[index + offset] = ch; });
    onChange(next.join(''));
    refs.current[Math.min(BOX_COUNT - 1, index + clean.length)]?.focus();
  };

  return (
    <div className={s.cells}>
      {Array.from({ length: BOX_COUNT }, (_, index) => (
        <input
          key={index}
          ref={(element) => { refs.current[index] = element; }}
          className={s.charInput}
          value={chars[index]}
          onChange={(event) => handleChange(index, event.target.value)}
          onKeyDown={(event) => handleKeyDown(index, event)}
          onPaste={(event) => handlePaste(index, event)}
          onFocus={(event) => event.currentTarget.select()}
          maxLength={1}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          aria-label={t('密文第 {index} 位', { index: index + 1 })}
        />
      ))}
    </div>
  );
}
