import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { readSource, type TreasureReward } from './api';
import s from './Treasures.module.css';
import { t, formatLocale } from '@/shared/lib/i18n';

export function TreasureSourceLink({ reward }: { reward: TreasureReward }) {
  const navigate = useNavigate();
  const [checking, setChecking] = useState(false);
  const source = useQuery({ queryKey: ['treasure-source', reward.id], queryFn: () => readSource(reward.id), staleTime: 0 });

  async function open() {
    setChecking(true);
    try {
      const result = await source.refetch();
      if (result.data?.available) navigate(result.data.url);
    } finally { setChecking(false); }
  }

  return <div className={s.source}>
    <small>{new Date(reward.createdAt).toLocaleDateString(formatLocale())} · {reward.kind === 'feynman' ? t('讲给教师听') : t('教师对话')}{reward.redeemed ? t(' · 已换额度') : ''}</small>
    <button type="button" disabled={checking || source.isLoading || source.data?.available === false} onClick={() => void open()}>
      {source.isError ? t('来源读取失败，点击重试') : source.data?.available === false ? t('原对话已不可用') : `${t(reward.projectTitle)} ↗`}
    </button>
    {source.data?.available === false && <small>{t('收藏记录仍为你保留')}</small>}
  </div>;
}
