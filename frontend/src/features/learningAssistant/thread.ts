import { createStore } from 'zustand';
import type { QueryClient } from '@tanstack/react-query';
import { createUploadSession } from '@/features/learning';
import type { AssistantCreditUsage, CourseProposal, CreatedCourse, StudyAttachment, StudyLink, ReviewProgress } from './api';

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
  retry?: () => void;
}

function createThread(key: string, initial: string) {
  const messages = loadThread(key);
  let activeReview: ReviewProgress | undefined;
  try { activeReview = JSON.parse(localStorage.getItem(key + ':review') ?? 'null') ?? undefined; }
  catch { /* An unreadable review does not invalidate the conversation. */ }
  const store = createStore<Thread>(() => ({ messages, input: messages.length ? '' : initial, activeReview, error: '' }));
  store.subscribe((next, prev) => {
    try {
      if (next.messages !== prev.messages) localStorage.setItem(key, JSON.stringify(next.messages));
      if (next.activeReview !== prev.activeReview) localStorage.setItem(key + ':review', JSON.stringify(next.activeReview ?? null));
    } catch { /* The session remains available in memory even if storage is full. */ }
  });
  return {
    store, uploads: createUploadSession(),
    setMessages: (update: Message[] | ((prev: Message[]) => Message[])) =>
      store.setState(state => ({ messages: typeof update === 'function' ? update(state.messages) : update })),
    setInput: (update: string | ((prev: string) => string)) =>
      store.setState(state => ({ input: typeof update === 'function' ? update(state.input) : update })),
  };
}

// A route can disappear while the model, file parser or course writer is still running.
const sessions = new WeakMap<QueryClient, Map<string, ReturnType<typeof createThread>>>();
export function threadFor(client: QueryClient, key: string, initial: string) {
  let threads = sessions.get(client);
  if (!threads) sessions.set(client, threads = new Map());
  let thread = threads.get(key);
  if (!thread) threads.set(key, thread = createThread(key, initial));
  return thread;
}
