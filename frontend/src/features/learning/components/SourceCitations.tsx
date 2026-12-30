import type { SourceCitation } from '../api/learningWorkspace';
import s from './SourceCitations.module.css';
import { t } from '@/shared/lib/i18n';

export function annotateSourceCitations(source: string, citations: SourceCitation[]) {
  return source.replace(/\[\[source:([^\]]+)\]\]/g, (_marker, id: string) => {
    const index = citations.findIndex(item => item.evidenceId === id);
    return index < 0 ? '' : t('[资料 {p0}]', { p0: index + 1 });
  });
}

export function SourceCitations({ citations, sourceNames }: { citations: SourceCitation[]; sourceNames: Map<string, string> }) {
  if (!citations.length) return null;
  return <ul className={s.sources} aria-label={t('本次查阅来源')}>
    {citations.map((item, index) => <li key={item.evidenceId}>
      {index + 1} · {sourceNames.get(item.sourceId) ?? t('资料')} · {item.displayRange}
    </li>)}
  </ul>;
}
