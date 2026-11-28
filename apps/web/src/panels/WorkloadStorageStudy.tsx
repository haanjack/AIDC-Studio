import { useMemo, useState } from 'react';
import { hallStorageAccess, inferenceWeightGB, simulateStorageIo, workloadComputeNodes,
  type Project, type ProjectAnalysis, type WorkloadBlueprint } from '@aidc/core';
import { useI18n } from '../i18n/index.ts';
import { useApp } from '../store/appStore.ts';
import { StorageTrafficStudy } from './StorageTrafficStudy.tsx';

export function WorkloadStorageStudy({ project, analysis, workload, hallIds, readOnly }: {
  project: Project; analysis: ProjectAnalysis; workload: WorkloadBlueprint; hallIds?: string[]; readOnly: boolean;
}) {
  const { t, num } = useI18n();
  const update = useApp(state => state.update);
  const libraryVersion = useApp(state => state.libraryVersion);
  const nodes = useMemo(() => workloadComputeNodes(project, analysis, workload),
    [project, analysis, workload, libraryVersion]);
  const rackIds = useMemo(() => new Set(nodes.map(node => node.rackId)), [nodes]);
  const halls = project.halls.filter(hall => !hallIds?.length || hallIds.includes(hall.id));
  const [selected, setSelected] = useState('');
  const hall = halls.find(item => item.id === selected) ?? halls[0];
  if (!hall) return null;
  return <><StorageStudyForHall key={hall.id} project={project} workload={workload} hall={hall} halls={halls}
    onHall={setSelected} structureVersion={libraryVersion} rackIds={rackIds}
    onApply={readOnly || !workload.training ? undefined : seconds => update(draft => {
      const training = draft.workloads.find(item => item.id === workload.id)?.training;
      if (training) training.checkpointDurationS = seconds;
    })} t={t} num={num} />
    <StorageTrafficStudy key={JSON.stringify([project.id, workload.id, hall.id])} project={project} workload={workload}
      hall={hall} nodes={nodes} network={analysis.network} readOnly={readOnly} />
  </>;
}

function StorageStudyForHall({ project, workload, hall, halls, onHall, onApply, structureVersion, rackIds, t, num }: {
  project: Project; workload: WorkloadBlueprint; hall: Project['halls'][number]; halls: Project['halls'];
  onHall: (id: string) => void; onApply?: (seconds: number) => void; structureVersion: number;
  rackIds: ReadonlySet<string>;
  t: ReturnType<typeof useI18n>['t']; num: ReturnType<typeof useI18n>['num'];
}) {
  const access = useMemo(() => hallStorageAccess(project, hall.id, rackIds),
    [project, hall.id, rackIds, structureVersion]);
  const [input, setInput] = useState(() => ({ startupGB: workload.inference ? inferenceWeightGB(workload) : 0,
    checkpointTB: hall.storageRequirements?.checkpointTB ?? 0, simultaneousJobs: hall.storageRequirements?.concurrentJobs ?? 1,
    checkpointCopies: hall.storageRequirements?.replicas ?? 1, backgroundGBps: 0 }));
  const [measured, setMeasured] = useState('');
  const estimate = simulateStorageIo(access, { ...input, measuredGBps: measured.trim() ? Number(measured) : undefined });
  const duration = (seconds: number | null) => seconds === null ? t('workload.storage.blocked')
    : seconds >= 60 ? `${num(seconds / 60, 1)} min` : `${num(seconds, 1)} s`;
  const canApply = estimate.checkpointWriteS != null && estimate.checkpointWriteS > 0;

  return <section className="rehearsal-workspace" data-workload-storage>
    <div className="cable-heading"><div><h3>{t('workload.storage.title')}</h3><p className="hint">{t('workload.storage.path', {
      fabric: t(`workload.storage.${access.fabric}`), bandwidth: num(access.ratedGBps, 1), hall: hall.name,
    })}</p></div>
    {halls.length > 1 && <select data-ro-allow aria-label={t('workload.rehearsal.hall')} value={hall.id}
      onChange={e => onHall(e.target.value)}>{halls.map(option => <option key={option.id} value={option.id}>{option.name}</option>)}</select>}</div>
    <div className="rehearsal-fields" data-ro-allow>
      {(['startupGB', 'checkpointTB', 'simultaneousJobs', 'checkpointCopies', 'backgroundGBps'] as const).map(field => {
        const count = field === 'simultaneousJobs' || field === 'checkpointCopies';
        return <label key={field}>{t(`workload.storage.${field}`)}
          <input type="number" min={count ? 1 : 0} step={count ? 1 : 'any'} value={input[field]} onChange={e => {
            const value = Number(e.target.value);
            const next = count ? Math.max(1, Math.trunc(value)) : Math.max(0, value);
            if (count ? Number.isSafeInteger(next) : Number.isFinite(next)) setInput(current => ({ ...current, [field]: next }));
          }} /></label>;
      })}
      <label>{t('workload.storage.measured')}<input type="number" min="0" step="any" inputMode="decimal"
        value={measured} placeholder={t('workload.storage.optional')} onChange={e => {
          const value = Number(e.target.value);
          if (Number.isFinite(value) && value >= 0) setMeasured(e.target.value);
        }} /></label>
    </div>
    <dl className="rehearsal-metrics">
      <div><dt>{t('workload.storage.startup')}</dt><dd>{duration(estimate.coldStartS)}</dd></div>
      <div><dt>{t('workload.storage.write')}</dt><dd>{duration(estimate.checkpointWriteS)}</dd></div>
      <div><dt>{t('workload.storage.restore')}</dt><dd>{duration(estimate.checkpointRestoreS)}</dd></div>
    </dl>
    {onApply && <div className="row wrap">
      <button className="btn sm" disabled={!canApply} onClick={() => { if (canApply) onApply(estimate.checkpointWriteS!); }}>{t('workload.storage.apply')}</button>
      <span className="hint">{t('workload.storage.current', { time: duration(workload.training!.checkpointDurationS) })}</span>
    </div>}
    <p className="hint">{t('workload.storage.basis', { rate: num(estimate.usableGBps, 1) })}</p>
  </section>;
}
