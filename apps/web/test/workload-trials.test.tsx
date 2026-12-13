// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { createGpuExampleProject, type WorkloadAnalysis } from '@aidc/core';
import { WORKLOAD_TEMPLATES } from '../src/app/derived.ts';
import { useApp } from '../src/store/appStore.ts';
import { useWorkloadTrials } from '../src/app/workloadTrials.ts';
import { WorkloadTrial, WorkloadTrialHistory } from '../src/panels/WorkloadTrial.tsx';

const original = useApp.getState();
afterEach(() => {
  cleanup();
  useApp.setState(original);
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('keeps a trial across panel mounts and stores a named project result with the benchmark revision', () => {
  vi.useFakeTimers();
  const workers: TestWorker[] = [];
  class TestWorker {
    onmessage?: (message: { data: unknown }) => void;
    postMessage = vi.fn();
    terminate = vi.fn();
    constructor() { workers.push(this); }
  }
  vi.stubGlobal('Worker', TestWorker);
  const project = createGpuExampleProject('mi355x', 128);
  const workload = WORKLOAD_TEMPLATES.find(template => template.key === 'inference-deepseek-r1')!.make();
  project.workloads = [workload];
  const save = vi.fn(async () => undefined);
  useApp.setState({ project, uiLocale: 'en', serverOnline: false, previewProject: null, projectLoading: null, save,
    benchmarkBaseline: { datasets: {} }, benchmarkRevision: 'snapshot-1' });
  const current: WorkloadAnalysis = {
    workloadId: workload.id, gpus: 128, clusterGpus: 128, servedRequestsPerSec: 30, ttftMs: 500, tpotMs: 20,
    avgPowerKW: 80, peakPowerKW: 100, energyMWh: 12, energyCostUSD: 100, powerTrace: [], notes: [],
  };
  const panel = () => <WorkloadTrial project={project} workload={workload} current={current} peers={[workload]} readOnly={false} />;
  const first = render(panel());
  fireEvent.click(first.getByRole('button', { name: 'Compare request rates' }));
  first.unmount();
  expect(workers[0].terminate).not.toHaveBeenCalled();
  act(() => workers[0].onmessage?.({ data: { results: Array.from({ length: 4 }, () => current) } }));

  const second = render(panel());
  expect(second.container.querySelectorAll('tbody tr')).toHaveLength(4);
  fireEvent.change(second.getByLabelText('Comparison name'), { target: { value: 'Peak hour' } });
  fireEvent.click(second.getByRole('button', { name: 'Save comparison' }));
  expect(save).toHaveBeenCalledOnce();
  const persisted = JSON.parse(JSON.stringify(useApp.getState().project)) as typeof project;
  expect(persisted.workloadTrialRuns?.[0]).toMatchObject({
    name: 'Peak hour', projectUpdatedAt: project.updatedAt, benchmark: { revision: 'snapshot-1' },
  });
  second.unmount();

  const history = render(<WorkloadTrialHistory project={persisted} />);
  expect(history.getByRole('option').textContent).toContain('Peak hour');
  expect(history.container.querySelectorAll('tbody tr')).toHaveLength(4);
});
it('keeps the comparisons when a CFD snapshot is stored into the project, and drops them on a design edit', () => {
  vi.useFakeTimers();
  const workers: { onmessage?: (message: { data: unknown }) => void }[] = [];
  class WorkerStub {
    onmessage?: (message: { data: unknown }) => void;
    postMessage = vi.fn();
    terminate = vi.fn();
    constructor() { workers.push(this); }
  }
  vi.stubGlobal('Worker', WorkerStub);
  const project = createGpuExampleProject('mi355x', 128);
  const workload = WORKLOAD_TEMPLATES.find(template => template.key === 'inference-deepseek-r1')!.make();
  project.workloads = [workload];
  useApp.setState({ project, uiLocale: 'en', serverOnline: false, previewProject: null, projectLoading: null, save: vi.fn(async () => undefined),
    benchmarkBaseline: { datasets: {} }, benchmarkRevision: 'snapshot-1' });
  const current: WorkloadAnalysis = {
    workloadId: workload.id, gpus: 128, clusterGpus: 128, servedRequestsPerSec: 30, ttftMs: 500, tpotMs: 20,
    avgPowerKW: 80, peakPowerKW: 100, energyMWh: 12, energyCostUSD: 100, powerTrace: [], notes: [],
  };
  const view = render(<WorkloadTrial project={project} workload={workload} current={current} peers={[workload]} readOnly={false} />);
  fireEvent.click(view.getByRole('button', { name: 'Compare request rates' }));
  view.unmount();
  act(() => workers[0].onmessage?.({ data: { results: Array.from({ length: 4 }, () => current) } }));
  expect(Object.keys(useWorkloadTrials.getState().trials)).toHaveLength(1);

  // a CFD snapshot stored back into the project is not a design change
  act(() => { useApp.getState().update((d) => { d.thermalSnapshots = [{ hallId: d.halls[0].id }] as never; }, { history: false }); });
  expect(Object.keys(useWorkloadTrials.getState().trials)).toHaveLength(1);

  // a design edit is
  act(() => { useApp.getState().update((d) => { d.name = 'edited after the comparisons'; }); });
  expect(useWorkloadTrials.getState().trials).toEqual({});
});
