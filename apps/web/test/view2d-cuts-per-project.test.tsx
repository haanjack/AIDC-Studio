// @vitest-environment happy-dom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { createGpuExampleProject, createReferenceProject, rowGroupsFromEquipment, type DrawingCut, type Project } from '@aidc/core';
import { longSectionThroughRow } from '../src/view2d/cutTool.ts';
import { useApp } from '../src/store/appStore.ts';
import { createView2dSlice, type View2DSlice } from '../src/view2d/store.ts';
import { selectViewportMode } from '../src/viewport/selectMode.ts';
import { View2DPane } from '../src/view2d/View2DPane.tsx';
import { installView2dDom, installView2dEnv, pane, setView2dProject, settle } from './helpers/view2d-harness.ts';

// The sections (2D cuts) are per-user view state kept by hall id — and a hall id is unique only within a project: every
// bundled template has "hall-a". They were kept in one record whatever the project, so opening another project showed the
// first project's row sections as that hall's — at the first project's row stations — and Section mode made none for the new
// project's rows (it makes them only for a hall that has none). The cuts are kept per project now.
const A = createReferenceProject({ pods: 1 }).project;
const B = createGpuExampleProject('mi355x', 2048);
const HALL = 'hall-a';
const CUTS_KEY = 'aidc:view2d:cuts';
const archive = (): Record<string, { cuts: DrawingCut[]; activeCutId: string | null }> => JSON.parse(localStorage.getItem(CUTS_KEY) ?? '{}');

beforeAll(async () => { await installView2dEnv(); });
beforeEach(() => {
  localStorage.clear();
  installView2dDom();
  const st = useApp.getState();
  useApp.setState({ analysisPending: false, view2d: { ...st.view2d, mode: 'plan', cuts: [], activeCutId: null } } as typeof st);
});
afterEach(() => { cleanup(); delete (window as { __aidcView2d?: unknown }).__aidcView2d; });

/** the project opened the way the app opens one (through replaceProject), in Section mode with its rows' sections made */
async function openInSection(project: Project) {
  await act(async () => { useApp.getState().replaceProject(project, {}); });
  act(() => selectViewportMode('section'));
  return useApp.getState().view2d;
}
const rowCentres = (project: Project) => rowGroupsFromEquipment(HALL, project.equipment).map((row) => row.center).sort((a, b) => a - b);

