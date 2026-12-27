import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { http } from '@/shared/client';
import { Modal } from '@/shared/primitive/Modal';
import { Button } from '@/shared/primitive/Button';
import type { CourseLesson } from '../api/courseSummaries';
import { t } from '@/shared/lib/i18n';

export function CourseSummaryModal({ mapSlug, mapVersionId, title, lessons, open, onOpenChange }: {
  mapSlug: string; mapVersionId: string; title: string; lessons: CourseLesson[]; open: boolean; onOpenChange: (open: boolean) => void;
}) {
  const navigate = useNavigate();
  const client = useQueryClient();
  const associate = useMutation({
    mutationFn: (lesson: CourseLesson) => http.post(`/api/projects/${encodeURIComponent(lesson.projectSlug)}/course-binding`, { mapSlug, mapVersionId, topicId: lesson.topicId }),
    onSuccess: () => client.invalidateQueries({ queryKey: ['projects', mapSlug, 'course-summaries'] }),
  });
  const retry = useMutation({
    mutationFn: ({ slug, id }: { slug: string; id: string }) => http.post(`/api/projects/${encodeURIComponent(slug)}/teaching-summaries/${encodeURIComponent(id)}/retry`, {}),
    onSuccess: () => client.invalidateQueries({ queryKey: ['projects', mapSlug, 'course-summaries'] }),
  });
  return <Modal open={open} onOpenChange={onOpenChange} title={t('{p0} · 学习概括', { p0: title })} size="sm">
    {lessons.length === 0 && <p>{t('还没有这个小节的学习记录。')}</p>}
    {lessons.map(lesson => <section key={lesson.projectSlug}>
      {!lesson.linked && <p role="status">{t('旧学习记录尚不能可靠关联到当前地图，暂不会带入后续章节。')}</p>}
      {lesson.needsConfirmation && <p>{t('确认这份学习记录属于当前地图的“')}{title}{t('”后，可恢复后续章节衔接。')}<Button disabled={associate.isPending} onClick={() => associate.mutate(lesson)}>{t('确认关联到当前地图')}</Button></p>}
      {lesson.error && <p role="alert">{lesson.error}</p>}
      {!lesson.error && !lesson.summaries?.length && <p>{t('尚未生成概括。学完后在对话中确认“我学完了”，教师会归纳本次讲过的概念。')}</p>}
      {lesson.summaries?.map(summary => <div key={summary.id}>
        {summary.status === 'completed' ? <>
          <p>{t('概念：')}{summary.concepts?.join('、') || t('暂无')}</p>
          <p>{t('场景：')}{summary.scenario || t('无')}</p>
        </> : ['pending', 'running'].includes(summary.status) ? <p role="status">{t('概括生成中…')}</p>
          : ['failed', 'interrupted'].includes(summary.status) ? <p>{t('概括未生成成功。')}<Button disabled={retry.isPending} onClick={() => retry.mutate({ slug: lesson.projectSlug, id: summary.id })}>{t('重试概括')}</Button></p>
            : <p>{t('这份概括已失效或撤销，不会带入后续章节。')}</p>}
      </div>)}
      {!lesson.summaries?.some(summary => summary.status === 'completed') && <Button onClick={() => navigate(`/project/${lesson.projectSlug}/teacher`)}>{t('返回学习')}</Button>}
    </section>)}
    {retry.error && <p role="alert">{t('重试失败：')}{t((retry.error as Error).message)}</p>}
    {associate.error && <p role="alert">{t('关联失败：')}{t((associate.error as Error).message)}</p>}
  </Modal>;
}
