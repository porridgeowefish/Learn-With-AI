import { useEffect } from 'react';
import { useParams } from 'react-router-dom';

import { useProject } from '@/features/projects/api/projects';
import { DisciplineOverview } from '@/features/projects/components/DisciplineOverview';
import { LearningWorkspace } from '@/features/learning';
import { EmptyState } from '@/shared/primitive/EmptyState';
import { useProjectStore } from '@/shared/store/slices/project';

import s from './ProjectPage.module.css';
import { t } from '@/shared/lib/i18n';

export function ProjectPage() {
  const { id } = useParams<{ id: string }>();
  const slug = id ?? '';
  const { data, isLoading, error } = useProject(slug);
  const selectProject = useProjectStore((state) => state.selectProject);

  useEffect(() => { if (slug) selectProject(slug); }, [selectProject, slug]);

  if (!slug) return <div className={s.host}><EmptyState title={t('未指定学习内容')} description={t('从左侧学习库选择课程或对话。')} /></div>;
  if (isLoading) return <div className={s.host}>{t('加载中…')}</div>;
  if (error || !data?.project) return <div className={s.host}><EmptyState title={t('暂时无法打开「{p0}」', { p0: slug })} description={(error as Error)?.message ?? t('请从主页选择一个已有项目。')} /></div>;

  if (data.project.projectType === 'discipline-map') return <DisciplineOverview key={slug} slug={slug} title={data.project.title} />;
  return <LearningWorkspace project={data.project} />;
}
