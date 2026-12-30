import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { http } from '@/shared/client';
import type { DisciplineLearningPlanResponse as Plan, DisciplineLearningTask as Task, DisciplineTopicScope } from '@/shared/types/api';
import { useProjects, useDisciplineMap } from '@/features/projects';
import { useStudyCalendar, calendarKey, type CourseProposal } from './api';
import s from './PlanEditor.module.css';
import { projectTitle, t } from '@/shared/lib/i18n';

function Modal({ children, close }: { children: ReactNode; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return <dialog ref={ref} className={s.dialog} aria-label={t('调整学习安排')} onCancel={event => { event.preventDefault(); close(); }}>
    {children}
  </dialog>;
}

type EditorProps = {
  initial: Task[];
  date: string;
  selected?: string;
  topics?: DisciplineTopicScope[];
  completed?: Set<string>;
  draft?: boolean;
  close: () => void;
  save: (tasks: Task[]) => Promise<void>;
};

function Tasks({ initial, date, selected, topics, draft, completed, close, save }: EditorProps) {
  const [items, setItems] = useState(initial);
  const [filter, setFilter] = useState('');
  const visible = items.filter(item => [item.topicTitle, item.scheduledDate, item.goal].join(' ').toLocaleLowerCase().includes(filter.trim().toLocaleLowerCase()));
  const [id, select] = useState(selected ?? initial[0]?.id);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const task = items.find(item => item.id === id);
  const limit = draft ? 40 : 200;
  const available = topics?.filter(topic => !items.some(item => item.topicId === topic.id));
  function add(topic?: DisciplineTopicScope) {
    const next: Task = { id: crypto.randomUUID(), topicId: topic?.id, topicTitle: topic?.title ?? '',
      goal: topic?.goal ?? '', scheduledDate: draft ? task?.scheduledDate ?? date : date,
      status: 'planned', addedAt: new Date().toISOString() };
    setItems([...items, next]);
    setFilter('');
    select(next.id);
    setError('');
  }
  function patch(changes: Partial<Task>) {
    setItems(items.map(item => item.id === id ? { ...item, ...changes } : item));
    setError('');
  }
  function remove() {
    if (!task) return;
    setFilter('');
    const remaining = items.filter(item => item.id !== id);
    select(remaining[Math.max(0, items.indexOf(task) - 1)]?.id);
    setItems(remaining);
    setError('');
  }
  async function submit() {
    const seen = new Set<string>();
    const cleaned = items.map(item => ({ ...item, topicTitle: item.topicTitle.trim(), goal: item.goal?.trim(),
      steps: item.steps?.map(step => step.trim()).filter(Boolean), reviewTask: item.reviewTask?.trim() }));
    for (const item of cleaned) {
      const steps = item.steps ?? [];
      let issue = '';
      if (!item.topicTitle || seen.has(item.topicTitle) || [...item.topicTitle].length > 60 || new TextEncoder().encode(item.topicTitle).length > 180) issue = t('请填写不重复的任务名称，最多 60 个字。');
      else if (!item.scheduledDate && (draft || !initial.some(old => old.id === item.id && !old.scheduledDate))) issue = t('请选择学习日期。');
      else if (draft && /[#*_<>\x60]/.test(item.topicTitle)) issue = t('任务名称不能包含 Markdown 格式符号。');
      else if (draft && (!item.goal || !item.reviewTask)) issue = t('请填写学习目标和复习任务。');
      else if (steps.length && (steps.length < 2 || steps.length > 5 || new Set(steps).size !== steps.length)) issue = t('教学步骤可留空，填写时请分行输入 2 至 5 个不同的步骤。');
      else if (draft && [item.goal, item.reviewTask].some(text => new TextEncoder().encode(text).length > 600)) issue = t('请缩短学习目标或复习任务，每项最多 600 字节。');
      else if (draft && steps.some(text => new TextEncoder().encode(text).length > 450)) issue = t('请缩短教学步骤，每步最多 450 字节。');
      if (issue) { setFilter(''); select(item.id); setError(issue); return; }
      seen.add(item.topicTitle);
    }
    setBusy(true);
    try {
      await save(cleaned.sort((a,b) => (a.scheduledDate || '9999').localeCompare(b.scheduledDate || '9999')));
      close();
    } catch (e) { setError(e instanceof Error ? e.message : t('保存失败，请重试。')); }
    finally { setBusy(false); }
  }
  return <fieldset className={s.editor} disabled={busy}>
    <div className={s.columns}>
      <div className={s.list}>
        <div className={s.actions}>
          <button type="button" disabled={items.length >= limit} onClick={() => add()}>{t('＋ 新增任务')}</button>
          {!!available?.length && <select aria-label={t('从课程目录添加')} value="" disabled={items.length >= limit} onChange={e => add(available.find(t => t.id === e.target.value))}>
            <option value="" disabled>{t('从课程目录添加')}</option>
            {available.map(t => <option key={t.id} value={t.id}>{t.title}</option>)}
          </select>}
        </div>
        <input type="search" aria-label={t('查找学习任务')} placeholder={t('按名称、日期或目标查找')} value={filter} onChange={e => setFilter(e.target.value)} />
        {!visible.length && filter && <small>{t('没有匹配的任务')}</small>}
        {visible.map(item => <button key={item.id} type="button" data-completed={item.status === 'completed' || completed?.has(item.id)} aria-pressed={item.id === id} onClick={() => select(item.id)}>
          <small>{item.scheduledDate || t('待排期')}{(item.status === 'completed' || completed?.has(item.id)) && t(' · ✓ 已完成')}</small>
          {item.topicTitle || t('新任务')}
        </button>)}
      </div>
      {task ? <div className={s.fields}>
        <label>{t('学习日期')}<input type="date" value={task.scheduledDate ?? ''} onChange={e => patch({ scheduledDate: e.target.value })} /></label>
        <label>{t('任务名称')}<input maxLength={60} value={task.topicTitle} onChange={e => patch({ topicTitle: e.target.value })} /></label>
        <label>{t('学习目标')}<textarea rows={2} value={task.goal ?? ''} onChange={e => patch({ goal: e.target.value })} /></label>
        <label>{t('教学步骤')}<textarea rows={3} placeholder={t('每行一个步骤，可留空')} value={task.steps?.join('\n') ?? ''} onChange={e => patch({ steps: e.target.value.split('\n') })} /></label>
        <label>{t('复习任务')}<textarea rows={2} value={task.reviewTask ?? ''} onChange={e => patch({ reviewTask: e.target.value })} /></label>
        {!draft && !task.topicId && <label><input type="checkbox" checked={task.status === 'completed'} onChange={e => patch({ status: e.target.checked ? 'completed' : 'planned', completedAt: undefined, startedAt: undefined })} />{t(' 自学任务已完成')}</label>}
        <button className={s.remove} type="button" onClick={remove}>{t('删除这项安排')}</button>
      </div> : <p>{t('暂无任务。点击“新增任务”安排学习。')}</p>}
    </div>
    {error && <p role="alert">{error}</p>}
    <footer><small>{items.length}{t(' 项 · ')}{draft ? t('应用后仍需确认创建') : t('仅修改日历安排，保留课程和课堂记录')}</small>
      <button type="button" onClick={close}>{t('取消')}</button>
      <button type="button" className={s.save} disabled={draft && !items.length} onClick={() => void submit()}>{busy ? t('保存中…') : draft ? t('应用调整') : t('保存安排')}</button>
    </footer>
  </fieldset>;
}

export function DraftEditor({ course, change, close }: { course: CourseProposal; change: (course: CourseProposal) => void; close: () => void }) {
  return <Modal close={close}><h2>{t('调整安排 · ')}{course.title}</h2>
    <Tasks draft date={course.startDate} close={close} initial={course.units.map((unit, i) => ({
      id: String(i), topicTitle: unit.title, goal: unit.goal, steps: unit.steps, reviewTask: unit.reviewTask,
      scheduledDate: unit.date, status: 'planned', addedAt: '',
    }))} save={async tasks => {
      const units = tasks.map(t => ({ title: t.topicTitle, date: t.scheduledDate!, goal: t.goal!, steps: t.steps, reviewTask: t.reviewTask! }));
      change({ ...course, startDate: units[0].date, weekdays: [...new Set(units.map(u => new Date(u.date + 'T12:00:00').getDay()))], units });
    }} />
  </Modal>;
}

interface CalendarProps { date: string; slug?: string; selected?: string; close: () => void }
export function CalendarEditor(props: CalendarProps) {
  const projects = useProjects();
  const courses = projects.data?.projects.filter(p => p.projectType === 'discipline-map') ?? [];
  const [choice, setChoice] = useState(props.slug);
  const slug = choice ?? courses[0]?.slug;
  return <Modal close={props.close}>
    <header><h2>{t('调整学习安排')}</h2>
      {!!courses.length && <select aria-label={t('学习主题')} value={slug} onChange={e => {
        if (window.confirm(t('切换主题会放弃未保存的修改，继续吗？'))) setChoice(e.target.value);
      }}>{courses.map(p => <option key={p.slug} value={p.slug}>{projectTitle(p.slug, p.title)}</option>)}</select>}
    </header>
    {slug ? <SavedTasks key={slug} {...props} slug={slug} selected={slug === props.slug ? props.selected : undefined} />
      : <><p>{projects.isPending ? t('正在读取主题…') : projects.isError ? t('读取主题失败。') : t('请先在学习助手中创建学习主题。')}</p><button onClick={props.close}>{t('关闭')}</button></>}
  </Modal>;
}

function SavedTasks({ slug, selected, date, close }: CalendarProps & {slug: string}) {
  const client = useQueryClient();
  const calendar = useStudyCalendar();
  const path = '/api/projects/' + encodeURIComponent(slug) + '/learning-plan';
  const map = useDisciplineMap(slug);
  const [revision] = useState(() => crypto.randomUUID());
  const plan = useQuery({ queryKey: ['schedule-editor', slug, revision], queryFn: () => http.get<Plan>(path),
    staleTime: Infinity, gcTime: 0, retry: false });
  if (!plan.data) return <><p>{plan.isError ? t('无法读取学习计划。') : t('正在读取计划…')}</p><button onClick={close}>{t('关闭')}</button></>;
  const current = plan.data;
  return <Tasks completed={new Set(calendar.data?.items.filter(item => item.slug === slug && item.kind === 'study' && item.completed).map(item => item.taskId ?? ''))} initial={current.items} selected={selected} date={date} close={close} topics={map.data?.topics?.topics}
    save={async items => {
      await http.put<Plan>(path, { ...current, items }, { headers: { 'If-Match': '"' + (current.updatedAt ?? '') + '"' } });
      await client.invalidateQueries({ queryKey: calendarKey });
    }} />;
}
