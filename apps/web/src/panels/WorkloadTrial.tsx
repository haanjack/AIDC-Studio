import { useState } from 'react';
import { takeShareDetailed, type Project, type WorkloadAnalysis, type WorkloadBlueprint, type WorkloadTrialRow } from '@aidc/core';
import { fmt2, fmtInt, fmtPct } from '../app/format.ts';
import { runWorkloadTrial, saveWorkloadTrial, updateTrial, useWorkloadTrials } from '../app/workloadTrials.ts';
import { useI18n, useT } from '../i18n/index.ts';
import { useApp } from '../store/appStore.ts';
import { StatusLabel } from '../ui/controls.tsx';
import { workloadTargetStatus } from './WorkloadTargets.tsx';

const format = (value?: number) => value != null && Number.isFinite(value) ? fmt2(value) : '–';

export function WorkloadTrial({ project, workload, current, peers, readOnly }: {
  project: Project;
  workload: WorkloadBlueprint;
  current: WorkloadAnalysis;
  peers: WorkloadBlueprint[];
  readOnly: boolean;
}) {
  const t = useT();
  const trial = useWorkloadTrials(state => state.trials[workload.id]);
  const [saveName, setSaveName] = useState('');
  const inf = workload.inference!;
  const active = trial?.result;
  const rates = trial?.rates ?? [0.5, 1, 2, 4].map(factor => Number((inf.requestsPerSec * factor).toPrecision(6))).join(', ');
  const clusterGpus = current.clusterGpus ?? 0;
  const required = current.gpusRequired ?? 0;
  const allocated = current.allocatedGpus ?? current.gpus;
  const canPreview = required > allocated && required <= clusterGpus;
  const otherChanges = active?.allocation?.flatMap((next, index) => {
    const previous = project.workloads[index];
    if (next.id === workload.id || next.gpuShare === previous?.gpuShare) return [];
    return [{ id: next.id, name: next.name, before: fmtPct(previous?.gpuShare ?? 0, 1), after: fmtPct(next.gpuShare, 1) }];
  }) ?? [];

  const compare = () => {
    const values = [...new Set(rates.split(',').map(value => Number(value.trim())))];
    if (values.length > 8 || values.some(value => !Number.isFinite(value) || value <= 0)) {
      updateTrial(workload.id, { error: t('workload.trial.invalidRates') });
      return;
    }
    runWorkloadTrial(workload, values.map(requestsPerSec => ({ ...workload, inference: { ...inf, requestsPerSec } })));
  };

  const preview = () => {
    const proposed = takeShareDetailed(peers, workload.id, required / clusterGpus, { clusterGpus });
    const byId = new Map(proposed.workloads.map(job => [job.id, job]));
    const candidate = byId.get(workload.id);
    if (candidate) runWorkloadTrial(workload, [candidate], project.workloads.map(job => byId.get(job.id) ?? job));
  };

  return <section className="workload-trial" data-workload-trial>
    <h4>{t('workload.trial.title')}</h4>
    <p className="hint">{t('workload.trial.basis', { rps: format(inf.requestsPerSec), gpus: fmtInt(allocated), input: fmtInt(inf.inputTokens), output: fmtInt(inf.outputTokens) })}</p>
    <div className="row wrap">
      <label>{t('workload.trial.rates')} <input data-ro-allow value={rates} disabled={trial?.running} onChange={event => updateTrial(workload.id, { rates: event.target.value, result: undefined, error: undefined })} /></label>
      <button className="btn sm" data-ro-allow disabled={trial?.running} onClick={compare}>{t('workload.trial.compare')}</button>
      {canPreview && <button className="btn sm" data-ro-allow disabled={trial?.running} onClick={preview}>{t('workload.trial.previewAllocation', { n: fmtInt(required) })}</button>}
    </div>
    {trial?.running && <p role="status">{t('workload.trial.running')}</p>}
    {trial?.error && <p role="alert">{trial.error}</p>}
    {active && <div className="workload-trial-results">
      <TrialTable rows={active.rows} />
      {otherChanges.length > 0 && <div className="hint">
        <p>{t('workload.trial.otherAllocations')}</p>
        <ul>{otherChanges.map(change => <li key={change.id}>{change.name} · {change.before} → {change.after}</li>)}</ul>
      </div>}
      {active.allocation && !readOnly && <button className="btn sm" onClick={() => {
        const allocation = useWorkloadTrials.getState().trials[workload.id]?.result?.allocation;
        if (allocation) useApp.getState().update(draft => { draft.workloads = structuredClone(allocation); });
      }}>{t('workload.trial.applyAllocation')}</button>}
      {!readOnly && <form className="row wrap workload-trial-save" onSubmit={event => {
        event.preventDefault();
        if (!saveWorkloadTrial(workload.id, saveName)) return;
        setSaveName('');
        requestAnimationFrame(() => document.getElementById('workload-trial-history')?.scrollIntoView({ block: 'nearest' }));
      }}>
        <label>{t('workload.trial.saveName')} <input value={saveName} maxLength={100} onChange={event => setSaveName(event.target.value)} /></label>
        <button className="btn sm" type="submit" disabled={!saveName.trim()}>{t('workload.trial.save')}</button>
      </form>}
    </div>}
  </section>;
}

