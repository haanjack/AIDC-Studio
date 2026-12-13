// @vitest-environment happy-dom
// Store-level contract of hall removal × thermal state: the store actions (update / removeHall / undo / redo / setHall) must keep
// `hallId`, `thermal.options.hallId`, the selection and the 2D cut in step. The undo stash itself is covered by
// apps/server/test/backlog-t3.test.ts; this file drives the actions, which is where the hall switch actually happens.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act } from '@testing-library/react';
import { createReferenceProject, duplicateHall, removeHall as removeHallFromProject } from '../../../packages/core/src/index.ts';
import type { ThermalResult, ThermalWorkerRequest } from '../../../packages/thermal/src/index.ts';
import { useApp, storeHooks } from '../src/store/appStore.ts';

class FakeWorker {
  static instances: FakeWorker[] = [];
  request!: Extract<ThermalWorkerRequest, { type: 'run' }>;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror: ((event: { message: string }) => void) | null = null;
  terminated = false;
  constructor() { FakeWorker.instances.push(this); }
  postMessage(request: typeof this.request) { this.request = structuredClone(request); }
  terminate() { this.terminated = true; }
  finish() { this.onmessage?.({ data: { type: 'done', jobId: this.request.jobId, result: output(this.request) } }); }
}
function output(request: FakeWorker['request']): ThermalResult {
  return { options: structuredClone(request.options), grid: { nx: 1, ny: 1, nz: 1, cellSize: 1, origin: { x: 0, y: 0, z: 0 } }, temperature: new Float32Array([24]), velocity: new Float32Array([1, 0, 0]), solid: new Uint8Array(1), metrics: { step: 1, residual: .001, converged: true, elapsedMs: 1, racks: [], coolers: [], maxInletC: 24, avgInletC: 24, rciHi: 100, rciLo: 100, rti: 100, shi: 0, airHeatKW: 1, removedKW: 1, balanceError: 0, hotspots: [] } };
}

beforeEach(() => {
  vi.useFakeTimers(); vi.stubGlobal('Worker', FakeWorker); FakeWorker.instances = []; storeHooks.beforeEdit = undefined;
  let project = createReferenceProject({ pods: 1, racksPerRow: 1, calibrate: false }).project;
  if (project.halls.length < 2) project = duplicateHall(project, project.halls[0].id).project;
  useApp.setState({
    project, hallId: project.halls[0].id, hallWorkspaces: {}, serverOnline: false, previewProject: null, dirty: false, selection: [], past: [], future: [],
    thermal: { ...useApp.getState().thermal, status: 'idle', inputKey: null, jobId: null, result: null, metrics: null, scenarios: [], history: [], completed: null, error: null,
      options: { hallId: project.halls[0].id, cellSize: .5, loadFactor: 1 } },
  });
  useApp.getState().view2d.set({ mode: 'plan', activeCutId: null, cuts: [] });
});
afterEach(() => { useApp.getState().cancelThermal(); vi.clearAllTimers(); vi.useRealTimers(); vi.unstubAllGlobals(); });

/** A completed CFD result for the first hall, with one of its racks selected and one of its cuts active. */
function solvedFirstHall() {
  const state = useApp.getState();
  const [removed] = state.project.halls;
  const rack = state.project.equipment.find((item) => item.hallId === removed.id)!;
  useApp.setState({ selection: [rack.id] });
  state.view2d.set({ mode: 'section', activeCutId: 'cut-a', cuts: [{ id: 'cut-a', label: 'A–A', hallId: removed.id, axis: 'x', at: 2, look: 1 }] });
  act(() => state.startThermal());
  FakeWorker.instances.at(-1)!.finish();
  expect(useApp.getState().thermal).toMatchObject({ status: 'done', options: { hallId: removed.id } });
  return { removed, next: useApp.getState().project.halls[1], rack };
}

