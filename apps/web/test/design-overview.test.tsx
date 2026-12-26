// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { addHall, analyzeProject, createEmptyProject, createGpuExampleProject, summarizeStorage, type Issue, type Project } from '@aidc/core';
import { useSimulationNav } from '../src/app/simulationNav.ts';
import { openWorkloadResults, useWorkloadNav } from '../src/app/workloadNav.ts';
import { DataCenterOverview } from '../src/panels/DataCenterOverview.tsx';
import { OverviewPanel } from '../src/panels/OverviewPanel.tsx';
import { WorkloadPanel } from '../src/panels/WorkloadPanel.tsx';
import { useApp } from '../src/store/appStore.ts';
import { ReadOnlyFieldset } from '../src/ui/Collab.tsx';
import { ProjectDialogs, useProjectDialog } from '../src/ui/ProjectMenu.tsx';

const original = useApp.getState();
const workloadNav = useWorkloadNav.getState();
const simulationNav = useSimulationNav.getState();
afterEach(() => {
  cleanup();
  useProjectDialog.getState().close();
  useApp.setState(original);
  useWorkloadNav.setState(workloadNav);
  useSimulationNav.setState(simulationNav);
});

function loadProject(project: Project) {
  const analysis = analyzeProject(project);
  useApp.setState({ project, analysis, hallId: project.halls[0].id, uiLocale: 'en', atHome: false, page: 'overview',
    dirty: false, bootStatus: 'ready', projectLoading: null, serverOnline: false });
  return analysis;
}

it('keeps project totals when changing halls and distinguishes an unset budget from zero utilization', () => {
  const { project, hallId } = addHall(createGpuExampleProject('mi355x', 512), { name: 'Expansion' });
  project.halls[0].facilityPowerBudgetKW = 2200;
  delete project.halls[1].facilityPowerBudgetKW;
  project.halls[1].itPowerBudgetKW = 0;
  const analysis = loadProject(project);
  const view = render(<DataCenterOverview storage={summarizeStorage(project)} />);
  const metrics = view.container.querySelector('dl')!;
  const originalTotals = metrics.textContent;
  expect(view.getByRole('row', { name: /Power supply and sizing/ }).textContent).toContain('1 of 2 halls (2.2 MW combined)');
  expect(metrics.querySelector('dd')?.textContent).toBe(String(analysis.summary.gpus));
  expect(view.container.querySelector('[data-overview-hall] .meter')).not.toBeNull();
  act(() => useApp.getState().setHall(hallId));
  const hall = view.container.querySelector('[data-overview-hall]')!;
  expect(hall.getAttribute('data-overview-hall')).toBe(hallId);
  expect(hall.textContent).toContain('No IT power budget set');
  expect(hall.querySelector('.meter')).toBeNull();
  expect(metrics.textContent).toBe(originalTotals);
});

it('opens the exact workload behind a finding even with duplicate display names and a read-only project', () => {
  const project = createGpuExampleProject('mi355x', 512);
  const first = project.workloads[0];
  const second = { ...structuredClone(first), id: 'job-with-a-different-key', name: first.name };
  // At one request/s the shared replica can meet 1 ms. Only the busier job misses it.
  first.inference!.tpotSloMs = 1;
  second.inference!.tpotSloMs = 1;
  second.inference!.requestsPerSec = 7;
  project.workloads.push(second);
  const analysis = loadProject(project);
  expect(analysis.issues.some(i => i.id === 'workload-tpot-' + first.id)).toBe(false);
  const warning = analysis.issues.find(i => i.id === 'workload-tpot-' + second.id)!;
  expect(warning.workloadId).toBe(second.id);
  const view = render(<><ReadOnlyFieldset readOnly><DataCenterOverview storage={summarizeStorage(project)} /></ReadOnlyFieldset><ProjectDialogs /></>);
  fireEvent.click(view.getByRole('button', { name: /Design validation results/ }));
  const dialog = within(view.getByRole('dialog'));
  fireEvent.click(dialog.getByRole('button', { name: /^Warning / }));
  const row = dialog.getByText(warning.messageEn!).closest<HTMLElement>('.issue')!;
  fireEvent.click(within(row).getByRole('button', { name: 'View workload results' }));
  expect(useApp.getState()).toMatchObject({ page: 'simulation', panelCollapsed: false, dirty: false });
  expect(useSimulationNav.getState().kind).toBe('workload');
  expect(useWorkloadNav.getState()).toMatchObject({ projectId: project.id, selectedId: second.id });
  expect(view.queryByRole('dialog')).toBeNull();
});

