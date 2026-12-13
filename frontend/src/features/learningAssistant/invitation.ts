import { create } from 'zustand';
import { useHealth } from '@/app/api/health';
import { useStudyCalendar } from './api';

const useDismissals = create<Record<string, string>>(() => ({}));

export function useReviewInvitation() {
  const { data: calendar } = useStudyCalendar();
  const workspace = useHealth().data?.workspace;
  const key = 'lwa.review.dismissed:' + workspace;
  const dismissed = useDismissals(state => state[key]);
  let day: string | undefined = dismissed;
  try { day ??= localStorage.getItem(key) ?? undefined; } catch { /* Session only. */ }
  const reviews = calendar?.items.filter(item => item.kind === 'review' && !item.completed);
  const due = calendar && day !== calendar.today ? reviews?.find(item => item.date <= calendar.today) : undefined;
  const dismiss = () => {
    if (!calendar || !workspace) return;
    useDismissals.setState({ [key]: calendar.today });
    try { localStorage.setItem(key, calendar.today); } catch { /* Session only. */ }
  };
  return { reviews, due, dismiss };
}
