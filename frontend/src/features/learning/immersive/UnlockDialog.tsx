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
  const [confirmReset, setConfirmReset] = useState(false);
  const guide = immersive.guide;
  const secret = immersive.record?.secret ?? '';

  useEffect(() => {
    if (open) {
      setValue('');
      setError(null);
      setConfirmReset(false);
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
    <>
      <Modal
        open={open}
        onOpenChange={onOpenChange}
        title="解锁沉浸学习"
        description="按本轮规则算出 6 位密文，逐格填入才能退出。输入原密码不能解锁。"
        footer={<>
          <button type="button" className={s.resetLink} onClick={() => setConfirmReset(true)}>重置沉浸设置</button>
          <span className={s.footerSpacer} />
          <Button variant="outline" onClick={() => onOpenChange(false)}>取消</Button>
          <Button variant="primary" type="submit" form="immersive-unlock">解锁并退出</Button>
        </>}
      >
        <form id="immersive-unlock" className={s.unlockForm} onSubmit={(event) => { event.preventDefault(); submit(); }}>
          <div className={s.compareRow}>
            <span className={s.rowLabel}>原文</span>
            <div className={s.cells} role="group" aria-label="原文">
              {Array.from(secret).map((ch, index) => <span key={index} className={s.charCell}>{ch}</span>)}
            </div>
          </div>
          <div className={s.compareRow}>
            <span className={s.rowLabel}>密文</span>
            <CipherBoxes value={value} onChange={(next) => { setValue(next); setError(null); }} />
          </div>
          {error && <p className={s.error} role="alert">{error}</p>}
          <section className={s.guide} aria-label="本轮解密指南">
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
              <h3>算例（虚构密码 {guide.sample.secret}）</h3>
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
      <Modal
        open={confirmReset}
        onOpenChange={setConfirmReset}
        title="重置沉浸设置"
        description="会清空已设置的密码、本轮密文和计时，并退出沉浸学习。此操作无法撤销。"
        size="sm"
        footer={<>
          <Button variant="outline" onClick={() => setConfirmReset(false)}>取消</Button>
          <Button
            variant="danger"
            onClick={() => {
              setConfirmReset(false);
              onOpenChange(false);
              immersive.reset();
            }}
          >确认重置</Button>
        </>}
      >
        <p className={s.hint}>重置后，下次进入需要重新设置 6 位密码。</p>
      </Modal>
    </>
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
          aria-label={`密文第 ${index + 1} 位`}
        />
      ))}
    </div>
  );
}
