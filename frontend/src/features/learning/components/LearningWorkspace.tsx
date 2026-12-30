import { CollectionShortcut } from '@/features/treasures';
import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { NavLink, useNavigate, useParams } from 'react-router-dom';

import type { ProjectState } from '@/shared/types/domain';
import { useUiStore } from '@/shared/store';
import { TeacherView } from './TeacherView';
import { ConversationInstructions } from './ConversationInstructions';
import { AssetsView } from './AssetsView';
import { SourcesView } from './SourcesView';
import { SourceImportControl } from './SourceImportControl';
import { ImmersiveEntry } from '../immersive/ImmersiveEntry';
import { ImmersiveBar } from '../immersive/ImmersiveBar';
import { useImmersive } from '../immersive/useImmersive';
import { subscribeToSSE } from '@/app/hooks/useSSE';
import { SSE_EVENTS } from '@/shared/lib/constants';
import { conversationExportURL, learningWorkspaceKeys } from '@/features/learning/api/learningWorkspace';
import { DownloadIcon } from '@/shared/primitive/Icons';

import s from './LearningWorkspace.module.css';
import { projectTitle, t } from '@/shared/lib/i18n';

const tabs = [
  { key: 'teacher', label: '教师' },
  { key: 'assets', label: '复习与练习' },
  { key: 'sources', label: '附件' },
] as const;

export function LearningWorkspace({ project }: { project: ProjectState }) {
  const { zone } = useParams<{ zone?: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const active = tabs.some((tab) => tab.key === zone) ? zone! : 'teacher';
  const immersive = useImmersive(project.slug);
  const immersiveOn = active === 'teacher' && Boolean(immersive.record?.active);
  const setImmersiveActive = useUiStore((state) => state.setImmersiveActive);

  useEffect(() => {
    setImmersiveActive(immersiveOn);
    return () => setImmersiveActive(false);
  }, [immersiveOn, setImmersiveActive]);

  useEffect(() => {
    if (zone !== active) navigate(`/project/${project.slug}/${active}`, { replace: true });
  }, [active, navigate, project.slug, zone]);

  useEffect(() => {
    const forProject = (refresh: () => void) => (payload: unknown) => {
      if ((payload as { projectSlug?: string })?.projectSlug === project.slug) {
        refresh();
      }
    };
    const unsubscribers = [
      subscribeToSSE(SSE_EVENTS.learningAssetUpdated, forProject(() => { void queryClient.invalidateQueries({ queryKey: learningWorkspaceKeys.assets(project.slug) }); })),
      subscribeToSSE(SSE_EVENTS.sourceUpdated, forProject(() => { void queryClient.invalidateQueries({ queryKey: learningWorkspaceKeys.sources(project.slug) }); })),
      subscribeToSSE(SSE_EVENTS.conversationQueueUpdated, forProject(() => { void queryClient.invalidateQueries({ queryKey: learningWorkspaceKeys.conversation(project.slug) }); })),
      subscribeToSSE(SSE_EVENTS.sourceStructureJobUpdated, forProject(() => { void queryClient.invalidateQueries({ queryKey: learningWorkspaceKeys.sources(project.slug) }); })),
      subscribeToSSE(SSE_EVENTS.annotationUpdated, forProject(() => { void queryClient.invalidateQueries({ queryKey: learningWorkspaceKeys.annotations(project.slug) }); })),
    ];
    return () => unsubscribers.forEach((unsubscribe) => unsubscribe());
  }, [project.slug, queryClient]);

  return (
    <div className={s.workspace} data-immersive={immersiveOn ? 'true' : undefined}>
      <header className={s.header} hidden={immersiveOn}>
        <div className={s.identity}>
          <h1>{projectTitle(project.slug, project.title)}</h1>
          <span>{t('学习专题')}</span>
        </div>
        <nav className={s.tabs} aria-label={t('学习专题')}>
          {tabs.map((tab) => (
            <NavLink key={tab.key} to={`/project/${project.slug}/${tab.key}`} className={({ isActive }) => isActive ? s.tabActive : s.tab}>
              {t(tab.label)}
            </NavLink>
          ))}
        </nav>
        <div className={s.headerActions}>
          <CollectionShortcut/>
          {active === 'teacher' && <div data-region-pin-slot />}
          {active === 'teacher' && <ImmersiveEntry immersive={immersive} />}
          {active === 'teacher' && <ConversationInstructions key={`instructions-${project.slug}`} slug={project.slug} />}
          {active === 'sources' && <SourceImportControl key={`sources-${project.slug}`} slug={project.slug} compact />}
          {active === 'teacher' && <a href={conversationExportURL(project.slug)} download aria-label={t('导出全部对话')} title={t('导出全部对话为 Markdown')}><DownloadIcon /><span>{t('导出对话')}</span></a>}
        </div>
      </header>
      <div className={s.noticeSlot}>
        {active === 'teacher' && !immersiveOn && immersive.notice && (
          <div className={s.noticeBar} role="status">
            <span>{immersive.notice}</span>
            <button type="button" onClick={immersive.dismissNotice}>{t('知道了')}</button>
          </div>
        )}
      </div>
      <main className={`${s.content} ${immersiveOn ? s.immersiveContent : s.withTreasure}`}>
        <div className={s.mainPane}>
          <div className={s.immersiveBarSlot}>
            {immersiveOn && <ImmersiveBar immersive={immersive} />}
          </div>
          <div className={s.viewHost}>
            {active === 'teacher' && <TeacherView key={project.slug} slug={project.slug} title={project.title} initialProviderId={project.providerId} />}
            {active === 'assets' && <AssetsView slug={project.slug} />}
            {active === 'sources' && <SourcesView slug={project.slug} />}
          </div>
        </div>
        {!immersiveOn && <div className={s.treasureSlot} data-treasure-slot/>}
      </main>
    </div>
  );
}
