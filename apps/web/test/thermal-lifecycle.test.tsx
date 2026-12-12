// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createReferenceProject } from '../../../packages/core/src/index.ts';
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
  const project = createReferenceProject({ pods: 1, racksPerRow: 1, calibrate: false }).project;
  const thermal = useApp.getState().thermal;
  useApp.setState({ project, hallId: project.halls[0].id, serverOnline: false, previewProject: null, thermal: { ...thermal, status: 'idle', inputKey: null, jobId: null, result: null, metrics: null, scenarios: [], history: [], options: { hallId: project.halls[0].id, cellSize: .5, loadFactor: 1 } } });
});
afterEach(() => { useApp.getState().cancelThermal(); vi.clearAllTimers(); vi.useRealTimers(); vi.unstubAllGlobals(); });

it('ignores a completed result delivered after cancellation', () => {
  useApp.getState().startThermal(); const worker = FakeWorker.instances[0];
  useApp.getState().cancelThermal(); worker.finish();
  expect(worker.terminated).toBe(true); expect(useApp.getState().thermal).toMatchObject({ status: 'cancelled', jobId: null, result: null });
});

it('invalidates settings edits, rejects old errors, and saves only cloned completed inputs', () => {
  useApp.getState().startThermal(); const old = FakeWorker.instances[0];
  useApp.getState().saveThermalScenario('unfinished'); expect(useApp.getState().thermal.scenarios).toHaveLength(0);
  useApp.getState().setThermalOptions({ supplyAirC: 26 }); old.finish();
  expect(useApp.getState().thermal.result).toBeNull();
  useApp.getState().startThermal(); const current = FakeWorker.instances[1];
  old.onerror?.({ message: 'late error' }); expect(useApp.getState().thermal.status).toBe('running');
  current.finish(); expect(useApp.getState().thermal.status).toBe('done');
  useApp.getState().saveThermalScenario('completed');
  const state = useApp.getState().thermal;
  expect(state.scenarios[0].options).toEqual(state.result!.options); expect(state.scenarios[0].options).not.toBe(state.result!.options); expect(state.scenarios[0].metrics).not.toBe(state.result!.metrics);
  useApp.getState().setThermalOptions({ supplyAirC: 28 });
  expect(useApp.getState().thermal.result).toBeNull(); expect(state.scenarios[0].options.supplyAirC).toBe(26);
});

it('invalidates an in-flight or completed field when the design changes', () => {
  useApp.getState().startThermal(); const worker = FakeWorker.instances[0];
  useApp.getState().update(p => { p.equipment[0].position.x += .1; }); worker.finish();
  expect(worker.terminated).toBe(true); expect(useApp.getState().thermal).toMatchObject({ status: 'idle', result: null });
  useApp.getState().startThermal(); FakeWorker.instances[1].finish();
  expect(useApp.getState().thermal.status).toBe('done');
  useApp.getState().update(p => { p.cooling.supplyAirC += 1; });
  expect(useApp.getState().thermal.result).toBeNull();
});

it('preserves the running numerical field when only cable colour conventions change', () => {
  useApp.getState().startThermal(); const worker = FakeWorker.instances[0];
  useApp.getState().update(p => { p.cableColorCodes = { oob: { color: '#123456', meaning: 'Management' } }; p.halls[0].cableColorCodes = { roce: { color: '#abcdef' } }; });
  expect(worker.terminated).toBe(false);
  worker.finish(); expect(useApp.getState().thermal.status).toBe('done');
  const completed = useApp.getState().thermal.completed!;
  expect(completed.result).toBe(useApp.getState().thermal.result);
  expect(completed.inputs.project.cableColorCodes).not.toEqual(useApp.getState().project.cableColorCodes);
  expect(completed.inputs.project).toEqual(worker.request.project);
  expect(completed.inputs.options).toEqual(worker.request.options);
  expect(completed.inputs.library).toEqual(worker.request.library);
  expect(Object.isFrozen(completed.inputs.project)).toBe(true);
});

it('clears thermal scenarios, job state and running workers when replacing the active project', () => {
  useApp.getState().startThermal();
  FakeWorker.instances[0].finish();
  useApp.getState().saveThermalScenario('project-a-case');
  expect(useApp.getState().thermal.scenarios).toHaveLength(1);
  useApp.getState().startThermal();
  const running = FakeWorker.instances[1];
  const next = { ...structuredClone(useApp.getState().project), id: 'project-b', name: 'Project B' };
  useApp.getState().replaceProject(next);
  expect(running.terminated).toBe(true);
  expect(useApp.getState().thermal).toMatchObject({ status: 'idle', jobId: null, inputKey: null, error: null, scenarios: [], result: null });
});
