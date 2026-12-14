import { DraftEditor } from './PlanEditor';
import { useReviewInvitation } from './invitation';
import { useStore } from 'zustand';
import { threadFor, type Message } from './thread';
import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Icon } from '@/shared/primitive/Icon';
import { managedProviderPrefix, readCloudStatus } from '@/features/cloud-account';
import { useAskAiSettings } from '@/features/settings';
import { ChatComposerFrame, ChatMediaInput, ChatMicrophone, ChatSendButton, useChatMedia, TeacherMessage, TeacherModelPicker, chatStyles, type ConversationMessage } from '@/features/learning';
import { ApiError } from '@/shared/client';
import { useHealth } from '@/app/api/health';
import { qk } from '@/shared/queryKeys';
import { useFolders } from '@/features/projects';
import {
  assistantTurn, calendarKey, confirmCourse, readAssistantSettlements, uploadStudyAttachment,
  type AssistantCreditUsage, type ReviewProgress,
} from './api';
import s from './LearningAssistant.module.css';

const STORAGE_PREFIX = 'lwa.study-assistant.v2:';
const confirmation = /^(?:(?:好(?:的)?|没问题)[，,、 ]*)?(?:(?:我)?确认(?:这个|这份|该)?(?:学习)?(?:计划|方案)?|同意(?:这个|这份)?(?:计划|方案)?|(?:就)?按(?:照)?(?:这个|这份)?(?:计划|方案)?(?:来|安排|执行)|可以[，,、 ]*(?:创建|开始)(?:学习主题|课程)?|就这么定了)\s*[。！!]?$/;
const noSourceNames = new Map<string, string>();
const openReasoning = () => undefined;
const waitingMessage: ConversationMessage = { id: 'assistant-loading', role: 'teacher', status: 'completed', blocks: [], createdAt: '' };
const mediaTransport = { upload: uploadStudyAttachment, transcribeURL: "/api/learning-assistant/transcribe" };
const starters = ['我想学博弈论', '帮我安排一门课的学习计划', '我之前学过什么？'];

function toConversationMessage(item: Message): ConversationMessage {
  return {
    id: item.id, role: item.role === 'user' ? 'learner' : 'teacher',
    status: item.failureCode ? 'failed' : 'completed', failureCode: item.failureCode,
    blocks: item.content ? [{ id: item.id, type: 'markdown', source: item.content }] : [],
    createdAt: '', creditUsage: item.creditUsage,
  };
}

function notesForFolder(title: string) {
  return [
    '请帮我为目录「' + title + '」梳理学习目标，并在目标明确后制定学习计划。',
    '我想学会：',
    '我已经掌握：',
    '学习周期或截止日：',
    '每周可学的日子、每次可用时长：',
    '参考资料：',
  ].join('\n');
}

const message = (role: Message['role'], content: string): Message => ({ id: crypto.randomUUID(), role, content });

export function LearningAssistant() {
  const health = useHealth();
  const workspace = health.data?.workspace;
  const [search] = useSearchParams();
  const folderId = search.get('folder') || undefined;
  const folders = useFolders();
  if (health.isPending || (folderId && folders.isPending)) return <div className={chatStyles.loading} role="status">正在准备对话…</div>;
  const folder = folders.data?.folders.find(item => item.id === folderId);
  if (folderId && !folder) return <div className={chatStyles.loading} role="alert">找不到要规划的目录。<Link to="/">返回学习助手</Link></div>;
  if (!workspace) return <div role="alert">工作区暂时不可用。<button onClick={() => void health.refetch()}>重试</button></div>;
  const storageKey = STORAGE_PREFIX + workspace + (folderId ? ':folder:' + folderId : '');
  return <StudyChat key={storageKey} storageKey={storageKey} folderId={folderId} folderName={folder?.name} />;
}

