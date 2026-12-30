import { createStore } from 'zustand';
import type { QueryClient } from '@tanstack/react-query';
import { createUploadSession } from '@/features/learning';
import { saveAssistantSession, type AssistantCreditUsage, type CourseProposal, type CreatedCourse, type StudyAttachment, type StudyLink, type ReviewProgress, type SavedSession } from './api';
import { t } from '@/shared/lib/i18n';

export interface Message {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  links?: StudyLink[];
  proposal?: CourseProposal;
  created?: CreatedCourse;
  reviewId?: string;
  reminder?: boolean;
  attachmentNames?: string[];
  studyAttachments?: StudyAttachment[];
  creditUsage?: AssistantCreditUsage;
  failed?: boolean;
  failureCode?: string;
  errorDetails?: string;
}

function loadThread(storageKey?: string): Message[] {
  if (!storageKey) return [];
  try {
    const stored = JSON.parse(localStorage.getItem(storageKey) ?? '[]');
    return Array.isArray(stored) ? stored : [];
  } catch {
    return [];
  }
}

interface Thread {
  messages: Message[];
  input: string;
  activeReview?: ReviewProgress;
  waiting?: 'reply' | 'course';
  error: string;
  queue: Operation[];
  failed?: Operation;
  model: string;
  efforts: Record<string, string>;
  saveError: string;
}

interface Operation {
  id: string;
  label: string;
  kind: 'reply' | 'course';
  run: () => Promise<void>;
  onError: (error: unknown) => void;
}

const sessionPrefix = (scope: string) => scope + ':session:';
export const sessionKey = (scope: string, id: string) => id ? sessionPrefix(scope) + id : scope;
export const validSessionId = (id: string) => /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/.test(id);

function sessionSummary(messages: Message[]) {
  const first = messages.find(item => item.role === 'user');
  return first?.content.trim().replace(/\s+/g, ' ').slice(0, 72) || '';
}

export function savedSessions(client: QueryClient, scope: string) {
  const entries = new Map<string, { id: string; title: string; updatedAt: number }>();
  const prefix = sessionPrefix(scope);
  function add(key: string, messages: Message[], updatedAt: number) {
    const id = key === scope ? '' : key.slice(prefix.length);
    if (key !== scope && (!key.startsWith(prefix) || !validSessionId(id))) return;
    const title = sessionSummary(messages);
    if (title) entries.set(id, { id, title, updatedAt });
  }
  try {
    const keys = Object.keys(localStorage).filter(key => key.startsWith(prefix) && validSessionId(key.slice(prefix.length)));
    for (const key of [scope, ...keys]) {
      add(key, loadThread(key), Number(localStorage.getItem(key + ':updated')) || 0);
    }
  } catch { /* In-memory sessions are still available. */ }
  for (const [key, thread] of sessions.get(client) ?? []) {
    add(key, thread.store.getState().messages, thread.updatedAt());
  }
  return [...entries.values()].sort((a, b) => b.updatedAt - a.updatedAt);
}