it('shows all findings on demand and keeps equipment selection in the referenced hall', () => {
  const project = createGpuExampleProject('mi355x', 128);
  const { project: multi, hallId } = addHall(project, { name: 'West' });
  const rack = { ...structuredClone(multi.equipment[0]), id: 'west-rack', hallId };
  multi.equipment.push(rack);
  const analysis = loadProject(multi);
  const issues: Issue[] = Array.from({ length: 23 }, (_, i) => ({
    id: 'finding-' + i, domain: 'layout', severity: 'info', message: 'Finding ' + i, refs: [hallId, rack.id],
  }));
  useApp.setState({ analysis: { ...analysis, issues, summary: { ...analysis.summary, errors: 0, warnings: 0 } } });
  useProjectDialog.getState().open({ kind: 'validation', projectId: multi.id });
  const view = render(<ProjectDialogs />);
  expect(view.container.querySelectorAll('.issue')).toHaveLength(20);
  fireEvent.click(view.getByRole('button', { name: 'Show 3 more' }));
  expect(view.container.querySelectorAll('.issue')).toHaveLength(23);
  fireEvent.click(view.getByRole('button', { name: 'Error 0' }));
  expect(view.getByRole('status').textContent).toBe('No findings at this severity.');
  fireEvent.click(view.getByRole('button', { name: 'Info 23' }));
  fireEvent.click(view.getAllByRole('button', { name: 'Open Layout' })[0]);
  expect(useApp.getState()).toMatchObject({ page: 'layout', hallId, selection: [rack.id], dirty: false });
});

it('returns to results when the workload simulation is already open on another tab', () => {
  const project = createGpuExampleProject('mi355x', 128);
  loadProject(project);
  const view = render(<WorkloadPanel mode="simulation" />);
  const tabs = within(view.container.querySelector<HTMLElement>('.workload-simulation-nav')!);
  fireEvent.click(tabs.getAllByRole('tab')[2]);
  expect(view.container.querySelector('[data-workload-view="calibration"]')).not.toBeNull();
  act(() => openWorkloadResults(project.id, project.workloads[0].id));
  expect(view.container.querySelector('[data-workload-view="results"]')).not.toBeNull();
  expect(useWorkloadNav.getState().requestedSection).toBeNull();
});

it('shows token production on the workload results page for P/D inference', () => {
  const project = createGpuExampleProject('mi355x', 128);
  const workload = project.workloads[0];
  workload.inference!.disaggregated = true;
  loadProject(project);
  useApp.setState({ uiLocale: 'ko' });
  openWorkloadResults(project.id, workload.id);
  const view = render(<WorkloadPanel mode="simulation" />);
  expect(view.getByRole('region', { name: 'P/D 토큰 생산량' })).toBeTruthy();
  expect(view.container.querySelector('[data-pd-production]')?.textContent).toContain('누적 출력 토큰');
});

it('shows analysis progress and retries a failed analysis without reporting a pass', () => {
  const project = createEmptyProject();
  const retry = vi.fn();
  useApp.setState({ project, analysis: null, analysisError: null, analysisPending: true, uiLocale: 'en', runAnalysis: retry });
  const view = render(<OverviewPanel />);
  expect(view.getByRole('status').textContent).toMatch(/analy/i);
  expect(view.container.querySelector('.design-metrics')).toBeNull();
  act(() => useApp.setState({ analysisPending: false, analysisError: 'engine unavailable' }));
  expect(view.getByRole('status').textContent).toContain('engine unavailable');
  fireEvent.click(view.getByRole('button'));
  expect(retry).toHaveBeenCalledOnce();
});
