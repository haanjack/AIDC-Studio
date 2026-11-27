// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, waitFor, within } from '@testing-library/react';
import { addHall, createEmptyProject, createReferenceProject, evaluateDesignComparison, removeHall } from '@aidc/core';
import { afterEach, expect, it, vi } from 'vitest';
import { api } from '../src/app/api.ts';
import { collabApi } from '../src/app/collab.ts';
import { DesignComparison } from '../src/panels/DesignComparison.tsx';
import { useApp } from '../src/store/appStore.ts';
import type { DesignComparisonRequest, DesignComparisonResponse } from '../src/workers/designComparison.worker.ts';

const initial = useApp.getState();

afterEach(() => {
  cleanup();
  useApp.setState(initial);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function captureWorkers() {
  const workers: TestWorker[] = [];
  class TestWorker {
    input?: DesignComparisonRequest;
    onmessage?: (event: { data: DesignComparisonResponse }) => void;
    terminate = vi.fn();
    constructor() { workers.push(this); }
    postMessage(input: DesignComparisonRequest) { this.input = input; }
  }
  vi.stubGlobal('Worker', TestWorker);
  return workers;
}

it('keeps the chosen designs and result across panel mounts without inserting a shared power limit', () => {
  const workers = captureWorkers();
  const project = createEmptyProject();
  project.halls[0].facilityPowerBudgetKW = 1_000;
  useApp.setState({ project, uiLocale: 'en', serverOnline: false, hallId: project.halls[0].id, dirty: false });

  const first = render(<DesignComparison />);
  expect(first.getByLabelText<HTMLInputElement>('Shared power limit (kW)').value).toBe('');
  fireEvent.change(first.getByRole('combobox', { name: 'Design B' }), { target: { value: 'current' } });
  fireEvent.change(first.getByLabelText('Outdoor air (°C)'), { target: { value: '30' } });
  fireEvent.click(first.getByRole('button', { name: 'Run comparison' }));
  const worker = workers[0];
  const input = worker.input!;
  expect(input.conditions).toMatchObject({ outdoorC: 30, facilityLimitKW: undefined });

  first.unmount();
  expect(worker.terminate).not.toHaveBeenCalled();
  const result = evaluateDesignComparison(input.sides[0], input.conditions);
  act(() => worker.onmessage?.({ data: { results: [result, result] } }));

  const reopened = render(<DesignComparison />);
  expect(reopened.getByRole<HTMLSelectElement>('combobox', { name: 'Design B' }).value).toBe('current');
  expect(reopened.getByLabelText<HTMLInputElement>('Outdoor air (°C)').value).toBe('30');
  expect(reopened.getByRole('row', { name: /Applied facility power limit/ }).textContent).toContain('1,000 kW');
  expect(workers).toHaveLength(1);
});

it('runs again with the latest saved project and displays the revision it used', async () => {
  const workers = captureWorkers();
  const active = createEmptyProject();
  let remote = createEmptyProject();
  remote = { ...remote, id: 'remote-comparison', name: 'Remote comparison', updatedAt: '2026-11-27T02:00:00.000Z' };
  remote.halls[0].facilityPowerBudgetKW = 9.5;
  vi.spyOn(collabApi, 'listVersions').mockResolvedValue({ status: 200, body: [] });
  vi.spyOn(api, 'inspectComparisonSource').mockImplementation(async (_id, revision) => (
    revision === remote.updatedAt ? { revision } : { revision: remote.updatedAt, project: remote }
  ));
  useApp.setState({ project: active, uiLocale: 'en', serverOnline: true, hallId: active.halls[0].id, projects: [remote] });

  const page = render(<DesignComparison />);
  fireEvent.change(page.getByRole('combobox', { name: 'Design B' }), { target: { value: `p/${remote.id}` } });
  const run = () => page.getByRole<HTMLButtonElement>('button', { name: 'Run comparison' });
  await waitFor(() => expect(run().disabled).toBe(false));
  fireEvent.click(run());
  await waitFor(() => expect(workers).toHaveLength(1));
  const complete = (index: number) => {
    const task = workers[index];
    const request = task.input!;
    const results = request.sides.map(side => evaluateDesignComparison(side, request.conditions)) as [ReturnType<typeof evaluateDesignComparison>, ReturnType<typeof evaluateDesignComparison>];
    act(() => task.onmessage?.({ data: { results } }));
  };
  complete(0);
  expect(page.getByRole('row', { name: /Applied facility power limit/ }).textContent).toContain('9.5 kW');

  remote = { ...remote, updatedAt: '2026-11-27T03:00:00.000Z', halls: [{ ...remote.halls[0], facilityPowerBudgetKW: 95 }] };
  fireEvent.click(run());
  await waitFor(() => expect(workers).toHaveLength(2));
  expect(workers[1].input?.sides[1].project.updatedAt).toBe(remote.updatedAt);
  complete(1);
  expect(page.getByRole('row', { name: /Applied facility power limit/ }).textContent).toContain('95 kW');
  expect(page.getByLabelText('Design revisions used in this comparison').querySelector(`time[datetime="${remote.updatedAt}"]`)).not.toBeNull();
});

it('requires explicit reselection when the refreshed design no longer contains the chosen hall', async () => {
  const workers = captureWorkers();
  const active = createEmptyProject();
  const expansion = addHall(createEmptyProject(), { name: 'Selected expansion hall' });
  let remote = expansion.project;
  vi.spyOn(collabApi, 'listVersions').mockResolvedValue({ status: 200, body: [] });
  vi.spyOn(api, 'inspectComparisonSource').mockImplementation(async () => ({ revision: String(remote.halls.length), project: remote }));
  useApp.setState({ project: active, uiLocale: 'en', serverOnline: true, hallId: active.halls[0].id, projects: [remote] });
  const page = render(<DesignComparison />);
  const run = () => page.getByRole<HTMLButtonElement>('button', { name: 'Run comparison' });
  fireEvent.change(page.getByRole('combobox', { name: 'Design B' }), { target: { value: `p/${remote.id}` } });
  const hall = () => page.getByRole<HTMLSelectElement>('combobox', { name: 'Hall for design B' });
  await waitFor(() => expect(hall()).toBeTruthy());
  fireEvent.change(hall(), { target: { value: expansion.hallId } });
  fireEvent.click(run());
  await waitFor(() => expect(workers).toHaveLength(1));
  expect(workers[0].input?.sides[1].hallId).toBe(expansion.hallId);
  const request = workers[0].input!;
  const result = evaluateDesignComparison(request.sides[0], request.conditions);
  act(() => workers[0].onmessage?.({ data: { results: [result, result] } }));

  remote = removeHall(remote, expansion.hallId);
  fireEvent.click(run());
  await waitFor(() => expect(page.getByRole('alert').textContent).toContain('The selected hall is no longer in this design'));
  expect(workers).toHaveLength(1);
  await waitFor(() => expect(run().disabled).toBe(true));
  fireEvent.change(hall(), { target: { value: remote.halls[0].id } });
  fireEvent.click(run());
  await waitFor(() => expect(workers).toHaveLength(2));
  expect(workers[1].input?.sides[1].hallId).toBe(remote.halls[0].id);
});

it('shows zero GPUs for an empty hall in a project with GPU racks', () => {
  const result = addHall(createReferenceProject().project, { name: 'Empty expansion hall' });
  useApp.setState({ project: result.project, uiLocale: 'en', hallId: result.project.halls[0].id });
  const page = render(<DesignComparison />);
  fireEvent.change(page.getByRole('combobox', { name: 'Design B' }), { target: { value: 'current' } });
  fireEvent.change(page.getByRole('combobox', { name: 'Hall for design B' }), { target: { value: result.hallId } });
  expect(within(page.getByRole('article', { name: 'Design B' })).getByText('0 GPUs')).toBeTruthy();
});
