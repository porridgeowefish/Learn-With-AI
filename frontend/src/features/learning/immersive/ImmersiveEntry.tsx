import { t } from '@/shared/lib/i18n';
import { useState, type FormEvent } from 'react';

import { Button } from '@/shared/primitive/Button';
import { Modal } from '@/shared/primitive/Modal';

import { DurationDialog } from './DurationDialog';
import type { ImmersiveController } from './useImmersive';
import s from './Immersive.module.css';

function toCode(value: string): string {
  return value.replace(/\s+/g, '').toUpperCase().slice(0, 6);
}

type EntryStep = 'closed' | 'secret' | 'duration';

export function ImmersiveEntry({ immersive }: { immersive: ImmersiveController }) {
  const [step, setStep] = useState<EntryStep>('closed');
  const [secret, setSecret] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [error, setError] = useState<string | null>(null);

  const begin = () => {
    if (immersive.hasSecret) {
      setStep('duration');
      return;
    }
    setSecret('');
    setConfirmation('');
    setError(null);
    setStep('secret');
  };

  const closeSecret = () => {
    setStep('closed');
    setError(null);
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const message = immersive.setup(secret, confirmation);
    if (message) {
      setError(message);
      return;
    }
    setError(null);
    setStep('duration');
  };

  return (
    <>
      <button type="button" className={s.entry} onClick={begin}>{t('沉浸式学习')}</button>
      <Modal
        open={step === 'secret'}
        onOpenChange={(open) => { if (!open) closeSecret(); }}
        title={t('设置沉浸式学习密码')}
        description={t('设置 6 位字母或数字的密码，可以全是数字，也可以全是字母。进入前还要设置本次时长，并按随机规则算出密文才能退出。')}
        footer={<>
          <Button variant="outline" onClick={closeSecret}>{t('取消')}</Button>
          <Button variant="primary" type="submit" form="immersive-setup">{t('下一步')}</Button>
        </>}
      >
        <form id="immersive-setup" className={s.form} onSubmit={submit}>
          <label className={s.label} htmlFor="immersive-secret">{t('密码（6 位字母或数字）')}</label>
          <input
            id="immersive-secret"
            className={s.codeInput}
            value={secret}
            onChange={(event) => setSecret(toCode(event.target.value))}
            maxLength={6}
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            placeholder={t('例如 A7B2K9 或 472819')}
          />
          <label className={s.label} htmlFor="immersive-confirm">{t('再输入一次')}</label>
          <input
            id="immersive-confirm"
            className={s.codeInput}
            value={confirmation}
            onChange={(event) => setConfirmation(toCode(event.target.value))}
            maxLength={6}
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            placeholder={t('再次输入同一密码')}
          />
          <p className={s.hint}>{t('密码只保存在本机，用于解锁页显示原文对照。它不是安全加密，只增加退出成本。')}</p>
          {error && <p className={s.error} role="alert">{error}</p>}
        </form>
      </Modal>
      <DurationDialog
        open={step === 'duration'}
        onOpenChange={(open) => { if (!open) setStep('closed'); }}
        title={t('设置本次学习时长')}
        description={t('开始后将全屏学习，到点自动退出。Windows 桌面版会置顶并覆盖任务栏，按 Ctrl+Shift+F 可还原窗口，计时继续。')}
        submitLabel={t('开始沉浸')}
        onConfirm={(minutes) => immersive.enter(minutes)}
      />
    </>
  );
}
