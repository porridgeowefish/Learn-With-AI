import { useState, type FormEvent } from 'react';

import { Button } from '@/shared/primitive/Button';
import { Modal } from '@/shared/primitive/Modal';

import type { ImmersiveController } from './useImmersive';
import s from './Immersive.module.css';

function toCode(value: string): string {
  return value.replace(/\s+/g, '').toUpperCase().slice(0, 6);
}

export function ImmersiveEntry({ immersive }: { immersive: ImmersiveController }) {
  const [open, setOpen] = useState(false);
  const [secret, setSecret] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [error, setError] = useState<string | null>(null);

  const begin = () => {
    if (immersive.hasSecret) {
      immersive.enter();
      return;
    }
    setSecret('');
    setConfirmation('');
    setError(null);
    setOpen(true);
  };

  const changeOpen = (value: boolean) => {
    setOpen(value);
    if (!value) setError(null);
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const message = immersive.setup(secret, confirmation);
    if (message) {
      setError(message);
      return;
    }
    setOpen(false);
  };

  return (
    <>
      <button type="button" className={s.entry} onClick={begin}>沉浸式学习</button>
      <Modal
        open={open}
        onOpenChange={changeOpen}
        title="设置沉浸式学习密码"
        description="设置 6 位字母加数字的密码。以后每次进入都会随机抽取一套简单规则，算出密文才能退出。"
        footer={<>
          <Button variant="outline" onClick={() => changeOpen(false)}>取消</Button>
          <Button variant="primary" type="submit" form="immersive-setup">保存并进入</Button>
        </>}
      >
        <form id="immersive-setup" className={s.form} onSubmit={submit}>
          <label className={s.label} htmlFor="immersive-secret">密码（6 位，字母和数字都要有）</label>
          <input
            id="immersive-secret"
            className={s.codeInput}
            value={secret}
            onChange={(event) => setSecret(toCode(event.target.value))}
            maxLength={6}
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            placeholder="例如 A7B2K9"
          />
          <label className={s.label} htmlFor="immersive-confirm">再输入一次</label>
          <input
            id="immersive-confirm"
            className={s.codeInput}
            value={confirmation}
            onChange={(event) => setConfirmation(toCode(event.target.value))}
            maxLength={6}
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            placeholder="再次输入同一密码"
          />
          <p className={s.hint}>密码只保存在本机，用于解锁页显示原文对照。它不是安全加密，只增加退出成本。进入后可以设置本次学习时长。</p>
          {error && <p className={s.error} role="alert">{error}</p>}
        </form>
      </Modal>
    </>
  );
}