describe('2D cuts are the project\'s', () => {
  it('a project opened in Section mode has its own rows\' sections, not the project before — and Section mode makes them', async () => {
    expect(rowCentres(A)).not.toEqual(rowCentres(B));
    const inA = await openInSection(A);
    expect(inA.cuts.length).toBe(rowCentres(A).length);
    expect(inA.cuts.every((cut) => cut.hallId === HALL && cut.kind === 'row-longitudinal')).toBe(true);

    // the user opens project B
    await act(async () => { useApp.getState().replaceProject(B, {}); });
    const opened = useApp.getState().view2d;
    expect(opened.mode).toBe('section');
    expect(opened.cuts).toEqual([]);
    expect(opened.activeCutId).toBeNull();

    // Digit3: with no cut in its hall, B's rows get their sections — at B's row stations
    act(() => selectViewportMode('section'));
    const inB = useApp.getState().view2d;
    expect(inB.cuts.map((cut) => cut.at).sort((a, b) => a - b)).toEqual(rowCentres(B));
    expect(inB.cuts.some((cut) => inA.cuts.some((mine) => mine.id === cut.id))).toBe(false);
    expect(inB.cuts.map((cut) => cut.id)).toContain(inB.activeCutId);
    expect(archive()[B.id].cuts.map((cut) => cut.id).sort()).toEqual(inB.cuts.map((cut) => cut.id).sort());
  });

  it('the section drawn for the project just opened is one of its own', async () => {
    await openInSection(A);
    await act(async () => { useApp.getState().replaceProject(B, {}); });
    act(() => selectViewportMode('section'));
    const inB = useApp.getState().view2d;
    (window as { __aidcView2d?: unknown }).__aidcView2d = {};
    render(<View2DPane showToolbar={false} />);
    await settle(300);
    const scene = pane().scene;
    expect(scene?.space).toBe('section');
    expect(scene?.hallId).toBe(HALL);
    expect(inB.cuts.map((cut) => cut.id)).toContain(scene?.cut?.id);
    expect(scene?.cut?.id).toBe(inB.activeCutId);
  });

  it('the sections of the project left are there when it is opened again — and only theirs', async () => {
    const inA = await openInSection(A);
    // one of the user's own, too
    let own: DrawingCut;
    act(() => { own = useApp.getState().view2d.addCut({ hallId: HALL, axis: 'x', at: 3.25, look: 1, depthM: 6 }); });
    const aCuts = [...inA.cuts, own!];
    await openInSection(B);
    const inB = useApp.getState().view2d;

    await act(async () => { useApp.getState().replaceProject(A, {}); });
    const back = useApp.getState().view2d;
    expect(back.cuts).toEqual(aCuts);
    expect(back.cuts.some((cut) => inB.cuts.some((theirs) => theirs.id === cut.id))).toBe(false);
    expect(back.activeCutId).toBe(own!.id);

    await act(async () => { useApp.getState().replaceProject(B, {}); });
    expect(useApp.getState().view2d.cuts).toEqual(inB.cuts);
  });

  it('a project whose sections were all deleted has none when it is opened again', async () => {
    await openInSection(A);
    for (const cut of [...useApp.getState().view2d.cuts]) act(() => useApp.getState().view2d.removeCut(cut.id));
    expect(useApp.getState().view2d.cuts).toEqual([]);
    expect(archive()).toEqual({});
    await openInSection(B);
    await act(async () => { useApp.getState().replaceProject(A, {}); });
    expect(useApp.getState().view2d.cuts).toEqual([]);
    expect(useApp.getState().view2d.activeCutId).toBeNull();
  });

  it('a project\'s cuts are kept from one session to the next, each under its own project', async () => {
    const inA = await openInSection(A);
    await openInSection(B);
    const inB = useApp.getState().view2d;
    // what the next session finds in storage
    const stored = archive();
    expect(Object.keys(stored).sort()).toEqual([A.id, B.id].sort());
    expect(stored[A.id].cuts).toEqual(inA.cuts);
    expect(stored[B.id].cuts).toEqual(inB.cuts);
    // and the view record no longer carries cuts: they are not one set
    expect(JSON.parse(localStorage.getItem('aidc:view2d') ?? '{}')).not.toHaveProperty('cuts');
  });

  it('opening a project restores the cut that was active, when it is in the hall opened', async () => {
    await openInSection(A);
    const made = useApp.getState().view2d.cuts;
    act(() => useApp.getState().view2d.set({ activeCutId: made[2].id }));
    await act(async () => { useApp.getState().replaceProject(B, {}); });
    await act(async () => { useApp.getState().replaceProject(A, {}); });
    expect(useApp.getState().view2d.activeCutId).toBe(made[2].id);
    // of another hall: none is active, as on changing halls
    act(() => useApp.getState().view2d.set({ activeCutId: null }));
    act(() => useApp.getState().view2d.addCut({ hallId: 'hall-b', axis: 'y', at: 5, look: 1, depthM: 6 }));
    const other = useApp.getState().view2d;
    expect(other.activeCutId).not.toBeNull();
    await act(async () => { useApp.getState().replaceProject(B, {}); });
    await act(async () => { useApp.getState().replaceProject(A, {}); });
    expect(useApp.getState().hallId).toBe(HALL);
    expect(useApp.getState().view2d.activeCutId).toBeNull();
    expect(useApp.getState().view2d.cuts).toEqual(other.cuts);
  });
});

describe('a hall with cuts and none active', () => {
  for (const mode of ['plan', 'section'] as const) {
    it(`in ${mode}: the last of them is active — Section does not say there is no section, and offer the row sections a second time`, async () => {
      const project = createReferenceProject({ pods: 1 }).project;
      setView2dProject(project);
      // the project reopened on a hall other than the one whose cut was active (see above): the hall has its row sections, none active
      let made: DrawingCut[] = [];
      act(() => { made = useApp.getState().view2d.addCuts(rowGroupsFromEquipment(HALL, project.equipment).map((row) => longSectionThroughRow(row))); });
      act(() => useApp.getState().view2d.set({ activeCutId: null, mode }));
      const view = render(<View2DPane showToolbar />);
      await settle(300);
      expect(made.length).toBeGreaterThan(1);
      expect(useApp.getState().view2d.activeCutId).toBe(made[made.length - 1].id);
      expect(useApp.getState().view2d.cuts).toEqual(made);
      expect(view.container.querySelector('[data-v2d-auto-section]')).toBeNull();
      expect(view.container.querySelector('[data-v2d-cutpicker]')?.textContent).not.toContain('—');
      if (mode === 'section') expect(pane().scene?.cut?.id).toBe(made[made.length - 1].id);
    });
  }

  it('with no cut in the hall, still offers to make the row sections — once', async () => {
    const project = createReferenceProject({ pods: 1 }).project;
    setView2dProject(project, { view2d: { ...useApp.getState().view2d, mode: 'section', cuts: [], activeCutId: null } });
    const rows = rowGroupsFromEquipment(HALL, project.equipment);
    const view = render(<View2DPane showToolbar={false} />);
    await settle();
    const button = view.container.querySelector('[data-v2d-auto-section]') as HTMLButtonElement | null;
    expect(button).not.toBeNull();
    fireEvent.click(button!);
    await settle(300);
    expect(useApp.getState().view2d.cuts).toHaveLength(rows.length);
    expect(useApp.getState().view2d.activeCutId).not.toBeNull();
    // they are made, and one is active: the offer is gone
    expect(view.container.querySelector('[data-v2d-auto-section]')).toBeNull();
  });
});