it('removing the active hall moves the thermal target, the selection and the 2D cut to the next hall', () => {
  const { removed, next } = solvedFirstHall();
  act(() => useApp.getState().removeHall(removed.id));
  expect(useApp.getState()).toMatchObject({ hallId: next.id, thermal: { status: 'idle', result: null, options: { hallId: next.id } } });
  expect(useApp.getState().selection).toEqual([]);
  expect(useApp.getState().view2d.activeCutId).toBeNull();
  // the next run targets the hall on screen (it used to fail with "Experiment hall is missing": the removed hall stayed the thermal target)
  const runs = FakeWorker.instances.length;
  act(() => useApp.getState().startThermal());
  expect(FakeWorker.instances).toHaveLength(runs + 1);
  expect(FakeWorker.instances.at(-1)!.request.options.hallId).toBe(next.id);
  expect(useApp.getState().thermal.status).toBe('running');
});

it('a plain update() that drops the active hall keeps the thermal target in step', () => {
  const { removed, next } = solvedFirstHall();
  act(() => useApp.getState().update((draft) => { Object.assign(draft, removeHallFromProject(draft, removed.id)); }));
  expect(useApp.getState()).toMatchObject({ hallId: next.id, thermal: { result: null, options: { hallId: next.id } } });
  expect(useApp.getState().selection).toEqual([]);
});

it('undo brings the removed hall and its thermal result back together; redo drops both again', () => {
  const { removed, next } = solvedFirstHall();
  act(() => useApp.getState().removeHall(removed.id));
  expect(useApp.getState().thermal.result).toBeNull();
  act(() => useApp.getState().undo());
  const undone = useApp.getState();
  expect(undone.hallId).toBe(removed.id);
  expect(undone.thermal).toMatchObject({ status: 'done', options: { hallId: removed.id } });
  expect(undone.thermal.result?.options.hallId).toBe(removed.id);
  act(() => useApp.getState().redo());
  expect(useApp.getState()).toMatchObject({ hallId: next.id, thermal: { status: 'idle', result: null, options: { hallId: next.id } } });
});

it('undo after a run in another hall meanwhile keeps that hall on screen (the restored result was not the one applied)', () => {
  const { removed, next } = solvedFirstHall();
  act(() => useApp.getState().removeHall(removed.id));
  act(() => useApp.getState().startThermal()); FakeWorker.instances.at(-1)!.finish();
  expect(useApp.getState().thermal).toMatchObject({ status: 'done', options: { hallId: next.id } });
  act(() => useApp.getState().undo());
  expect(useApp.getState().project.halls.some((hall) => hall.id === removed.id)).toBe(true);
  expect(useApp.getState()).toMatchObject({ hallId: next.id, thermal: { options: { hallId: next.id } } });
});

it('removing a hall that is not on screen neither switches halls nor touches the selection', () => {
  const { removed, next, rack } = solvedFirstHall();
  act(() => useApp.getState().removeHall(next.id));
  const state = useApp.getState();
  expect(state.hallId).toBe(removed.id);
  expect(state.thermal.options.hallId).toBe(removed.id);
  expect(state.selection).toEqual([rack.id]);
  expect(state.project.halls.map((hall) => hall.id)).toEqual([removed.id]);
});

it('undoing the removal while a study runs in the next hall ends that study — worker included — and shows the restored result', () => {
  const { removed, next } = solvedFirstHall();
  act(() => useApp.getState().removeHall(removed.id));
  act(() => useApp.getState().startThermal());
  const running = FakeWorker.instances.at(-1)!;
  expect(useApp.getState().thermal).toMatchObject({ status: 'running', options: { hallId: next.id } });

  act(() => useApp.getState().undo());
  // the thermal state holds one status: the restored result takes the screen, so the run cannot continue beside it
  expect(running.terminated).toBe(true);
  expect(useApp.getState().thermal).toMatchObject({ status: 'done', jobId: null, options: { hallId: removed.id } });
  // a message of the ended run changes nothing
  running.finish();
  expect(useApp.getState().thermal).toMatchObject({ status: 'done', jobId: null, options: { hallId: removed.id } });

  // an undo that restores no result (the hall is removed again, an edit in the next hall is undone) leaves a running study alone
  act(() => useApp.getState().redo());
  expect(useApp.getState().thermal.status).toBe('idle');
  act(() => useApp.getState().startThermal());
  const kept = FakeWorker.instances.at(-1)!;
  act(() => useApp.getState().update((d) => { d.name = 'named'; }));
  act(() => useApp.getState().undo());
  expect(kept.terminated).toBe(false);
  expect(useApp.getState().thermal).toMatchObject({ status: 'running', jobId: kept.request.jobId });
});
