import { useEffect, useRef, useState } from 'react';
import { DRY_CHW_APPROACH_ISSUE_ID, issueHallId, type Issue, type Severity } from '@aidc/core';
import { isCoolingPlacementIssue, openCoolingPlacement, openHeatRejection } from '../app/coolingNav.ts';
import { openSimulation } from '../app/simulationNav.ts';
import { openWorkloadResults } from '../app/workloadNav.ts';
import { useI18n } from '../i18n/index.ts';
import { useApp } from '../store/appStore.ts';
import { IssueList } from './controls.tsx';
import { Icon } from './icons.tsx';
import { useModal } from './useModal.ts';

const SEVERITIES: Severity[] = ['error', 'warning', 'info'];
const PAGE_SIZE = 20;

export function DesignReviewDialog({ projectId, onClose }: { projectId: string; onClose: () => void }) {
  const { t, num } = useI18n();
  const project = useApp(s => s.project);
  const analysis = useApp(s => s.projectLoading ? null : s.analysis);
  const error = useApp(s => s.projectLoading ? null : s.analysisError);
  const loading = useApp(s => s.projectLoading);
  const ref = useRef<HTMLDivElement>(null);
  const summary = analysis?.summary;
  const [severity, setSeverity] = useState<Severity>(() => summary?.errors ? 'error' : summary?.warnings ? 'warning' : 'info');
  const [limit, setLimit] = useState(PAGE_SIZE);
  const current = project.id === projectId && (!loading || loading.id === projectId);
  useModal(ref, onClose);
  useEffect(() => { if (!current) onClose(); }, [current, onClose]);
  if (!current) return null;

  const issues = analysis?.issues ?? [];
  const counts = { error: summary?.errors ?? 0, warning: summary?.warnings ?? 0, info: issues.filter(i => i.severity === 'info').length };
  const matches = issues.filter(i => i.severity === severity);

  const openArea = (issue: Issue) => {
    const state = useApp.getState();
    state.setPanelCollapsed(false);
    onClose();
    if (issue.workloadId && project.workloads.some(w => w.id === issue.workloadId)) {
      openWorkloadResults(project.id, issue.workloadId);
      return;
    }
    const hallId = issueHallId(project, issue);
    if (hallId) state.setHall(hallId);
    if (issue.refs?.length) {
      const refs = new Set(issue.refs);
      const equipment = project.equipment.filter(e => refs.has(e.id) && e.hallId === (hallId ?? state.hallId));
      if (equipment.length) state.setSelection(equipment.map(e => e.id));
    }
    if (isCoolingPlacementIssue(issue)) openCoolingPlacement();
    else if (issue.id === DRY_CHW_APPROACH_ISSUE_ID) openHeatRejection();
    else if (issue.domain === 'thermal') openSimulation('cfd');
    else state.setPage(issue.domain === 'space' ? 'site' : issue.domain);
  };

  return (
    <div ref={ref} role="dialog" aria-modal="true" aria-labelledby="design-review-title" className="modal design-review" data-design-review>
      <header className="design-review-head">
        <div><h2 id="design-review-title">{t('overview.review.title')}</h2><p>{project.name}</p></div>
        <button type="button" className="btn sm" data-autofocus onClick={onClose}>{t('project.close')}</button>
      </header>
      {analysis ? <>
        <div className="design-review-filters" role="group" aria-label={t('overview.review.filter')}>
          {SEVERITIES.map(value => (
            <button type="button" key={value} aria-pressed={severity === value} onClick={() => { setSeverity(value); setLimit(PAGE_SIZE); }}>
              {t(`ui.severity.${value}`)} <span>{num(counts[value])}</span>
            </button>
          ))}
        </div>
        <div key={severity} className="design-review-body">
          {matches.length > 0 ? <IssueList issues={matches.slice(0, limit)} renderAction={issue => (
            <button type="button" className="design-text-link" onClick={() => openArea(issue)}>
              {issue.id === DRY_CHW_APPROACH_ISSUE_ID ? t('energy.openHeatRejection')
                : issue.workloadId ? t('overview.review.workloadResult') : t('overview.review.openArea', { area: t(`ui.domain.${issue.domain}`) })}<Icon name="chevron" size={14} />
            </button>
          )} /> : <p className="hint" role="status">{t('overview.review.empty')}</p>}
          {matches.length > limit && <button type="button" className="btn sm" onClick={() => setLimit(limit + PAGE_SIZE)}>
            {t('overview.review.more', { n: num(Math.min(PAGE_SIZE, matches.length - limit)) })}
          </button>}
        </div>
      </> : <div className="design-review-body" role="status">
        {error ? <><p>{t('overview.engineError', { error })}</p><button className="btn sm" onClick={useApp.getState().runAnalysis}>{t('shell.loading.retry')}</button></> : t('overview.analyzing')}
      </div>}
    </div>
  );
}
