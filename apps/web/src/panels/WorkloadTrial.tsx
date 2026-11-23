import { useEffect, useRef, useState } from 'react';
import { takeShareDetailed, type InferenceXBaseline, type Project, type WorkloadAnalysis, type WorkloadBlueprint } from '@aidc/core';
import { fmt2, fmtInt, fmtPct } from '../app/format.ts';
import { useT } from '../i18n/index.ts';
import { libraryCache, useApp } from '../store/appStore.ts';
import { StatusLabel } from '../ui/controls.tsx';
import { workloadTargetStatus } from './WorkloadTargets.tsx';
import type { WorkloadStudyRequest } from '../workers/workloadStudy.worker.ts';

type TrialResult = {
  source: Project;
  baseline?: InferenceXBaseline;
  alternatives: WorkloadBlueprint[];
  results: WorkloadAnalysis[];
  allocation?: WorkloadBlueprint[];
};

const format = (value?: number) => value != null && Number.isFinite(value) ? fmt2(value) : '–';

export function WorkloadTrial({ project, workload, current, peers, readOnly }: {
  project: Project;
  workload: WorkloadBlueprint;
  current: WorkloadAnalysis;
  peers: WorkloadBlueprint[];
  readOnly: boolean;
}) {
  const t = useT();
  const benchmarkBaseline = useApp(state => state.benchmarkBaseline);
  const inf = workload.inference!;
  const [typed, setTyped] = useState<string>();
  const [result, setResult] = useState<TrialResult>();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const worker = useRef<Worker | undefined>(undefined);
  const active = result?.source === project && result.baseline === benchmarkBaseline ? result : undefined;
  const rates = typed ?? [0.5, 1, 2, 4].map(factor => Number((inf.requestsPerSec * factor).toPrecision(6))).join(', ');
  const clusterGpus = current.clusterGpus ?? 0;
  const required = current.gpusRequired ?? 0;
  const allocated = current.allocatedGpus ?? current.gpus;
  const canPreview = required > allocated && required <= clusterGpus;
  const otherChanges = active?.allocation?.flatMap((next, index) => {
    const previous = project.workloads[index];
    if (next.id === workload.id || next.gpuShare === previous.gpuShare) return [];
    return [{ id: next.id, name: next.name, before: fmtPct(previous.gpuShare, 1), after: fmtPct(next.gpuShare, 1) }];
  }) ?? [];

  useEffect(() => {
    setLoading(false);
    setResult(undefined);
    setError('');
    return () => {
      worker.current?.terminate();
      worker.current = undefined;
    };
  }, [project, workload.id, benchmarkBaseline]);

  const run = (alternatives: WorkloadBlueprint[], allocation?: WorkloadBlueprint[]) => {
    setLoading(true);
    setError('');
    setResult(undefined);
    try {
      const task = new Worker(new URL('../workers/workloadStudy.worker.ts', import.meta.url), { type: 'module' });
      worker.current = task;
      const finish = (message: { results?: WorkloadAnalysis[]; error?: string }) => {
        task.terminate();
        if (worker.current !== task) return;
        worker.current = undefined;
        setLoading(false);
        if (useApp.getState().project !== project || useApp.getState().benchmarkBaseline !== benchmarkBaseline) return;
        if (message.results) setResult({ source: project, baseline: benchmarkBaseline, alternatives, results: message.results, allocation });
        else setError(message.error || t('workload.trial.failed'));
      };
      task.onmessage = ({ data }) => finish(data);
      task.onerror = event => finish({ error: event.message });
      task.postMessage({ kind: 'trial', project: allocation ? { ...project, workloads: allocation } : project, alternatives, library: libraryCache, benchmarkBaseline } satisfies WorkloadStudyRequest);
    } catch (cause) {
      worker.current?.terminate();
      worker.current = undefined;
      setLoading(false);
      setError(cause instanceof Error ? cause.message : t('workload.trial.failed'));
    }
  };

  const compare = () => {
    const values = [...new Set(rates.split(',').map(value => Number(value.trim())))];
    if (values.length > 8 || values.some(value => !Number.isFinite(value) || value <= 0)) {
      setError(t('workload.trial.invalidRates'));
      return;
    }
    run(values.map(requestsPerSec => ({ ...workload, inference: { ...inf, requestsPerSec } })));
  };

  const preview = () => {
    const proposed = takeShareDetailed(peers, workload.id, required / clusterGpus, { clusterGpus });
    const byId = new Map(proposed.workloads.map(job => [job.id, job]));
    const candidate = byId.get(workload.id);
    if (candidate) run([candidate], project.workloads.map(job => byId.get(job.id) ?? job));
  };

  return <section className="workload-trial" data-workload-trial>
    <h4>{t('workload.trial.title')}</h4>
    <p className="hint">{t('workload.trial.basis', { rps: format(inf.requestsPerSec), gpus: fmtInt(allocated), input: fmtInt(inf.inputTokens), output: fmtInt(inf.outputTokens) })}</p>
    <div className="row wrap">
      <label>{t('workload.trial.rates')} <input data-ro-allow value={rates} disabled={loading} onChange={event => { setTyped(event.target.value); setResult(undefined); setError(''); }} /></label>
      <button className="btn sm" data-ro-allow disabled={loading} onClick={compare}>{t('workload.trial.compare')}</button>
      {canPreview && <button className="btn sm" data-ro-allow disabled={loading} onClick={preview}>{t('workload.trial.previewAllocation', { n: fmtInt(required) })}</button>}
    </div>
    {loading && <p role="status">{t('workload.trial.running')}</p>}
    {error && <p role="alert">{error}</p>}
    {active && <div className="workload-trial-results">
      <div className="workload-trial-table" role="region" aria-label={t('workload.trial.compare')} tabIndex={0}><table className="workload-targets">
        <thead><tr>{['target', 'served', 'status', 'basis', 'ttft', 'tpot', 'gpus', 'compute', 'network', 'power'].map(key => <th scope="col" key={key}>{t(`workload.trial.column.${key}`)}</th>)}</tr></thead>
        <tbody>{active.results.map((row, i) => {
          const scenario = active.alternatives[i].inference!;
          const status = workloadTargetStatus(scenario, row);
          return <tr key={scenario.requestsPerSec}>
            <th scope="row">{format(scenario.requestsPerSec)}</th><td>{format(row.servedRequestsPerSec)}</td>
            <td><StatusLabel severity={status === 'met' ? 'good' : status === 'missed' || status === 'unverified' || status === 'evidenceUnverified' ? 'warning' : 'info'}>{t(`workload.sim.${status}`)}</StatusLabel></td>
            <td>{t(row.inferenceXEvidence ? `workload.sim.evidence.${row.inferenceXEvidence}`
              : row.inferenceXBasis ? 'workload.sim.inferenceXBaseline'
              : row.inferenceXRegression ? 'workload.sim.regression'
              : row.details?.calibrationApplied === 1 ? 'workload.sim.calibrated' : 'workload.sim.analytical')}</td>
            <td>{format(row.ttftMs)}</td><td>{format(row.tpotMs)}</td><td>{fmtInt(Number(row.details?.placedPoolGpus ?? row.gpus))} / {fmtInt(row.allocatedGpus ?? row.gpus)}</td>
            <td>{format(typeof row.details?.computeCapacityRequestsPerSec === 'number' ? row.details.computeCapacityRequestsPerSec : undefined)}</td>
            <td>{format(row.details?.networkCapacityEstimated === 1 && typeof row.details.networkCapacityRequestsPerSec === 'number' ? row.details.networkCapacityRequestsPerSec : undefined)}</td>
            <td>{row.powerTrace.length ? format(row.avgPowerKW) : '–'}</td>
          </tr>;
        })}</tbody>
      </table></div>
      {otherChanges.length > 0 && <div className="hint">
        <p>{t('workload.trial.otherAllocations')}</p>
        <ul>{otherChanges.map(change => <li key={change.id}>{change.name} · {change.before} → {change.after}</li>)}</ul>
      </div>}
      {active.allocation && !readOnly && <button className="btn sm" onClick={() => {
        if (useApp.getState().project !== active.source || useApp.getState().benchmarkBaseline !== active.baseline) return;
        useApp.getState().update(draft => { draft.workloads = structuredClone(active.allocation!); });
      }}>{t('workload.trial.applyAllocation')}</button>}
    </div>}
  </section>;
}
