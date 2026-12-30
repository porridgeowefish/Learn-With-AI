import { useState, type ReactNode } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ApiError } from '@/shared/client';
import { Button } from '@/shared/primitive/Button';
import { LearnWriting } from '@/shared/primitive/LearnWriting';
import { MarkdownView } from '@/shared/primitive/MarkdownView';
import { learningWorkspaceKeys, saveAnswerFeedback, saveComparisonVote, type ComparisonVote, type ConversationMessage } from '../api/learningWorkspace';
import { teacherMarkdown } from './LearningProgress';
import { annotateSourceCitations, SourceCitations } from './SourceCitations';
import s from './AnswerFeedback.module.css';
import { t } from '@/shared/lib/i18n';

type Feedback = NonNullable<ConversationMessage['feedback']>;

export function AnswerFeedback({ slug, message, children }: { slug: string; message: ConversationMessage; children?: ReactNode }) {
  const client = useQueryClient();
  const [saved, setSaved] = useState<Feedback>();
  const vote = useMutation({
    mutationFn: (value: Feedback) => saveAnswerFeedback(slug, message.id, value),
    onSuccess: (_, value) => {
      setSaved(value);
      void client.invalidateQueries({ queryKey: learningWorkspaceKeys.conversation(slug) });
    },
  });
  const value = saved ?? message.feedback;
  return <div className={s.feedback} role="group" aria-label={t('回复操作')}>
    <button type="button" aria-label={t('喜欢这个回答')} title={t('喜欢这个回答')} aria-pressed={value === 'up'}
      disabled={vote.isPending} onClick={() => vote.mutate('up')}><Thumb /></button>
    <button type="button" aria-label={t('不喜欢这个回答')} title={t('不喜欢这个回答')} aria-pressed={value === 'down'}
      disabled={vote.isPending} onClick={() => vote.mutate('down')}><Thumb down /></button>
    {children}
    {vote.isError ? <span role="alert">{t('反馈未保存，请重试。')}</span> : vote.data?.synced === false && value ?
      <span role="status">{t('已保存在本机，尚未同步 ')}<Button variant="ghost" size="sm" disabled={vote.isPending} onClick={() => vote.mutate(value)}>{t('重试同步')}</Button></span>
      : value && <span role="status">{t('感谢您的反馈')}</span>}
  </div>;
}

function Thumb({ down = false }: { down?: boolean }) {
  return <svg aria-hidden="true" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor"
    strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className={down ? s.down : undefined}>
    <path d="M7 10v10H3V10zm0 0 5-7a2 2 0 0 1 2 2l-1 5h5a2 2 0 0 1 2 2l-1.4 6.5A2 2 0 0 1 16.7 20H7" />
  </svg>;
}

export function AnswerComparison({ slug, message, streaming, sourceNames }: {
  slug: string; message: ConversationMessage & { comparison: NonNullable<ConversationMessage['comparison']> }; streaming: boolean; sourceNames: Map<string, string>;
}) {
  const comparison = message.comparison;
  const [choice, setChoice] = useState<ComparisonVote>();
  const client = useQueryClient();
  const vote = useMutation({
    mutationFn: (value: ComparisonVote | 'skipped') => saveComparisonVote(slug, message.id, value),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: learningWorkspaceKeys.conversation(slug) });
    },
  });
  const identityUnavailable = vote.error instanceof ApiError && vote.error.status === 410;
  return <section className={s.comparison} aria-label={t('比较两个回答')} aria-busy={streaming}>
    <header className={s.heading}><strong>{t('哪一个回答更好？')}</strong><span>{t('本次对比不消耗积分')}</span></header>
    <div className={s.answers}>
      {(['a', 'b'] as const).map((arm) => {
        const citations = (arm === 'a' ? comparison.sourceCitationsA : comparison.sourceCitationsB) ?? [];
        const text = annotateSourceCitations(teacherMarkdown(comparison[arm]), citations);
        return <div key={arm} className={s.answer} data-selected={choice === arm || undefined}>
          <div className={s.answerTitle}>{t('回答 ')}{arm.toUpperCase()}</div>
          {text.trim() ? <MarkdownView source={text} streaming={streaming} highlightCode /> : streaming &&
            <div className={s.waiting} role="status" aria-label={t('回答 {p0} 正在思考', { p0: arm.toUpperCase() })}>
              <LearnWriting /><span aria-hidden="true">{t('思考中')}</span>
            </div>}
          {!streaming && <SourceCitations citations={citations} sourceNames={sourceNames} />}
          {!streaming && <Button variant="outline" size="sm" aria-pressed={choice === arm}
            disabled={vote.isPending} onClick={() => setChoice(arm)}>{t('选择 ')}{arm.toUpperCase()}</Button>}
        </div>;
      })}
    </div>
    {!streaming && <div className={s.choices}>
      <Button variant="ghost" size="sm" aria-pressed={choice === 'tie'} disabled={vote.isPending} onClick={() => setChoice('tie')}>{t('一样好')}</Button>
      <Button variant="primary" size="sm" loading={vote.isPending} disabled={!choice} onClick={() => choice && vote.mutate(choice)}>{t('提交选择')}</Button>
    </div>}
    {identityUnavailable ? <div className={s.choices}>
      <span role="alert">{t('原参与身份已失效。')}</span>
      <Button variant="outline" size="sm" onClick={() => vote.mutate('skipped')}>{t('保留 A 并继续')}</Button>
    </div> : vote.isError && <p role="alert">{t('选择未保存，请重试。')}</p>}
  </section>;
}
