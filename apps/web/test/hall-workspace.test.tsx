// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createReferenceProject } from '../../../packages/core/src/index.ts';
import { useApp, storeHooks } from '../src/store/appStore.ts';
import { HallTabs, useHallDialog } from '../src/ui/HallMenu.tsx';
import { useCollab } from '../src/app/collab.ts';

beforeEach(() => {
  const project = createReferenceProject({ pods: 1, calibrate: false }).project;
  localStorage.clear();
  storeHooks.beforeEdit = undefined;
  useCollab.setState({ lock: null, mine: false });
  useHallDialog.setState({ dialog: null });
  useApp.setState({ project, hallId: project.halls[0].id, hallWorkspaces: {}, page: 'cooling', uiLocale: 'en', serverOnline: false, dirty: false, selection: [], past: [], future: [] });
});
afterEach(() => cleanup());

describe('hall workspace navigation', () => {
  it('changes halls with tab keys while preserving the current task and project data', () => {
    const before = JSON.stringify(useApp.getState().project);
    const { getAllByRole } = render(<HallTabs />);
    const tabs = getAllByRole('tab');
    expect(tabs.length).toBeGreaterThan(1);
    tabs[0].focus();
    fireEvent.keyDown(tabs[0], { key: 'ArrowRight' });
    expect(tabs[1].getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(tabs[1]);
    expect(tabs[0].tabIndex).toBe(-1);
    expect(useApp.getState().page).toBe('cooling');
    expect(useApp.getState().dirty).toBe(false);
    expect(JSON.stringify(useApp.getState().project)).toBe(before);
    fireEvent.keyDown(tabs[1], { key: 'Home' });
    expect(document.activeElement).toBe(tabs[0]);
    fireEvent.keyDown(tabs[0], { key: 'ArrowLeft' });
    expect(document.activeElement).toBe(tabs.at(-1));
  });

  it('restores each hall’s selection and view without bringing another hall’s cut or thermal results', () => {
    const state = useApp.getState();
    const [a, b] = state.project.halls;
    const equipment = state.project.equipment.find((item) => item.hallId === a.id)!;
    useApp.setState({ selection: [equipment.id], cameraPreset: 'top', cameraMode: 'fly' });
    state.view2d.set({ mode: 'section', split: true, activeCutId: 'a-cut', cuts: [{ id: 'a-cut', label: 'A–A', hallId: a.id, axis: 'x', at: 2, look: 1 }], depth: 'wall' });
    useApp.setState({ thermal: { ...useApp.getState().thermal, status: 'running', jobId: 'outgoing-job', history: [{ step: 1, residual: 0.1, maxInletC: 27 }] } });
    act(() => state.setHall(b.id));
    expect(useApp.getState().selection).toEqual([]);
    expect(useApp.getState().view2d.activeCutId).toBeNull();
    expect(useApp.getState().thermal).toMatchObject({ status: 'idle', jobId: null, metrics: null, result: null, history: [], options: { hallId: b.id } });
    useApp.getState().view2d.set({ mode: 'plan', split: false });
    useApp.getState().setCamera('iso');
    act(() => state.setHall(a.id));
    expect(useApp.getState()).toMatchObject({ selection: [equipment.id], cameraPreset: 'top', cameraMode: 'fly', view2d: { mode: 'section', split: true, activeCutId: 'a-cut', depth: 'wall' } });
    act(() => state.setHall(b.id));
    expect(useApp.getState().view2d).toMatchObject({ mode: 'plan', split: false });
  });

  it('ignores an invalid hall and filters deleted equipment out of a restored selection', () => {
    const state = useApp.getState();
    const [a, b] = state.project.halls;
    const selected = state.project.equipment.find((item) => item.hallId === a.id)!;
    state.setSelection([selected.id]);
    state.setHall(b.id);
    useApp.setState({ project: { ...state.project, equipment: state.project.equipment.filter((item) => item.id !== selected.id) } });
    state.setHall('missing-hall');
    expect(useApp.getState().hallId).toBe(b.id);
    state.setHall(a.id);
    expect(useApp.getState().selection).toEqual([]);
  });

  it('allows tab navigation while edits are locked and disables hall creation', () => {
    useApp.setState({ serverOnline: true });
    useCollab.setState({ lock: { holder: 'Other user', acquiredAt: '', expiresAt: '' }, mine: false });
    const { getAllByRole, container } = render(<HallTabs />);
    const tabs = getAllByRole('tab');
    fireEvent.click(tabs[1]);
    expect(useApp.getState().hallId).toBe(useApp.getState().project.halls[1].id);
    expect(container.querySelector<HTMLButtonElement>('[data-hall-add]')!.disabled).toBe(true);
  });

  it('keeps a valid active tab when undoing creation or redoing removal', () => {
    const state = useApp.getState();
    const project = state.project;
    const added = { ...project.halls[0], id: 'temporary-hall', name: 'Temporary hall' };
    const expanded = { ...project, halls: [...project.halls, added] };
    useApp.setState({ project: expanded, hallId: added.id, past: [project] });
    act(() => state.undo());
    expect(useApp.getState().hallId).toBe(project.halls[0].id);
    act(() => state.redo());
    act(() => state.setHall(added.id));
    useApp.setState({ future: [project] });
    act(() => state.redo());
    expect(useApp.getState().hallId).toBe(project.halls[0].id);
    expect(useApp.getState().page).toBe('cooling');
  });
});

describe('undo after a hall was added', () => {
  const halls = () => useApp.getState().project.halls.map((h) => h.id).join(',');

  it('goes back to the hall that was on screen before it was added — not to the first one', () => {
    const project = useApp.getState().project;
    act(() => useApp.getState().setHall(project.halls[1].id));
    const added = useApp.getState().addHall()!;
    expect(useApp.getState().hallId).toBe(added);
    act(() => useApp.getState().undo());
    expect(halls()).toBe(project.halls.map((h) => h.id).join(','));
    expect(useApp.getState().hallId).toBe(project.halls[1].id);
  });

  it('goes back to the hall that was on screen before a hall was duplicated', () => {
    const project = useApp.getState().project;
    act(() => useApp.getState().setHall(project.halls[1].id));
    const copy = useApp.getState().duplicateHall(project.halls[0].id, false)!;
    expect(useApp.getState().hallId).toBe(copy);
    act(() => useApp.getState().undo());
    expect(halls()).toBe(project.halls.map((h) => h.id).join(','));
    expect(useApp.getState().hallId).toBe(project.halls[1].id);
  });

  it('falls back to the first hall when the hall that was on screen is not in the restored project either', () => {
    const project = useApp.getState().project;
    // nothing recorded for the snapshot
    const unrecorded = structuredClone(project);
    useApp.setState({ project: { ...unrecorded, halls: [...unrecorded.halls, { ...unrecorded.halls[0], id: 'temporary-hall' }] }, hallId: 'temporary-hall', past: [unrecorded], future: [] });
    act(() => useApp.getState().undo());
    expect(useApp.getState().hallId).toBe(project.halls[0].id);
    // recorded, but that hall is not part of the project any more
    useApp.setState({ hallId: 'gone-hall' });
    useApp.getState().addHall();
    act(() => useApp.getState().undo());
    expect(useApp.getState().hallId).toBe(project.halls[0].id);
    expect(useApp.getState().project.halls.some((h) => h.id === useApp.getState().hallId)).toBe(true);
  });
});
