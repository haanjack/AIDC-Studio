// @vitest-environment happy-dom
import { afterEach, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createGpuExampleProject, scalableUnitDraft, type GpuExampleId } from '@aidc/core';
import { ScalableUnitWorkspace } from '../src/panels/ScalableUnitWorkspace.tsx';
import { useApp, storeHooks } from '../src/store/appStore.ts';

import { applyProposal, designAnswer } from '../src/app/designAssistant.ts';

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
  const {project,hallId} = useApp.getState();
  const model = scalableUnitDraft(project, hallId).services.management.catalogId;
  expect(view.container.querySelector('[data-rack-catalog-id]')?.getAttribute('data-rack-catalog-id')).toBe(model);
});


it('rejects fractional and out-of-bounds quantities without rounding the draft', () => {
  show('mi355x-amd', 512);
  for (const [name, bad, original] of [
    ['SU instances to deploy', '2.5', '2'], ['SU instances to deploy', '401', '2'],
    ['Storage racks · Per SU', '-1', '0'], ['Storage racks · Hall shared', '101', '1'],
  ]) {
    const input = screen.getByLabelText<HTMLInputElement>(name);
    edit(name, bad);
    fireEvent.blur(input);
    expect(input.value).toBe(original);
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(total('Storage')).toBe('1');
  }
});

it('applies a reviewed proposal to the visible draft only, including other edits, then hands off the real layout', () => {
  const view = show('mi355x-amd', 512);
  edit('Storage racks · Per SU', '1');
  const before = useApp.getState().project;
  const reply = designAnswer({ ...useApp.getState(), uiLocale: 'ko' }, 'Please set 4 SU at the compute')!;
  expect(reply.text).toMatch(/변경안/);
  expect(reply.text).toContain('1,024');
  act(() => { applyProposal(reply.proposal!); });
  expect(screen.getByLabelText<HTMLInputElement>('SU instances to deploy').value).toBe('4');
  expect(total('Storage')).toBe('5');
  expect(useApp.getState().project).toBe(before);
  expect(applyProposal(reply.proposal!)).toContain('changed');
  fireEvent.click(view.container.querySelector('[data-su-layout]')!);
  expect(useApp.getState().pendingGeneratorSetup).toMatchObject({ pods: 4, services: { storageRacks: 5 } });
  expect(useApp.getState().project.equipment).toEqual(before.equipment);
});

it('preserves quantities when the request is ambiguous, stale, locked or outside the design limits', () => {
  show('helios-mi455x', 1008);
  const ask = (q: string) => designAnswer(useApp.getState(), q);
  for (const q of ['set 0 SU','set 401 SUs','set 2.5 SU','set 201 SUs', 'set 1 rack per SU',
    'SU를 2개에서 4개로 설정해줘', 'Do not set 4 SU', 'add 4 SUs']) expect(ask(q)?.proposal).toBeUndefined();
  expect(ask('4 SU')?.text).toContain('4,032');
  const proposal = ask('Set 1 CPU rack per SU')!.proposal!;
  const prior = storeHooks.isReadOnly;
  try {
    storeHooks.isReadOnly = () => true;
    expect(applyProposal(proposal)).toContain('editable');
  } finally { storeHooks.isReadOnly = prior; }
  edit('Storage racks · Per SU', '2');
  expect(applyProposal(proposal)).toContain('changed');
  expect(total('CPU')).toBe('1');
});

it('omits unused cooling controls on an air-cooled design', () => {
  const view = show('dgx-b300', 576);
  expect(view.container.querySelector('[data-su-air-only]')).not.toBeNull();
  expect(screen.queryByLabelText('CDU sizing')).toBeNull();
});
