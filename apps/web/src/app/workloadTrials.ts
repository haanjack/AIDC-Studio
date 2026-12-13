import { create } from 'zustand';
import { projectIdFor, type WorkloadAnalysis, type WorkloadBlueprint, type WorkloadTrialRow, type WorkloadTrialRun } from '@aidc/core';
import webPkg from '../../package.json';
import { t } from '../i18n/index.ts';
import { isDesignOf, libraryCache, useApp } from '../store/appStore.ts';
import type { WorkloadStudyRequest } from '../workers/workloadStudy.worker.ts';

type TrialResult = Omit<WorkloadTrialRun, 'id' | 'name' | 'allocation'> & { allocation?: WorkloadBlueprint[] };
type Trial = { rates?: string; running?: boolean; error?: string; result?: TrialResult };

function comparisonRow(input: WorkloadBlueprint, result: WorkloadAnalysis): WorkloadTrialRow {
  const details = result.details;
  return {
    input: input.inference!,
    basis: result.inferenceXBasis ? 'inferenceXBaseline' : result.inferenceXRegression ? 'regression'
      : details?.calibrationApplied === 1 ? 'calibrated' : 'analytical',
    benchmarkRunUrl: result.inferenceXBasis?.runUrl,
    inferenceXEvidence: result.inferenceXEvidence,
    networkReadiness: result.networkReadiness,
    servedRequestsPerSec: result.servedRequestsPerSec,
    ttftMs: result.ttftMs,
    tpotMs: result.tpotMs,
    poolGpus: Number(details?.placedPoolGpus ?? result.gpus),
    allocatedGpus: result.allocatedGpus ?? result.gpus,
    computeCapacity: typeof details?.computeCapacityRequestsPerSec === 'number' ? details.computeCapacityRequestsPerSec : undefined,
    networkCapacity: details?.networkCapacityEstimated === 1 && typeof details.networkCapacityRequestsPerSec === 'number' ? details.networkCapacityRequestsPerSec : undefined,
    avgPowerKW: result.powerTrace.length ? result.avgPowerKW : undefined,
  };
}

const workers = new Map<string, Worker>();
export const useWorkloadTrials = create<{ trials: Record<string, Trial> }>(() => ({ trials: {} }));

export function updateTrial(id: string, value: Partial<Trial>) {
  useWorkloadTrials.setState(({ trials }) => ({ trials: { ...trials, [id]: { ...trials[id], ...value } } }));
}

export function runWorkloadTrial(workload: WorkloadBlueprint, alternatives: WorkloadBlueprint[], allocation?: WorkloadBlueprint[]) {
  const id = workload.id;
  if (workers.has(id)) return;
  const { project, benchmarkBaseline, benchmarkRevision } = useApp.getState();
  const dataset = benchmarkBaseline?.datasets[workload.presetId ?? ''];
  const benchmark = benchmarkBaseline ? {
    revision: benchmarkRevision, fetchedAt: dataset?.fetchedAt, sourceUrl: dataset?.sourceUrl,
    regressionTrainedAt: benchmarkBaseline.regression?.trainedAt,
  } : undefined;
  updateTrial(id, { running: true, error: undefined, result: undefined });
  let worker: Worker | undefined;
  try {
    const task = new Worker(new URL('../workers/workloadStudy.worker.ts', import.meta.url), { type: 'module' });
    worker = task;
    workers.set(id, task);
    const finish = (message: { results?: WorkloadAnalysis[]; error?: string }) => {
      if (workers.get(id) !== task) return;
      task.terminate();
      workers.delete(id);
      const rows = message.results?.length === alternatives.length ? message.results.map((result, index) => comparisonRow(alternatives[index], result)) : undefined;
      if (!rows) { updateTrial(id, { running: false, error: message.error || t('workload.trial.failed') }); return; }
      updateTrial(id, { running: false, result: {
        projectId: project.id, projectUpdatedAt: project.updatedAt, createdAt: new Date().toISOString(),
        appVersion: webPkg.version, workload, benchmark, rows, allocation,
      } });
    };
    task.onmessage = event => finish(event.data);
    task.onerror = event => finish({ error: event.message || 'workload trial worker failed' });
    task.onmessageerror = () => finish({ error: 'workload trial message decode failed' });
    task.postMessage({ kind: 'trial', project: allocation ? { ...project, workloads: allocation } : project, alternatives, library: libraryCache, benchmarkBaseline } satisfies WorkloadStudyRequest);
  } catch (cause) {
    worker?.terminate();
    workers.delete(id);
    updateTrial(id, { running: false, error: cause instanceof Error ? cause.message : String(cause) });
  }
}

export function saveWorkloadTrial(id: string, name: string): boolean {
  const result = useWorkloadTrials.getState().trials[id]?.result;
  if (!result || !name.trim()) return false;
  const { allocation, ...snapshot } = result;
  const saved = useApp.getState().update(project => {
    const run: WorkloadTrialRun = { ...snapshot, id: projectIdFor('trial'), name: name.trim(),
      ...(allocation ? { allocation: allocation.map(({ id, gpuShare }) => ({ workloadId: id, gpuShare })) } : {}) };
    project.workloadTrialRuns = [...(project.workloadTrialRuns ?? []), run];
  });
  if (saved) void useApp.getState().save();
  return saved;
}

// Trials belong to the exact design and benchmark input. Leaving a panel preserves them, and so does a record the app
// stores back into the project (a CFD snapshot, the document language): that is not a design change.
useApp.subscribe((state, previous) => {
  if ((state.project === previous.project || isDesignOf(state.project, previous.project)) && state.libraryVersion === previous.libraryVersion && state.benchmarkBaseline === previous.benchmarkBaseline) return;
  for (const worker of workers.values()) worker.terminate();
  workers.clear();
  if (Object.keys(useWorkloadTrials.getState().trials).length) useWorkloadTrials.setState({ trials: {} });
});
