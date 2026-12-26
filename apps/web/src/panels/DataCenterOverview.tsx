import { useMemo, useState } from 'react';
import { findCatalogItem, projectSpaces, storageDemandGaps, type summarizeStorage } from '@aidc/core';
import { useEnergy } from '../app/energy.ts';
import { fmtPower } from '../app/format.ts';
import { openSimulation, SIMULATION_KINDS } from '../app/simulationNav.ts';
import { openWorkloadResults } from '../app/workloadNav.ts';
import { useI18n, useIssueText } from '../i18n/index.ts';
import { isDesignOf, useApp, type PageId } from '../store/appStore.ts';
import { Meter, StatusIcon } from '../ui/controls.tsx';
import { Icon } from '../ui/icons.tsx';
import { useProjectDialog } from '../ui/ProjectMenu.tsx';
import { WorkloadPanel } from './WorkloadPanel.tsx';
import './projectOverview.css';

export function DataCenterOverview({ storage }: { storage: ReturnType<typeof summarizeStorage> }) {
  const [whatIf, setWhatIf] = useState(false);
  const project = useApp(s => s.project);
  const analysis = useApp(s => s.analysis);
  const hallId = useApp(s => s.hallId);
  const libraryVersion = useApp(s => s.libraryVersion);
  const setPage = useApp(s => s.setPage);
  const { t, num } = useI18n();
  const { msg } = useIssueText();
  const energy = useEnergy(s => s.status === 'done' && isDesignOf(project, s.source) ? s.result?.samples[s.index] : undefined);
  const storageGaps = useMemo(() => storageDemandGaps(project), [project, libraryVersion]);
  if (!analysis) return null;

  const { summary, power } = analysis;
  const [itLoad, powerUnit] = fmtPower(power.itDesignKW).split(' ');
  const units = project.scalableUnits ?? [];
  const budgetedHalls = project.halls.filter(h => (h.facilityPowerBudgetKW ?? 0) > 0);
  const facilityLimit = budgetedHalls.reduce((total, h) => total + h.facilityPowerBudgetKW!, 0);
  const powerKey = !budgetedHalls.length ? 'workflow.overview.powerUnset' :
    budgetedHalls.length === project.halls.length ? 'workflow.overview.powerValue' : 'workflow.overview.powerPartial';
  const hall = project.halls.find(h => h.id === hallId);
  const hallPower = power.perHall.find(h => h.hallId === hallId);
  const firstIssue = analysis.issues.find(i => i.severity === 'error') ?? analysis.issues.find(i => i.severity === 'warning');
  const inference = analysis.workloads.flatMap(result => {
    const job = project.workloads.find(w => w.id === result.workloadId);
    if (!job?.inference || result.tpotMs == null) return [];
    return [{ job, result, ratio: result.tpotMs / Math.max(1, job.inference.tpotSloMs) }];
  }).sort((a, b) => b.ratio - a.ratio)[0];

  const halls = t('overview.hero.halls', { n: num(summary.halls) });
  const rows: { id: string; page: PageId; value: string }[] = [
    { id: 'su', page: 'architecture', value: units.length ? units.map(unit => t('overview.suLine', {
      name: unit.name, units: num(unit.count), n: num(unit.computeRacks),
    })).join(' · ') : t('workflow.overview.suMissing') },
    { id: 'space', page: 'site', value: t('workflow.overview.spaceValue', {
      halls, rooms: t('workflow.overview.supportSpaces', { n: num(projectSpaces(project).filter(space => !space.hallId).length) }),
      area: num(analysis.space.reduce((sum, space) => sum + space.areaM2, 0)),
    }) },
    { id: 'compute', page: 'layout', value: t('workflow.overview.computeValue', {
      racks: num(summary.racks), gpuRacks: t('overview.hero.gpuRacks', { n: num(summary.gpuRacks) }),
      gpus: num(summary.gpus), cdus: num(analysis.cooling.cdus.units),
    }) },
    { id: 'network', page: 'network', value: t('workflow.overview.networkValue', {
      topology: project.network.scaleOut.topology, missing: num(analysis.network.unconnectedLinks ?? 0),
    }) },
    { id: 'power', page: 'power', value: t(powerKey, {
      limit: num(facilityLimit / 1000, 2), assigned: num(budgetedHalls.length), total: num(project.halls.length),
      utility: num(power.utilityAvailableMVA, 2), design: num(summary.facilityMW, 2),
    }) },
    { id: 'cooling', page: 'cooling', value: t('workflow.overview.coolingValue', {
      cdu: findCatalogItem(project.cooling.cduCatalogId)?.name ?? project.cooling.cduCatalogId,
      crah: findCatalogItem(project.cooling.crahCatalogId)?.name ?? project.cooling.crahCatalogId,
    }) },
    { id: 'workload', page: 'workload', value: t('workflow.overview.workloadValue', { n: num(project.workloads.length) }) },
  ];
  const openConfiguration = (page: PageId) => {
    setPage(page);
    useApp.getState().setPanelWide(true);
  };

  return (
    <section className="dc-overview" data-dc-overview data-task-primary="overview" aria-labelledby="design-project-name">
      <header className="design-heading">
        <div>
          <h2 id="design-project-name">{project.name}</h2>
          <p>{[project.site.location, halls].filter(Boolean).join(' · ')}</p>
        </div>
        <button type="button" className="btn" data-ro-allow onClick={() => setPage('docs')}><Icon name="docs" />{t('shell.nav.docs')}</button>
      </header>

      <dl className="design-metrics" data-assistant-region="design-metrics">
        <div><dt>{t('overview.hero.totalGpus')}</dt><dd>{num(summary.gpus)}</dd>
          {!!summary.acceleratorChips && <dd className="design-metric-note">{t('overview.extraChips', { n: num(summary.acceleratorChips) })}</dd>}
        </div>
        <div><dt>{t('overview.installedRacks')}</dt><dd>{num(summary.racks)}</dd></div>
        <div><dt>{t('overview.designItLoad')}</dt><dd>{itLoad} <small>{powerUnit}</small></dd></div>
        <div><dt>{t('overview.usableStorage')}</dt><dd>{num(storage.usableTB, 2)} <small>TB</small></dd></div>
      </dl>

      <button type="button" className="design-review-link" data-severity={firstIssue?.severity ?? 'good'} data-ro-allow aria-haspopup="dialog"
        onClick={() => useProjectDialog.getState().open({ kind: 'validation', projectId: project.id })}>
        <StatusIcon severity={firstIssue?.severity ?? 'good'} />
        <span className="design-review-preview"><strong>{firstIssue ? t('overview.stat.errWarn', { e: num(summary.errors), w: num(summary.warnings) }) : t('overview.review.clear')}</strong>
          {firstIssue && <span>{msg(firstIssue)}</span>}
        </span>
        <span className="design-review-action">{t('overview.review.title')}<Icon name="chevron" size={15} /></span>
      </button>

      <div className="design-columns">
        <section className="design-configuration" aria-labelledby="design-configuration-heading">
          <h3 id="design-configuration-heading">{t('overview.configuration')}</h3>
          <table className="data dc-design-table" role="table" aria-labelledby="design-configuration-heading">
            <thead><tr><th scope="col">{t('workflow.overview.domain')}</th><th scope="col">{t('workflow.overview.current')}</th><th scope="col">{t('workflow.overview.action')}</th></tr></thead>
            <tbody role="rowgroup">{rows.map(row => {
              const area = t('workflow.overview.' + row.id);
              const action = t(row.id === 'compute' ? 'workflow.overview.placement' : 'workflow.overview.configuration');
              return <tr key={row.id} role="row">
                <th scope="row" role="rowheader">{area}</th>
                <td role="cell">{row.value}{row.id === 'compute' && <small>{t('workflow.su.storage')} {num(storage.racks)} · {num(storage.usableTB, 2)} TB</small>}</td>
                <td role="cell"><button type="button" className="design-text-link" data-ro-allow aria-label={area + ' · ' + action}
                  onClick={() => openConfiguration(row.page)}>{action}<Icon name="chevron" size={13} /></button></td>
              </tr>;
            })}</tbody>
          </table>
        </section>

        <div className="design-studies">
          {hall && hallPower && <section className="design-hall" data-overview-hall={hall.id}>
            <h3>{t('overview.hallLoad')}</h3>
            <p className="design-hall-name">{hall.name}</p>
            <div className="design-hall-reading"><strong>{fmtPower(hallPower.itKW)}</strong>
              <span>{hallPower.budgetKW > 0 ? t('overview.hallBudget', { budget: fmtPower(hallPower.budgetKW) }) : t('overview.hallNoBudget')}</span>
            </div>
            {hallPower.budgetKW > 0 && <><Meter ratio={hallPower.utilization} />
              <p className="design-hall-percent">{t('overview.hallUtilization', { n: num(hallPower.utilization * 100, 1) })}</p></>}
          </section>}
          {(inference || energy || storageGaps.length > 0) && <section className="design-results" data-dc-operating-results>
            <h3>{t('workflow.overview.operatingResults')}</h3>
            {inference && <div><button type="button" className="design-text-link" data-ro-allow onClick={() => openWorkloadResults(project.id, inference.job.id)}>
              {inference.job.name}<Icon name="chevron" size={14} /></button>
              <p>{t('workflow.overview.inferenceResult', { tpot: num(inference.result.tpotMs!, 1), target: num(inference.job.inference!.tpotSloMs, 1), served: num(inference.result.servedRequestsPerSec ?? 0, 2), demand: num(inference.job.inference!.requestsPerSec, 2) })}</p>
            </div>}
            {energy && <div><button type="button" className="design-text-link" data-ro-allow onClick={() => openSimulation('energy')}>{t('workflow.sim.energy')}<Icon name="chevron" size={14} /></button>
              <p>{t('workflow.overview.energyResult', { hour: energy.hour, draw: num(energy.facilityKW), limit: energy.gridLimitKW == null ? '—' : num(energy.gridLimitKW), unremoved: num(energy.unremovedKW) })}</p>
            </div>}
            {storageGaps.map(gap => <div key={gap.hallId}><button type="button" className="design-text-link" data-ro-allow onClick={() => {
              useApp.getState().setHall(gap.hallId);
              openConfiguration('layout');
            }}>{project.halls.find(h => h.id === gap.hallId)?.name}<Icon name="chevron" size={14} /></button>
              <p>{t('workflow.overview.storageGap', { capacity: num(gap.capacityShortTB, 1), bandwidth: num(gap.bandwidthShortGBps, 1) })}</p>
            </div>)}
          </section>}
          <section><h3>{t('shell.nav.simulation')}</h3>
            <div className="design-simulation-links">{SIMULATION_KINDS.map(kind => <button type="button" className="design-text-link" key={kind} data-ro-allow onClick={() => openSimulation(kind)}>
              {t('workflow.sim.' + kind)}<Icon name="chevron" size={13} />
            </button>)}</div>
          </section>
        </div>
      </div>
      <details className="dc-whatif" onToggle={e => setWhatIf(e.currentTarget.open)}><summary>{t('workflow.overview.whatif')}</summary>{whatIf && <WorkloadPanel mode="planning" />}</details>
    </section>
  );
}
