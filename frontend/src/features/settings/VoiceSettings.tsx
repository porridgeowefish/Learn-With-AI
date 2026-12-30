import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { t } from '@/shared/lib/i18n';

import { http } from '@/shared/client';
import { Button } from '@/shared/primitive/Button';
import s from './LearningSettings.module.css';

interface VoiceConfiguration {
  engine: 'system' | 'faster-whisper';
  python: string;
  model: string;
}

const voiceKey = ['local-speech-settings'];
const endpoint = '/api/settings/speech';

export function VoiceSettings() {
  const client = useQueryClient();
  const config = useQuery({ queryKey: voiceKey, queryFn: () => http.get<VoiceConfiguration>(endpoint) });
  const [draft, setDraft] = useState<VoiceConfiguration>();
  const save = useMutation({
    mutationFn: (value: VoiceConfiguration) => http.put<VoiceConfiguration>(endpoint, value),
    onSuccess: value => { client.setQueryData(voiceKey, value); setDraft(undefined); },
  });
  const value = draft ?? config.data;
  return <section className={s.card} aria-labelledby="voice-settings-title">
    <h2 className={s.title} id="voice-settings-title">{t('本机语音转写')}</h2>
    <p className={s.description}>{t('学习助手与教师共用此设置。录音和音频附件都在本机转写。')}</p>
    {config.isPending && <p role="status">{t('正在读取语音设置…')}</p>}
    {config.isError && <p role="alert" className={s.error}>{t(config.error.message)}</p>}
    {value && <form className={s.configuration} onSubmit={event => { event.preventDefault(); save.mutate(value); }}>
      <label className={s.field}>{t('语音引擎')}
        <select aria-label={t('语音引擎')} className={s.input} value={value.engine} disabled={save.isPending} onChange={event => {
          save.reset();
          setDraft({ ...value, engine: event.target.value as VoiceConfiguration['engine'] });
        }}>
          <option value="system">{t('系统语音识别')}</option>
          <option value="faster-whisper">Faster Whisper</option>
        </select>
      </label>
      {value.engine === 'faster-whisper' && <>
        <p className={s.hint}>{t('先准备已安装 Faster Whisper 的 Python，以及一个完整的本地模型目录。填写两项绝对路径，应用会先加载模型进行验证。')}</p>
        <label className={s.field}>{t('Python 可执行文件')}
          <input className={s.input} value={value.python} disabled={save.isPending} required spellCheck={false}
            onChange={event => { save.reset(); setDraft({ ...value, python: event.target.value }); }} />
        </label>
        <label className={s.field}>{t('本地模型目录')}
          <input className={s.input} value={value.model} disabled={save.isPending} required spellCheck={false}
            onChange={event => { save.reset(); setDraft({ ...value, model: event.target.value }); }} />
        </label>
        <div className={s.actions}>
          <a href="https://github.com/SYSTRAN/faster-whisper#installation" target="_blank" rel="noreferrer">{t('安装说明')}</a>
          <a href="https://huggingface.co/Systran/faster-whisper-small" target="_blank" rel="noreferrer">{t('多语言 small 模型')}</a>
        </div>
      </>}
      <div className={s.actions}>
        <Button type="submit" variant="primary" loading={save.isPending}>
          {value.engine === 'faster-whisper' ? t('验证并保存') : t('保存语音设置')}
        </Button>
        {save.isSuccess && <span role="status">{t('语音设置已保存')}</span>}
      </div>
      {save.isError && <p role="alert" className={s.error}>{t(save.error.message)}</p>}
    </form>}
  </section>;
}