function createThread(key: string, initial: string, id: string, folderId: string | undefined, saved: SavedSession | null) {
  let messages = loadThread(key);
  let activeReview: ReviewProgress | undefined;
  let updatedAt = 0;
  let model = '';
  let efforts: Record<string, string> = {};
  try {
    activeReview = JSON.parse(localStorage.getItem(key + ':review') ?? 'null') ?? undefined;
    updatedAt = Number(localStorage.getItem(key + ':updated')) || 0;
    model = localStorage.getItem(key + ':model') ?? '';
    efforts = JSON.parse(localStorage.getItem(key + ':effort') ?? '{}') ?? {};
  }
  catch { /* An unreadable review does not invalidate the conversation. */ }
  let lastSavedAt = saved?.updatedAt ?? 0;
  if (saved && lastSavedAt >= updatedAt) {
    ({ messages, updatedAt } = saved);
    activeReview = saved.review;
    model = saved.model ?? '';
    efforts = saved.efforts ?? {};
  }
  const store = createStore<Thread>(() => ({ messages, input: messages.length ? '' : initial, activeReview, model, efforts, error: '', queue: [], saveError: '' }));

  let saving = false;
  async function persist() {
    if (saving || updatedAt <= lastSavedAt) return;
    const { messages, activeReview, model, efforts } = store.getState();
    const title = sessionSummary(messages);
    if (!title) return;
    const snapshot = { id: id || 'original', title, updatedAt, messages, review: activeReview, model, efforts };
    saving = true;
    try {
      await saveAssistantSession(snapshot, folderId);
      lastSavedAt = snapshot.updatedAt;
      store.setState({ saveError: '' });
    } catch (error) {
      store.setState({ saveError: error instanceof Error ? error.message : t('无法保存历史会话。') });
    } finally {
      saving = false;
      if (lastSavedAt === snapshot.updatedAt && updatedAt > lastSavedAt) void persist();
    }
  }

  store.subscribe((next, prev) => {
    if (next.messages === prev.messages && next.activeReview === prev.activeReview && next.model === prev.model && next.efforts === prev.efforts) return;
    updatedAt = Math.max(Date.now(), updatedAt + 1);
    try {
      if (next.messages !== prev.messages) localStorage.setItem(key, JSON.stringify(next.messages));
      if (next.activeReview !== prev.activeReview) localStorage.setItem(key + ':review', JSON.stringify(next.activeReview ?? null));
      if (next.model !== prev.model) localStorage.setItem(key + ':model', next.model);
      if (next.efforts !== prev.efforts) localStorage.setItem(key + ':effort', JSON.stringify(next.efforts));
      localStorage.setItem(key + ':updated', String(updatedAt));
    } catch { /* The session remains available in memory even if storage is full. */ }
    void persist();
  });

  function importLocalSession() {
    if (lastSavedAt === 0 && updatedAt === 0 && messages.length) updatedAt = Date.now();
    void persist();
  }

  async function drain() {
    const { queue, waiting, failed } = store.getState();
    const [operation, ...remaining] = queue;
    if (!operation || waiting || failed) return;
    store.setState({ queue: remaining, waiting: operation.kind, error: '' });
    try {
      await operation.run();
    } catch (error) {
      store.setState({ failed: operation });
      operation.onError(error);
    } finally {
      store.setState({ waiting: undefined });
      void drain();
    }
  }

  return {
    store, uploads: createUploadSession(),
    updatedAt: () => updatedAt,
    persist,
    importLocalSession,
    enqueue: (operation: Operation) => {
      store.setState(state => ({ queue: [...state.queue, operation] }));
      void drain();
    },
    remove: (id: string) => store.setState(state => ({ queue: state.queue.filter(item => item.id !== id) })),
    resolveFailure: (retry: boolean) => {
      const { failed, queue } = store.getState();
      if (!failed) return;
      store.setState(state => ({
        failed: undefined, error: '', queue: retry ? [failed, ...queue] : queue,
        messages: retry || failed.kind === 'course' ? state.messages : state.messages.map(item =>
          item.id === failed.id ? { ...item, failed: true } : item),
      }));
      void drain();
    },
    setMessages: (update: Message[] | ((prev: Message[]) => Message[])) =>
      store.setState(state => ({ messages: typeof update === 'function' ? update(state.messages) : update })),
    setInput: (update: string | ((prev: string) => string)) =>
      store.setState(state => ({ input: typeof update === 'function' ? update(state.input) : update })),
  };
}

// A route can disappear while the model, file parser or course writer is still running.
const sessions = new WeakMap<QueryClient, Map<string, ReturnType<typeof createThread>>>();
export function threadFor(client: QueryClient, key: string, initial: string, id: string, folderId: string | undefined, saved: SavedSession | null) {
  let threads = sessions.get(client);
  if (!threads) sessions.set(client, threads = new Map());
  let thread = threads.get(key);
  if (!thread) threads.set(key, thread = createThread(key, initial, id, folderId, saved));
  return thread;
}