function StudyChat({ storageKey, folderId, folderName }: { storageKey: string; folderId?: string; folderName?: string }) {
  const client = useQueryClient();
  const { store, setMessages, setInput, uploads } = threadFor(client, storageKey, folderName ? notesForFolder(folderName) : '');
  const { messages, input, activeReview, waiting, error, retry } = useStore(store);
  const media = useChatMedia(folderId ?? 'learning-assistant', mediaTransport, uploads);
  const voiceBusy = useRef(false);
  const voiceVersion = useRef(0);
  const textbox = useRef<HTMLTextAreaElement>(null);
  const attachments = media.attachments;
  const viewport = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  const [search, setSearch] = useSearchParams();
  const { reviews, due, dismiss } = useReviewInvitation();

  const cloud = useQuery({ queryKey: ['cloud-account'], queryFn: readCloudStatus, retry: false });
  const settings = useAskAiSettings();
  const [selection, setSelection] = useState(() => {
    try { return storageKey ? localStorage.getItem(storageKey + ':model') ?? '' : ''; }
    catch { return ''; }
  });
  const providers = (settings.data?.providers ?? []).filter(provider => provider.id && provider.model && (provider.kind === 'siwc' || provider.baseURL));
  const defaultLocal = settings.data?.bindings?.teacher?.providerId || settings.data?.default;
  const selectedCloud = cloud.data?.signedIn && cloud.data.selectedModel ? managedProviderPrefix + cloud.data.selectedModel : '';
  const providerId = (selection.startsWith(managedProviderPrefix) || providers.some(provider => provider.id === selection) ? selection : '') ||
    selectedCloud || providers.find(provider => provider.id === defaultLocal)?.id || providers[0]?.id || '';
  const selectedProvider = useRef(providerId);
  selectedProvider.current = providerId;
  const pendingRequests = [...new Set(messages.flatMap(item => item.creditUsage?.pendingRequests ?? []))];
  const settlements = useQuery({
    queryKey: ['assistant-settlements', storageKey, pendingRequests],
    queryFn: () => readAssistantSettlements(pendingRequests),
    enabled: !!cloud.data?.signedIn && pendingRequests.length > 0,
    refetchInterval: 30_000, retry: false,
  });
  useEffect(() => {
    if (!settlements.data || !Object.keys(settlements.data).length) return;
    const settled = settlements.data;
    setMessages(previous => previous.map(item => {
      const credit = item.creditUsage;
      if (!credit?.pendingRequests?.some(id => id in settled)) return item;
      const pendingRequests = credit.pendingRequests.filter(id => !(id in settled));
      const units = credit.pendingRequests.reduce((total, id) => total + (settled[id] ?? 0), credit.units);
      return { ...item, creditUsage: { units, pendingRequests, pending: pendingRequests.length > 0 } };
    }));
    void client.invalidateQueries({ queryKey: ['cloud-account'] });
  }, [settlements.data, client, setMessages]);
  const lastReply = [...messages].reverse().find(item => item.role === 'assistant' && !item.reminder && !item.reviewId && !item.failed);
  const [editingPlan, setEditingPlan] = useState(false);
  const proposal = !activeReview && lastReply?.proposal && !messages.some(item => item.id === lastReply.id + ':created') ? lastReply : undefined;

  useEffect(() => () => { voiceVersion.current++; }, []);
  useEffect(() => {
    if (viewport.current && follow.current) viewport.current.scrollTop = viewport.current.scrollHeight;
  }, [messages, waiting, storageKey]);

  const selected = search.get('review');
  const suggested = !folderId && (reviews?.find(item => item.id === selected) ?? due);
  const clearSelection = () => {
    if (selected) setSearch(previous => {
      const next = new URLSearchParams(previous);
      next.delete('review');
      return next;
    }, { replace: true });
  };
  useEffect(() => {
    if (activeReview && reviews && !waiting && !reviews.some(item => item.id === activeReview.reviewId)) {
      store.setState({ activeReview: undefined });
    }
  }, [activeReview, reviews, waiting, store]);

  async function run(kind: 'reply' | 'course', work: (signal: AbortSignal) => Promise<void>) {
    if (store.getState().waiting) return;
    const controller = new AbortController();
    store.setState({ waiting: kind, error: '', retry: undefined });
    try {
      await work(controller.signal);
    } catch (problem) {
      if (!controller.signal.aborted) {
        const detail = problem instanceof Error ? problem.message : '暂时无法继续，请重试。';
        if (kind === 'reply') {
          const failure = problem instanceof ApiError && problem.body && typeof problem.body === 'object'
            ? problem.body as { failureCode?: string; creditUsage?: AssistantCreditUsage } : undefined;
          setMessages(previous => [...previous, {
            ...message('assistant', ''), failed: true, failureCode: failure?.failureCode,
            errorDetails: failure?.failureCode ? undefined : detail, creditUsage: failure?.creditUsage,
          }]);
          if (failure?.creditUsage || failure?.failureCode === 'insufficient_credits') {
            void client.invalidateQueries({ queryKey: ['cloud-account'] });
          }
        } else {
          store.setState({ error: detail });
        }
        store.setState({ retry: () => void run(kind, work) });
      }
    } finally {
      store.setState({ waiting: undefined });
    }
  }

  const create = (item: Message) => {
    const course = item.proposal;
    if (!course) return;
    void run('course', async signal => {
      const created = await confirmCourse(course, item.id, folderId, signal);
      setMessages(previous => previous.some(entry => entry.id === item.id + ':created') ? previous : [
        ...previous, { id: item.id + ':created', role: 'assistant', created,
          content: folderId
            ? '已在「' + folderName + '」目录中创建「' + created.title + '」，并将 ' + created.planned + ' 个学习单元排进学习日历。'
            : '「' + created.title + '」已经加入学习库。我把 ' + created.planned + ' 个单元排进了学习日历，你可以从目录进入课堂。' },
      ]);
      void client.invalidateQueries({ queryKey: qk.projects.all() });
      void client.invalidateQueries({ queryKey: qk.folders.all() });
      void client.invalidateQueries({ queryKey: calendarKey });
    });
  };

  const send = (text = input, review: ReviewProgress | undefined = activeReview, voiceReady = false) => {
    const content = text.trim();
    if ((!content && !attachments.length) || store.getState().waiting || (!voiceReady && (media.pending || media.hasRecording || voiceBusy.current)) || cloud.isPending || settings.isPending) return;
    follow.current = true;
    if (review) store.setState({ activeReview: review });
    const user = { ...message('user', content || '请参考我发来的资料，和我讨论怎样安排学习。'),
      attachmentNames: attachments.map(file => file.partial
        ? file.name + (file.unread?.length ? '（未识别的页：' + file.unread.join('、') + '）' : '（部分识别）')
        : file.name),
      studyAttachments: attachments.map(({ name, text, documentId }) => ({ name, text, documentId })),
    };
    const history = [...store.getState().messages, user];
    setMessages(history);
    setInput('');
    if (proposal && !review && !attachments.length && confirmation.test(content)) {
      create(proposal);
      return;
    }
    const contextAttachments = history.flatMap(item => item.studyAttachments ?? []);
    media.clear();
    void run('reply', async signal => {
      const result = await assistantTurn(history.filter(item => !item.failed && !item.reminder), contextAttachments, folderId, review, selectedProvider.current, signal);
      setMessages(previous => [...previous, {
        ...message('assistant', result.reply), reviewId: review?.reviewId, links: result.links, proposal: result.course, creditUsage: result.creditUsage,
      }]);
      if (result.creditUsage) void client.invalidateQueries({ queryKey: ['cloud-account'] });
      if (result.completedReview) {
        store.setState({ activeReview: undefined });
        await client.invalidateQueries({ queryKey: calendarKey });
      } else if (review) {
        store.setState({ activeReview: { ...review,
          reviewStage: result.recallPassed || review.reviewStage === "output" ? "output" : "recall",
          assisted: review.assisted || result.needsPractice || (review.reviewStage === "recall" && !result.recallPassed),
        } });
      }
    });
  };

  const finishVoice = async (direct: boolean) => {
    if (voiceBusy.current || (direct && waiting)) return;
    voiceBusy.current = true;
    const version = ++voiceVersion.current;
    try {
      const text = await media.stopRecording();
      if (text === undefined || version !== voiceVersion.current) return;
      if (direct) {
        const draft = [textbox.current?.value.trimEnd(), text.trim()].filter(Boolean).join('\n');
        setInput(draft);
        send(draft, activeReview, true);
      } else {
        setInput(previous => [previous.trimEnd(), text.trim()].filter(Boolean).join('\n'));
        textbox.current?.focus();
      }
    } finally {
      if (version === voiceVersion.current) voiceBusy.current = false;
    }
  };

  return <div className={chatStyles.teacher} data-tour="welcome"><div className={chatStyles.conversationPane}>
    <div className={chatStyles.transcript} ref={viewport} aria-busy={waiting === 'reply'} onScroll={event => {
      const element = event.currentTarget;
      follow.current = element.scrollHeight - element.scrollTop - element.clientHeight < 160;
    }}>
      <div className={chatStyles.transcriptContent}>
        {messages.length === 0 ? <section className={s.welcome}>
          <div className={s.emblem}><Icon name="book" size={29} /></div>
          <h1>{folderName ? "规划「" + folderName + "」" : "学习助手"}</h1>
          <p>{folderId ? '告诉我你想学什么、有多少时间。参考资料栏可以填「无」；有资料时，可拖入对话框，我会结合资料帮你确定学习目标。'
            : '告诉我你想学什么。我们可以一起拆解课程、制定计划，再把每个学习单元排进日历。'}</p>
          {!folderId && <div className={s.starters}>{starters.map(text => <button type="button" key={text}
            disabled={cloud.isPending || settings.isPending} onClick={() => send(text)}>
            <Icon name="zap" size={15} />{text}<span aria-hidden="true">→</span>
          </button>)}</div>}
        </section> : <div role="log" aria-label="学习助手对话" aria-live="off">
          {messages.map(item => <TeacherMessage key={item.id} slug="" message={toConversationMessage(item)} speaker="学习助手"
            sourceNames={noSourceNames} reasoningOpen={false} setReasoningOpen={openReasoning} feedback={false} notice={item.errorDetails}>
              {!!item.attachmentNames?.length && <small className={s.attachmentNames}>{item.attachmentNames.join('、')}</small>}
              {item.links?.map(link => <div key={link.url} className={s.evidence}>
                <Link to={link.url}>{link.title}</Link>{link.quote && <blockquote>{link.quote}</blockquote>}
              </div>)}
              {item.proposal && <section className={s.proposal} aria-label="课程方案">
                <h2>{item.proposal.title}</h2>
                <ol>{item.proposal.units.map(unit => <li key={unit.title}>
                  <time dateTime={unit.date}>{unit.date.slice(5).replace('-', '月')}日</time>
                  <div><strong>{unit.title}</strong><p>{unit.goal}</p>{!!unit.steps?.length && <ul>{unit.steps.map(step => <li key={step}>{step}</li>)}</ul>}<p>复习任务：{unit.reviewTask}</p></div>
                </li>)}</ol>
                {proposal?.id === item.id && <button type="button" className={s.secondary} disabled={!!waiting} onClick={() => setEditingPlan(true)}>调整安排</button>}
                {editingPlan && proposal?.id === item.id && <DraftEditor course={item.proposal} close={() => setEditingPlan(false)}
                  change={course => setMessages(previous => previous.map(entry => entry.id === item.id ? { ...entry, proposal: course } : entry))} />}
                {proposal?.id === item.id && <button className={s.primary} type="button" disabled={!!waiting} onClick={() => create(item)}>{folderId ? "确认并创建到目录" : "确认并创建学习主题"}</button>}
              </section>}
              {item.created && <div className={s.links}>
                <Link to={"/project/" + item.created.slug}>打开课程目录 <span aria-hidden="true">↗</span></Link>
                <Link to="/learning-calendar">查看学习日历 <span aria-hidden="true">↗</span></Link>
              </div>}
          </TeacherMessage>)}
          {waiting === 'reply' && <TeacherMessage slug="" message={waitingMessage} speaker="学习助手" streaming feedback={false}
            sourceNames={noSourceNames} reasoningOpen={false} setReasoningOpen={openReasoning} />}
        </div>}
        {waiting === 'course' && <div role="status" className={chatStyles.loading}>正在保存课程和日历…</div>}
      </div>
    </div>
    <div className={chatStyles.composerDock}>
      {activeReview ? <div className={s.review} role="status">
        <span>{reviews?.find(item => item.id === activeReview.reviewId)?.title} · {activeReview.reviewStage === 'output' ? '用自己的话解释或应用' : '快速回忆'}</span>
        <button className={s.secondary} disabled={!!waiting} onClick={() => {
          store.setState({ activeReview: undefined, retry: undefined });
          dismiss();
        }}>退出复习</button>
      </div> : suggested && !waiting && !retry && <aside className={s.review} aria-label="学习助手复习邀请">
        <span><strong>一起复习「{suggested.title}」吧</strong>
          <small>{suggested.course && suggested.course + ' · '}先做一道小题，再用自己的话讲一讲。</small>
        </span>
        <button className={s.primary} disabled={!!input.trim() || !!attachments.length || media.pending || media.hasRecording || cloud.isPending || settings.isPending}
          title={input.trim() || attachments.length ? '请先处理当前草稿和附件' : undefined}
          onClick={() => {
            clearSelection();
            send('现在来复习「' + suggested.title + '」。', { reviewId: suggested.id, reviewStage: 'start' });
          }}>现在复习</button>
        <button className={s.secondary} onClick={() => { clearSelection(); dismiss(); }}>今天不再提醒</button>
      </aside>}
      {error && <div className={chatStyles.error} role="alert">{error}</div>}
      {retry && <div className={chatStyles.failureActions}><button type="button" onClick={retry}>重试</button></div>}
      <ChatComposerFrame tour="assistant-composer" input={input} onInput={setInput} textareaRef={textbox}
        onSend={() => { if (media.hasRecording) void finishVoice(true); else send(); }}
        onDrop={media.onDrop} onPaste={media.onPaste}
        label="给学习助手发消息" placeholder="今天想学点什么？">
        <ChatMediaInput media={media} sourceTitle="资料正文已保存，学习助手会参考附件内容">
          <TeacherModelPicker label="选择学习助手模型" status={cloud.data} selected={providerId}
            localModels={providers.map(provider => ({ id: provider.id, label: provider.name ? `${provider.name} · ${provider.model}` : provider.model }))}
            onSelect={id => {
              setSelection(id);
              try { if (storageKey) localStorage.setItem(storageKey + ':model', id); }
              catch { /* Keep this selection for the current visit. */ }
            }} />
          <ChatMicrophone media={media} onStop={() => void finishVoice(false)} />
          <ChatSendButton label={media.hasRecording ? '转写并发送' : '发送'}
            disabled={!!waiting || media.pending || cloud.isPending || settings.isPending || (!input.trim() && !attachments.length && !media.hasRecording)} />
        </ChatMediaInput>
        {(media.hasRecording || media.voicePending) && <div className={chatStyles.voiceStatus}>
          <span>{media.recording ? '录音中 · 停止转写可编辑，也可直接发送' : media.voicePending ? '正在完成转写…' : '录音已停止，可重试转写'}</span>
          <button type="button" onClick={() => { voiceVersion.current++; voiceBusy.current = false; media.cancelRecording(); }}>取消录音</button>
        </div>}
      </ChatComposerFrame>
    </div>
  </div></div>;
}
