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
  expect(view.container.querySelectorAll('[data-storage-flow]')).toHaveLength(6);
  fireEvent.click(view.getByText('Save scenario to project'));
  expect(save).toHaveBeenCalledOnce();
  expect(view.container.querySelectorAll('[data-storage-serving] tbody tr')).toHaveLength(3);
  const restored = JSON.parse(JSON.stringify(useApp.getState().project)) as typeof project;
  expect(restored.workloads[0].storageScenarios).toMatchObject([{ hallId: hall.id, input: {
    checkpointTB: 1, readers: 1, writers: 1, restorePct: 25, extraRacks: 2 } }]);
  view.unmount();
  const readOnly = render(<StorageTrafficStudy project={restored} workload={restored.workloads[0]} hall={hall}
    network={network} nodes={nodes} readOnly />);
  expect((readOnly.getByLabelText('Additional racks in proposal') as HTMLInputElement).value).toBe('2');
  expect(readOnly.queryByText('Save scenario to project')).toBeNull();
  fireEvent.change(readOnly.getByLabelText('Persistent storage path'), { target: { value: 'gds' } });
  expect(readOnly.getAllByText(/Requires NVIDIA GPU clients/).length).toBeGreaterThan(0);
  expect(restored.workloads[0].storageScenarios![0].input.backend).toBe('object');
});
