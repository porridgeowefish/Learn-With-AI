import { useQuery } from '@tanstack/react-query';
import { useHealth } from '@/app/api/health';
import { http } from '@/shared/client';
import type { ChatAttachment } from '@/features/learning';
import type { Message } from './thread';
import { t } from '@/shared/lib/i18n';

export interface StudyUnit {
  title: string;
  goal: string;
  reviewTask: string;
  steps?: string[];
  date: string;
}

export interface CourseProposal {
  title: string;
  startDate: string;
  weekdays: number[];
  unitsPerDay?: number;
  units: StudyUnit[];
}

export interface StudyLink { title: string; url: string; quote?: string }
export interface StudyAttachment { name: string; text: string; documentId?: string }
export interface CreatedCourse { slug: string; title: string; planned: number }
export interface StudyEvent {
  id: string;
  kind: 'study' | 'review';
  date: string;
  title: string;
  detail?: string;
  course?: string;
  slug?: string;
  topicId?: string;
  taskId?: string;
  completed: boolean;
}
export interface AssistantCreditUsage {
  units: number;
  pending: boolean;
  pendingRequests?: string[];
}

export interface ReviewProgress {
  reviewId: string;
  reviewStage: 'start' | 'recall' | 'output';
  assisted?: boolean;
}

export interface SessionSummary { id: string; title: string; updatedAt: number }
export interface SavedSession extends SessionSummary {
  messages: Message[];
  review?: ReviewProgress;
  model?: string;
  efforts?: Record<string, string>;
}

const sessionQuery = (folderId?: string) => folderId ? '?' + new URLSearchParams({ folderId }) : '';
export const readAssistantSessions = (folderId?: string) =>
  http.get<SessionSummary[]>('/api/learning-assistant/sessions' + sessionQuery(folderId));
const assistantSessionPath = (id: string, folderId?: string) =>
  `/api/learning-assistant/sessions/${id || 'original'}${sessionQuery(folderId)}`;
export const readAssistantSession = (id: string, folderId?: string) =>
  http.get<SavedSession | null>(assistantSessionPath(id, folderId));
export const saveAssistantSession = (session: SavedSession, folderId?: string) =>
  http.put<void>(assistantSessionPath(session.id, folderId), session);

export interface AssistantReply {
  recallPassed?: boolean;
  needsPractice?: boolean;
  reply: string;
  course?: CourseProposal;
  links?: StudyLink[];
  completedReview?: string;
  creditUsage?: AssistantCreditUsage;
}

const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
export const calendarKey = ['learning-calendar', timeZone] as const;
export function useStudyCalendar() {
  const workspace = useHealth();
  return useQuery({
    queryKey: [...calendarKey, workspace.data?.workspace],
    enabled: !workspace.isPending,
    queryFn: () => http.get<{ today: string; items: StudyEvent[] }>(
      '/api/learning-calendar?' + new URLSearchParams({ timeZone }),
    ),
    refetchInterval: 30_000,
    refetchOnWindowFocus: 'always',
    refetchOnMount: 'always',
  });
}

export function assistantTurn(
  messages: { role: 'user' | 'assistant'; content: string; proposal?: CourseProposal; created?: CreatedCourse }[],
  attachments: StudyAttachment[], folderId: string | undefined, review: ReviewProgress | undefined,
  providerId: string, reasoningEffort: string,
) {
  const latest = [...messages].reverse().find(item => item.proposal || item.created);
  return http.post<AssistantReply>('/api/learning-assistant', {
    draft: review ? undefined : latest?.proposal,
    messages: messages.map(({ role, content }) => ({ role, content })),
    attachments: attachments.map(({ name, text, documentId }) => ({ name, text, documentId })),
    folderId, ...review, timeZone, providerId, reasoningEffort: reasoningEffort || undefined,
  });
}

export async function readAssistantSettlements(requestIds: string[]) {
  const settlements: Record<string, number> = {};
  for (let start = 0; start < requestIds.length; start += 128) {
    const batch = await http.post<Record<string, number>>('/api/learning-assistant/settlements', {
      requestIds: requestIds.slice(start, start + 128),
    });
    Object.assign(settlements, batch);
  }
  return settlements;
}

export const confirmCourse = (course: CourseProposal, operationId: string, folderId: string | undefined) =>
  http.post<CreatedCourse>('/api/learning-assistant/courses', { course, operationId, folderId, timeZone });

export const openStudyUnit = (slug: string, topicId: string) => http.post<{ slug: string; folderId?: string }>(
  `/api/projects/${encodeURIComponent(slug)}/units/${encodeURIComponent(topicId)}/open`,
);

export async function uploadStudyAttachment(file: File, signal: AbortSignal): Promise<ChatAttachment> {
  const form = new FormData();
  form.set('file', file);
  const response = await fetch('/api/learning-assistant/attachments', {
    method: 'POST', body: form, headers: { Prefer: 'respond-async' }, signal,
  });
  let result = await response.json();
  if (!response.ok) throw new Error(result.error ?? t('附件未能上传。'));
  if (result.status === 'processing' && !result.documentId) throw new Error(t('未收到资料解析编号。'));
  while (result.status === 'processing') {
    await new Promise(resolve => setTimeout(resolve, 500));
    signal.throwIfAborted();
    const status = await fetch('/api/learning-assistant/attachments/' + encodeURIComponent(result.documentId), { signal });
    result = await status.json();
    if (!status.ok) throw new Error(result.error ?? t('资料解析进度暂时不可用。'));
  }
  if (result.status === 'failed') throw new Error(result.error ?? t('资料未能解析。'));
  return { ...result, attachmentId: result.documentId ?? crypto.randomUUID(), status: 'ready' };
}
