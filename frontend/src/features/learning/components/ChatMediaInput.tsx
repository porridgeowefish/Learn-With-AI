import { createStore, useStore } from 'zustand';
import { useEffect, useRef, useState, type ClipboardEvent, type DragEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { learningWorkspaceKeys, MAX_SOURCE_FILE_BYTES } from '../api/learningWorkspace';
import { UploadIcon, MicrophoneIcon, StopIcon } from '@/shared/primitive/Icons';
import type { ReactNode } from 'react';
import { audioFileToWave } from './chatAudio';
import s from './ChatMediaInput.module.css';
import { useVoiceInput } from './useVoiceInput';
import { t } from '@/shared/lib/i18n';

export interface ChatAttachment {
  attachmentId: string;
  kind: 'image' | 'audio' | 'source';
  name: string;
  status: 'ready' | 'empty';
  text: string;
  documentId?: string;
  units?: number;
  unread?: number[];
  partial?: boolean;
}
export const chatAttachmentURL = (slug: string, id: string) => `/api/projects/${encodeURIComponent(slug)}/conversation/attachments/${encodeURIComponent(id)}/file`;

type ChatMediaTransport = {
  upload: (file: File, signal: AbortSignal) => Promise<ChatAttachment>;
  transcribeURL: string;
};

export function createUploadSession() {
  return {
    store: createStore(() => ({ attachments: [] as ChatAttachment[], pending: false, error: '' })),
    count: { current: 0 },
    failedUpload: { current: null as { files: File[]; language: string } | null },
    uploadController: { current: null as AbortController | null },
    generation: { current: 0 },
  };
}

export function useChatMedia(slug: string, transport?: ChatMediaTransport, session?: ReturnType<typeof createUploadSession>) {
  const queryClient = useQueryClient();
  const voice = useVoiceInput(slug, transport?.transcribeURL);
  const [local] = useState(createUploadSession);
  const { store, count, failedUpload, uploadController, generation } = session ?? local;
  const { attachments, pending, error } = useStore(store);
  const language = 'auto';
  const setAttachments = (update: ChatAttachment[] | ((items: ChatAttachment[]) => ChatAttachment[])) =>
    store.setState(state => ({ attachments: typeof update === 'function' ? update(state.attachments) : update }));
  const setPending = (value: boolean) => store.setState({ pending: value });
  const setError = (value: string) => store.setState({ error: value });
  useEffect(() => {
    if (session) return;
    store.setState({ attachments: [], pending: false, error: '' });
    count.current = 0; failedUpload.current = null;
    return () => { generation.current++; uploadController.current?.abort(); uploadController.current = null; };
  }, [slug, session, store, count, failedUpload, generation, uploadController]);

  const addFiles = async (files: File[], selectedLanguage = language) => {
    if (uploadController.current || voice.hasRecording || voice.pending) return;
    if (!transport && count.current + files.length > 4) { setError(t('每条消息最多4个附件')); return; }
    const token = generation.current;
    const controller = new AbortController(); uploadController.current = controller;
    let nextFile = 0;
    failedUpload.current = null;
    setPending(true); setError('');
    try {
      for (const original of files) {
        const isDocument = /\.(pdf|md|markdown|txt|pptx|ppt|docx|xlsx|csv|tsv)$/i.test(original.name);
        if (isDocument && original.size > MAX_SOURCE_FILE_BYTES) throw new Error(t('文档不得超过100MiB'));
        if (isDocument && !transport) {
          const body = new FormData(); body.set('operationId', crypto.randomUUID()); body.set('displayName', original.name); body.set('file', original);
          const response = await fetch(`/api/projects/${encodeURIComponent(slug)}/sources`, { method: 'POST', body, signal: controller.signal });
          const data = await response.json();
          if (!response.ok) throw new Error(typeof data.error === 'string' ? data.error : t('附件上传失败，请重试'));
          if (token !== generation.current) return;
          count.current++; nextFile++;
          setAttachments(current => [...current, { attachmentId: data.source.sourceId, kind: 'source', name: original.name, status: 'ready', text: '' }]);
          void queryClient.invalidateQueries({ queryKey: learningWorkspaceKeys.sources(slug) });
          continue;
        }
        if (!isDocument && original.size > 20 * 1024 * 1024) throw new Error(t('附件不得超过20MiB'));
        const isAudio = original.type.startsWith('audio/') || /\.(wav|mp3|m4a|ogg|webm|flac)$/i.test(original.name);
        const file = isAudio ? await audioFileToWave(original) : original;
        if (token !== generation.current || controller.signal.aborted) return;
        if (transport) {
          const attachment = await transport.upload(file, controller.signal);
          if (token !== generation.current) return;
          count.current++; nextFile++; setAttachments(current => [...current, attachment]);
          continue;
        }
        const body = new FormData(); body.append('file', file); body.append('language', isAudio ? selectedLanguage : 'zh-CN');
        const response = await fetch(`/api/projects/${encodeURIComponent(slug)}/conversation/attachments`, { method: 'POST', body, signal: controller.signal });
        const data = await response.json();
        if (!response.ok) throw new Error(typeof data.error === 'string' ? data.error : t('附件解析失败，请重试'));
        if (token !== generation.current) return;
        count.current++; nextFile++; setAttachments(current => [...current, data as ChatAttachment]);
      }
    } catch (cause) { if (token === generation.current && !controller.signal.aborted) { failedUpload.current = { files: files.slice(nextFile), language: selectedLanguage }; setError((cause as Error).message || t('附件解析失败')); } }
    finally { if (uploadController.current === controller) { uploadController.current = null; setPending(false); } }
  };

  return {
    attachments, pending: pending || voice.pending, recording: voice.recording, hasRecording: voice.hasRecording,
    voicePending: voice.pending, seconds: voice.seconds, error: error || voice.error, addFiles,
    startRecording: () => { if (uploadController.current) return Promise.resolve(); setError(''); return voice.startRecording(); },
    stopRecording: voice.stopRecording, cancelRecording: voice.cancelRecording,
    canRetry: Boolean(failedUpload.current),
    retryUpload: () => { const failed = failedUpload.current; if (failed) void addFiles(failed.files, failed.language); },
    clear: () => { count.current = 0; setAttachments([]); },
    restore: (items: ChatAttachment[]) => {
      setAttachments(current => {
        const unique = [...new Map([...items, ...current].map(item => [item.attachmentId, item])).values()];
        const next = transport ? unique : unique.slice(0, 4);
        count.current = next.length;
        return next;
      });
    },
    remove: (id: string) => { count.current = Math.max(0, count.current - 1); setAttachments(current => current.filter(a => a.attachmentId !== id)); },
    onDrop: (event: DragEvent) => { if (event.dataTransfer.files.length) { event.preventDefault(); void addFiles(Array.from(event.dataTransfer.files)); } },
    onPaste: (event: ClipboardEvent) => { const files = Array.from(event.clipboardData.files).filter(file => file.type.startsWith('image/')); if (files.length) { event.preventDefault(); void addFiles(files); } },
  };
}

type ChatMediaControls = Pick<ReturnType<typeof useChatMedia>, 'pending' | 'error' | 'remove'> & {
  attachments: Array<Pick<ChatAttachment, 'attachmentId' | 'kind' | 'name' | 'partial' | 'unread'>>;
  addFiles: (files: File[]) => void;
  canRetry?: boolean;
  retryUpload?: () => void;
  voicePending?: boolean;
  hasRecording?: boolean;
};

export function ChatMediaInput({ media, children, leadingActions, accept, label = t('上传图片、音频或附件'), sourceTitle = t('已上传，教师可按需查阅；解析进度见附件页') }: {
  media: ChatMediaControls; children?: ReactNode; leadingActions?: ReactNode; accept?: string; label?: string; sourceTitle?: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  return <div className={s.root}>
    {media.attachments.length > 0 && <div className={s.attachments}>{media.attachments.map(a => <div className={s.chip} key={a.attachmentId}>
      <span title={a.partial ? (a.unread?.length ? t('未识别的页：') + a.unread.join('、') : t('资料含未识别内容')) : a.kind === 'source' ? sourceTitle : a.name}>{a.name}{a.partial && t('（部分识别）')}</span><button type="button" aria-label={t('移除 {p0}', { p0: a.name })} onClick={() => media.remove(a.attachmentId)}>×</button>
    </div>)}</div>}
    <div className={s.controls}>
      <input ref={input} hidden type="file" multiple accept={accept ?? "image/png,image/jpeg,image/gif,audio/*,.pdf,.md,.markdown,.txt,.pptx,.ppt,.docx,.xlsx,.csv,.tsv"} aria-label={t('上传附件')} onChange={event => { void media.addFiles(Array.from(event.target.files ?? [])); event.target.value = ''; }} />
      <button type="button" className={s.upload} aria-label={label} title={label} disabled={media.pending || media.hasRecording} onClick={() => input.current?.click()}><UploadIcon size={21} /></button>
      {leadingActions}
      {media.pending && <span role="status" className={s.status}>{media.voicePending ? t('正在转写…') : t('正在处理附件…')}</span>}
      <div className={s.actions}>
        {children}
      </div>
    </div>
    {media.error && <div><p role="alert" className={s.error}>{media.error}</p>{media.canRetry && <button type="button" disabled={media.pending} onClick={media.retryUpload}>{t('重试解析')}</button>}</div>}
  </div>;
}

export function ChatMicrophone({ media, onStop }: { media: ReturnType<typeof useChatMedia>; onStop?: () => void }) {
  const label = media.hasRecording ? media.recording ? t('停止转写') : t('重试转写') : t('开始录音');
  const minutes = Math.floor(media.seconds / 60);
  const duration = `${minutes}:${String(media.seconds % 60).padStart(2, '0')}`;
  return <button type="button" className={s.microphone} data-recording={media.recording || undefined} aria-label={label} title={label} disabled={media.pending} onClick={() => void (media.hasRecording ? onStop ? onStop() : media.stopRecording() : media.startRecording())}>
    {media.recording ? <><StopIcon size={20} /><span role="status">{duration}</span></> : <MicrophoneIcon size={21} />}
  </button>;
}

export function ChatMediaBlock({ slug, id, kind, name, text }: { slug: string; id: string; kind: 'image' | 'audio'; name?: string; text?: string }) {
  return <div className={s.block}>
    {kind === 'image' ? <a href={chatAttachmentURL(slug, id)} target="_blank" rel="noreferrer"><img loading="lazy" src={chatAttachmentURL(slug, id)} alt={name || t('聊天图片')} /></a> : <audio controls preload="none" src={chatAttachmentURL(slug, id)} aria-label={name || t('聊天音频')} />}
    <span className={s.name}>{name}</span>
    {text && !text.startsWith('[图片未提取') && !text.startsWith('[音频未识别') && <details><summary>{kind === 'image' ? t('提取文字') : t('语音文字')}</summary><p>{text}</p></details>}
  </div>;
}
