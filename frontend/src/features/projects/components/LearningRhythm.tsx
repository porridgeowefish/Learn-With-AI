import { useEffect, useMemo, useState } from 'react';

import { useActivity, type ActivityDay } from '@/features/projects/api/activity';
import type { ProjectMeta } from '@/shared/types/domain';

import s from './LearningRhythm.module.css';
import { projectTitle, t } from '@/shared/lib/i18n';

interface Props { projects: ProjectMeta[] }

export function LearningRhythm({ projects }: Props) {
  const [weeks, setWeeks] = useState<26 | 52>(26);
  const [project, setProject] = useState('');
  const activity = useActivity(weeks, project);
  const summary = activity.data;
  const [selectedDate, setSelectedDate] = useState('');

  useEffect(() => {
    if (!summary?.days.length) return;
    const latestActive = [...summary.days].reverse().find((day) => day.activity > 0);
    setSelectedDate((current) => summary.days.some((day) => day.date === current) ? current : (latestActive?.date ?? summary.rangeEnd));
  }, [summary]);

  const weekLabels = useMemo(() => buildWeekLabels(summary?.days ?? []), [summary?.days]);
  return (
    <section className={s.section} aria-labelledby="learning-rhythm-title">
      <header className={s.head}>
        <div>
          <h2 id="learning-rhythm-title">{t('学习节律')}</h2>
          <p>{t('颜色表示每日投入，连续天数记录坚持；成长值只来自可验证的学习成果。')}</p>
        </div>
        <div className={s.filters}>
          <select value={project} onChange={(event) => setProject(event.target.value)} aria-label={t('筛选学习路线')}>
            <option value="">{t('全部学习内容')}</option>
            {projects.map((item) => <option key={item.slug} value={item.slug}>{projectTitle(item.slug, item.title)}</option>)}
          </select>
          <button className={weeks === 26 ? s.activeRange : ''} onClick={() => setWeeks(26)}>{t('近26周')}</button>
          <button className={weeks === 52 ? s.activeRange : ''} onClick={() => setWeeks(52)}>{t('近一年')}</button>
        </div>
      </header>

      <div className={s.rhythmBody} aria-busy={activity.isLoading}>
        <aside className={s.streak}>
          <div className={s.streakValue}><strong>{summary?.currentStreak ?? 0}{t(' 天')}</strong></div>
          <span>{t('当前连续学习')}</span>
          <p><b>{t('保持自己的节律')}</b>{t('稳定回来学习，比追求单日高强度更重要。')}</p>
        </aside>
        <div className={s.calendarScroll}>
          <div className={s.months} style={{ gridTemplateColumns: `repeat(${weekLabels.length}, 15px)` }}>
            {weekLabels.map((label, index) => <span key={`${label}-${index}`}>{label}</span>)}
          </div>
          <div className={s.calendarLine}>
            <div className={s.weekdays} aria-hidden="true"><span>一</span><span>三</span><span>五</span></div>
            <div className={s.heatmap} role="grid" aria-label={t('最近{p0}周学习投入', { p0: weeks })}>
              {(summary?.days ?? []).map((day) => (
                <button
                  key={day.date}
                  type="button"
                  role="gridcell"
                  className={`${s.day} ${selectedDate === day.date ? s.selected : ''}`}
                  aria-selected={selectedDate === day.date}
                  data-level={activityLevel(day.activity)}
                  title={t('{p0} · 热度 {p1} · {p2} 次学习行动', { p0: formatDate(day.date), p1: day.activity, p2: day.actions })}
                  aria-label={t('{p0}，投入热度 {p1}，{p2} 次学习行动', { p0: formatDate(day.date), p1: day.activity, p2: day.actions })}
                  onClick={() => setSelectedDate(day.date)}
                />
              ))}
            </div>
          </div>
          <div className={s.legend}><span>{t('悬浮查看每日投入')}</span><span>{t('少 ')}<i data-level="0" /><i data-level="1" /><i data-level="2" /><i data-level="3" /><i data-level="4" />{t(' 多')}</span></div>
        </div>
      </div>

      <div className={s.metrics}>
        <Metric label={t('近{p0}周活跃', { p0: weeks })} value={summary?.activeDays ?? 0} suffix={t('天')} />
        <Metric label={t('最长连续')} value={summary?.longestStreak ?? 0} suffix={t('天')} />
        <Metric label={t('有效学习行动')} value={summary?.totalActions ?? 0} suffix={t('次')} />
        <Metric label={t('累计成长值')} value={summary?.totalGrowth ?? 0} suffix={t('分')} />
      </div>

    </section>
  );
}

function Metric({ label, value, suffix }: { label: string; value: number; suffix: string }) {
  return <div className={s.metric}><span>{label}</span><strong>{value}</strong><small>{suffix}</small></div>;
}

function buildWeekLabels(days: ActivityDay[]) {
  const labels: string[] = [];
  let previous = -1;
  for (let i = 0; i < days.length; i += 7) {
    const month = Number(days[i]?.date.slice(5, 7) ?? 0);
    labels.push(month && month !== previous ? t('{p0}月', { p0: month }) : '');
    previous = month || previous;
  }
  return labels;
}

function activityLevel(value: number) { return value === 0 ? 0 : value <= 2 ? 1 : value <= 5 ? 2 : value <= 9 ? 3 : 4; }
function formatDate(value: string) { const [, month, day] = value.split('-'); return t('{p0}月{p1}日', { p0: Number(month), p1: Number(day) }); }
