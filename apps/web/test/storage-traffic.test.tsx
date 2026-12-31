// @vitest-environment happy-dom
import { cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { analyzeNetwork, buildComputeInventory, createGpuExampleProject } from '@aidc/core';
import { StorageTrafficStudy } from '../src/panels/StorageTrafficStudy.tsx';
import { useApp } from '../src/store/appStore.ts';

const original = useApp.getState();
afterEach(() => { cleanup(); useApp.setState(original); vi.useRealTimers(); });

it('keeps the scenario in its project, workload and hall and permits read-only comparisons', () => {
  vi.useFakeTimers();
  const project = createGpuExampleProject('mi355x', 512);
  const workload = project.workloads[0], hall = project.halls[0];
  workload.inference!.disaggregated = true;
  const network = analyzeNetwork(project), nodes = buildComputeInventory(project).flatMap(s => s.nodes);
  const save = vi.fn(async () => undefined);
  useApp.setState({ project, uiLocale: 'en', serverOnline: false, previewProject: null, projectLoading: null, save });
  const view = render(<StorageTrafficStudy {...{ project, workload, hall, network, nodes }} readOnly={false} />);
  fireEvent.click(view.getByText('Load concurrent traffic example'));
  fireEvent.change(view.getByLabelText('Additional racks in proposal'), { target: { value: '2' } });
  fireEvent.change(view.getByLabelText('Additional read latency per request (ms)'), { target: { value: '4.5' } });
  expect(view.container.querySelectorAll('[data-storage-flow]')).toHaveLength(6);
  fireEvent.click(view.getByText('Save scenario to project'));
  expect(save).toHaveBeenCalledOnce();
  expect(view.container.querySelectorAll('[data-storage-serving] tbody tr')).toHaveLength(3);
  const restored = JSON.parse(JSON.stringify(useApp.getState().project)) as typeof project;
  expect(restored.workloads[0].storageScenarios).toMatchObject([{ hallId: hall.id, input: {
    readLatencyMs: 4.5, checkpointTB: 1, readers: 1, writers: 1, restorePct: 25, extraRacks: 2 } }]);
  view.unmount();
  const readOnly = render(<StorageTrafficStudy project={restored} workload={restored.workloads[0]} hall={hall}
    network={network} nodes={nodes} readOnly />);
  expect((readOnly.getByLabelText('Additional racks in proposal') as HTMLInputElement).value).toBe('2');
  expect(readOnly.queryByText('Save scenario to project')).toBeNull();
  fireEvent.change(readOnly.getByLabelText('Persistent storage path'), { target: { value: 'gds' } });
  expect(readOnly.getAllByText(/Requires NVIDIA GPU clients/).length).toBeGreaterThan(0);
  expect(restored.workloads[0].storageScenarios![0].input.backend).toBe('object');
});

it('shows KV break-even results from the selected hall in the P/D study', async () => {
  const { PdPowerStudy } = await import('../src/panels/PdPowerStudy.tsx');
  const { defaultStorageScenario } = await import('@aidc/core');
  const project = createGpuExampleProject('mi355x', 256);
  const workload = project.workloads[0], hall = project.halls[0];
  workload.storageScenarios = [{ hallId: hall.id, input: defaultStorageScenario(hall, workload) }];
  useApp.setState({ project, uiLocale: 'en' });
  const topology = { tp: 4, ep: 1, dp: 2, cp: 1, pp: 1 };
  const post = vi.fn();
  vi.stubGlobal('Worker', class {
    terminate() {}
    onmessage!: (event: unknown) => void;
    postMessage(data: unknown) {
      post(data);
      this.onmessage({ data: { report: { evaluated: 1, referenceGpus: [4, 4], sameBudget: {}, sameOutput: {},
        sweep: { prefill: topology, decode: topology, rows: [0, 50].map(hit => ({
          context: 3072, hit, maxOutput: 10240, meanKW: 20, commonOutput: 5120, commonKW: 18,
          ttftMs: 60, tpotMs: 20, readMs: hit ? 8 : 0, breakEvenMs: hit ? 20 : undefined,
        })) } } } });
    }
  });
  try {
    const view = render(<PdPowerStudy {...{ project, workload }} allocatedGpus={32}/>);
    fireEvent.change(view.getByRole('combobox'), { target: { value: hall.id } });
    fireEvent.click(view.getByText('Compare P/D power'));
    expect(post).toHaveBeenCalledWith(expect.objectContaining({ storageHallId: hall.id }));
    expect(view.container.querySelector('[data-kv-sweep]')?.textContent).toContain('Restore');
    expect(view.container.querySelectorAll('[data-kv-sweep] tbody tr').length).toBeGreaterThanOrEqual(2);
  } finally { vi.unstubAllGlobals(); }
});