function TrialTable({ rows }: { rows: WorkloadTrialRow[] }) {
  const t = useT();
  return <div className="workload-trial-table" role="region" aria-label={t('workload.trial.compare')} tabIndex={0}>
    <table className="data workload-targets">
      <thead><tr>{['target', 'served', 'status', 'basis', 'ttft', 'tpot', 'gpus', 'compute', 'network', 'power'].map(key => <th scope="col" key={key}>{t(`workload.trial.column.${key}`)}</th>)}</tr></thead>
      <tbody>{rows.map((row, index) => {
        const status = workloadTargetStatus(row.input, row);
        return <tr key={index}>
          <th scope="row">{format(row.input.requestsPerSec)}</th><td>{format(row.servedRequestsPerSec)}</td>
          <td><StatusLabel severity={status === 'met' ? 'good' : status === 'missed' || status === 'unverified' || status === 'evidenceUnverified' ? 'warning' : 'info'}>{t(`workload.sim.${status}`)}</StatusLabel></td>
          <td className="workload-trial-basis">{t(row.inferenceXEvidence ? `workload.sim.evidence.${row.inferenceXEvidence}` : `workload.sim.${row.basis}`)}
            {typeof row.benchmarkRunUrl === 'string' && row.benchmarkRunUrl.startsWith('https://github.com/SemiAnalysisAI/InferenceX/actions/runs/') && <> · <a href={row.benchmarkRunUrl} target="_blank" rel="noreferrer">{t('workload.trial.source')}</a></>}
          </td>
          <td>{format(row.ttftMs)}</td><td>{format(row.tpotMs)}</td><td>{fmtInt(row.poolGpus)} / {fmtInt(row.allocatedGpus)}</td>
          <td>{format(row.computeCapacity)}</td><td>{format(row.networkCapacity)}</td><td>{format(row.avgPowerKW)}</td>
        </tr>;
      })}</tbody>
    </table>
  </div>;
}

export function WorkloadTrialHistory({ project }: { project: Project }) {
  const { t, date } = useI18n();
  const [selection, setSelection] = useState<{ id: string; latest?: string }>();
  const runs = Array.isArray(project.workloadTrialRuns) ? project.workloadTrialRuns.filter(run =>
    typeof run?.id === 'string' && typeof run.name === 'string' && typeof run.workload?.name === 'string'
      && Array.isArray(run.rows) && run.rows.length && run.rows.every(row => row?.input)) : [];
  const latest = runs.at(-1);
  const run = (selection?.latest === latest?.id && runs.find(candidate => candidate.id === selection?.id)) || latest;
  const when = (value: string) => Number.isFinite(Date.parse(value)) ? date(value) : '–';
  if (!run) return null;
  const benchmark = run.benchmark;
  return <section className="workload-trial" id="workload-trial-history" data-workload-trial-history>
    <h4>{t('workload.trial.history')}</h4>
    <label className="field"><span>{t('workload.trial.historyName')}</span>
      <select value={run.id} onChange={event => setSelection({ id: event.target.value, latest: latest?.id })} data-ro-allow>
        {[...runs].reverse().map(entry => <option key={entry.id} value={entry.id}>{entry.name} · {when(entry.createdAt)}</option>)}
      </select>
    </label>
    <p className="hint">{run.workload.name} · {t('workload.trial.projectDate', { date: when(run.projectUpdatedAt), version: run.appVersion })}</p>
    <p className="hint" title={benchmark?.revision}>{benchmark?.fetchedAt
      ? t('workload.trial.benchmarkDate', { date: when(benchmark.fetchedAt) })
      : t(benchmark?.regressionTrainedAt ? 'workload.trial.importedBasis' : 'workload.trial.bundledBasis')}
      {benchmark?.regressionTrainedAt && <> · {t('workload.trial.regressionDate', { date: when(benchmark.regressionTrainedAt) })}</>}
    </p>
    <p className="hint">{t('workload.trial.basis', {
      rps: format(run.workload.inference?.requestsPerSec), gpus: fmtInt(run.rows[0].allocatedGpus),
      input: fmtInt(run.rows[0].input.inputTokens), output: fmtInt(run.rows[0].input.outputTokens),
    })}</p>
    <TrialTable rows={run.rows} />
  </section>;
}
