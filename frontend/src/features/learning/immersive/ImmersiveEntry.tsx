import { useState } from 'react';
import { t } from '@/shared/lib/i18n';
import { DurationDialog } from './DurationDialog';
import type { ImmersiveController } from './useImmersive';
import s from './Immersive.module.css';

export function ImmersiveEntry({ immersive }: { immersive: ImmersiveController }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={s.entry} onClick={() => setOpen(true)}>{t('沉浸式学习')}</button>
      <DurationDialog
        open={open}
        onOpenChange={setOpen}
        title={t('设置本次学习时长')}
        description={t('开始后将全屏学习，本轮时长无法修改。系统会随机生成 6 位字母和数字混合的原文，解锁时可查看，无需背诵。倒计时结束后自动退出，提前退出需要输入本轮密文。')}
        submitLabel={t('开始沉浸')}
        activeNote={t('每学习 25 分钟，会提醒你休息 5 分钟。你可以继续学习，倒计时照常进行。')}
        allowOriginal
        onConfirm={immersive.enter}
      />
    </>
  );
}
