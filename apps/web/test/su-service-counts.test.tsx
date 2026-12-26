// @vitest-environment happy-dom
import { afterEach, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createGpuExampleProject, type GpuExampleId } from '@aidc/core';
import { ScalableUnitWorkspace } from '../src/panels/ScalableUnitWorkspace.tsx';
import { useApp } from '../src/store/appStore.ts';

const initial = useApp.getState();
afterEach(() => { cleanup(); useApp.setState(initial); });

function show(model: GpuExampleId, gpus: number) {
  const project = createGpuExampleProject(model, gpus);
  useApp.setState({ ...initial, bootStatus: 'ready', uiLocale: 'en', serverOnline: false,
    atHome: false, page: 'architecture', project, hallId: project.halls[0].id });
  return render(<ScalableUnitWorkspace />);
}
const edit = (name: string, value: string) =>
  fireEvent.change(screen.getByLabelText(name), { target: { value } });
const total = (role: string) => screen.getByLabelText(role + ' racks · Total').textContent;

it('counts hall services once, includes per-SU additions immediately and hands the same totals to Layout', () => {
  const view = show('mi355x-amd', 512);
  const installed = useApp.getState().project.equipment;
  expect(screen.getByLabelText<HTMLInputElement>('SU instances to deploy').value).toBe('2');
  expect(screen.getAllByText('Shared only')).toHaveLength(3);
  edit('Storage racks · Per SU', '1');
  expect(total('Storage')).toBe('3');
  edit('SU instances to deploy', '4');
  expect(total('Storage')).toBe('5');
  expect(total('CPU')).toBe('1');
  expect(total('Management')).toBe('1');
  expect(screen.getByRole('radio', { name: 'Storage · 5' })).toBeTruthy();
  edit('CPU racks · Hall shared', '0');
  expect(total('CPU')).toBe('0');
  expect(screen.getByText('Not included')).toBeTruthy();
  fireEvent.click(view.container.querySelector('[data-su-layout]')!);
  const state = useApp.getState();
  expect(state.pendingGeneratorSetup?.services).toMatchObject({ storageRacks: 5, cpuRacks: 0, mgmtRacks: 1 });
  expect(state.project.equipment).toEqual(installed);
});

it('previews the management rack from a Helios plan and keeps a dedicated count across edits', () => {
  const view = show('helios-mi455x', 1008);
  edit('Management racks · Hall shared', '0');
  edit('Management racks · Per SU', '1');
  edit('SU instances to deploy', '2');
  expect(total('Management')).toBe('2');
  fireEvent.click(screen.getByRole('radio', { name: 'Mgmt · 2' }));
  const select = screen.getByLabelText<HTMLSelectElement>('Management racks · Equipment model');
  expect(view.container.querySelector('[data-rack-catalog-id]')?.getAttribute('data-rack-catalog-id')).toBe(select.value);
});