/** the slice on its own — a session's store: the app store's host as the slice uses it */
function session(projectId: string) {
  const host = {
    view2d: undefined as unknown as View2DSlice, project: { id: projectId }, hallId: HALL, analysis3dOpen: false,
    openAnalysis3D() {}, setHall(id: string) { host.hallId = id; },
  };
  host.view2d = createView2dSlice((fn) => { Object.assign(host, fn(host)); }, () => host);
  const open = (id: string, hallId = HALL) => { host.project = { id }; host.hallId = hallId; Object.assign(host, { view2d: host.view2d.forProject(id, hallId) }); };
  return { host, open };
}

describe('the cuts an earlier version kept', () => {
  const cut = (id: string, hallId = HALL): DrawingCut => ({ id, label: id.toUpperCase(), hallId, axis: 'x', at: 2, look: 1, depthM: 6 });
  const legacy = (cuts: DrawingCut[], activeCutId: string | null) => localStorage.setItem('aidc:view2d', JSON.stringify({ mode: 'plan', theme: 'paper', cuts, activeCutId }));

  it('all in the view record, whatever the project they were made in: taken as the last project\'s, and moved to its place', () => {
    const cuts = [cut('a-1'), cut('a-2'), cut('b-1', 'hall-b')];
    legacy(cuts, 'a-2');
    localStorage.setItem('aidc:lastProjectId', 'project-last');
    const { host, open } = session('project-first');
    expect(host.view2d.cuts).toEqual([]);
    open('project-first');
    expect(host.view2d.cuts).toEqual([]);
    open('project-last');
    expect(host.view2d.cuts).toEqual(cuts);
    expect(host.view2d.activeCutId).toBe('a-2');
    expect(host.view2d.theme).toBe('paper');
    // the record is the view's again: the next session does not take the cuts twice (after they were changed here)
    host.view2d.removeCut('a-1');
    expect(JSON.parse(localStorage.getItem('aidc:view2d') ?? '{}')).not.toHaveProperty('cuts');
    expect(archive()['project-last'].cuts.map((c) => c.id)).toEqual(['a-2', 'b-1']);
    // the next session: opened on another hall, the cut active in hall-a is not active there; and the store's own project
    // (a store starts on the reference template) is opened like any other
    const next = session('x');
    next.open('project-last', 'hall-b');
    expect(next.host.view2d.cuts.map((c) => c.id)).toEqual(['a-2', 'b-1']);
    expect(next.host.view2d.activeCutId).toBeNull();
    const same = session('project-last');
    same.open('project-last');
    expect(same.host.view2d.cuts.map((c) => c.id)).toEqual(['a-2', 'b-1']);
    expect(same.host.view2d.activeCutId).toBe('a-2');
  });

  it('with no project to give them to, they are let go', () => {
    legacy([cut('a-1')], 'a-1');
    const { host, open } = session('project-first');
    open('project-first');
    expect(host.view2d.cuts).toEqual([]);
    expect(archive()).toEqual({});
    expect(JSON.parse(localStorage.getItem('aidc:view2d') ?? '{}')).not.toHaveProperty('cuts');
  });

  it('a cut that lost its place in storage is not one: an unreadable archive gives no cuts, and a cut without a hall is left out', () => {
    localStorage.setItem(CUTS_KEY, '{not json');
    const { host, open } = session('x');
    open('p');
    expect(host.view2d.cuts).toEqual([]);
    localStorage.setItem(CUTS_KEY, JSON.stringify({ p: { cuts: [cut('ok'), { id: 'no-hall', label: 'X', axis: 'x', at: 1, look: 1 }, null], activeCutId: 'no-hall' } }));
    const other = session('x');
    other.open('p');
    expect(other.host.view2d.cuts.map((c) => c.id)).toEqual(['ok']);
    expect(other.host.view2d.activeCutId).toBeNull();
  });
});
