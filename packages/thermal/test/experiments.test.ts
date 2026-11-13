import { expect, it, vi } from 'vitest';
import { createReferenceProject, resolveCatalog, withCatalog } from '../../core/src/index.ts';
import { buildThermalCase, runThermal, captureExperiment, experimentDigest, thermalContextKey, buildExperimentCases, ThermalExperimentSession, type ExperimentInputs, type ThermalOptions, type ThermalResult } from '../src/index.ts';

function fixture() {
  const project = createReferenceProject({ pods: 1, racksPerRow: 1, calibrate: false }).project;
  const options: ThermalOptions = { hallId: project.halls[0].id, cellSize: .5, loadFactor: .7, supplyAirC: 24, maxSteps: 100, tolerance: .01 };
  return { project, options };
}
function result(inputs: ExperimentInputs): ThermalResult {
  return { options: structuredClone(inputs.options), grid: { nx: 1, ny: 1, nz: 1, cellSize: 1, origin: { x: 0, y: 0, z: 0 } }, temperature: new Float32Array([24]), velocity: new Float32Array([1, 0, 0]), solid: new Uint8Array(1), metrics: { step: 1, residual: .001, converged: true, elapsedMs: 1, racks: [], coolers: [], maxInletC: 24, avgInletC: 24, rciHi: 100, rciLo: 100, rti: 100, shi: 0, airHeatKW: 1, removedKW: 1, balanceError: 0, hotspots: [] } };
}

it('captures frozen exact inputs and a stable SHA256 across key order and catalog reloads', async () => {
  const { project, options } = fixture(), captured = captureExperiment(project, options);
  const before = await experimentDigest(captured);
  project.equipment[0].position.x += 3; options.loadFactor = .1;
  expect(await experimentDigest(captured)).toBe(before); expect(before).toMatch(/^[a-f0-9]{64}$/);
  expect(() => { captured.project.equipment[0].position.x = 9; }).toThrow();
  expect(await experimentDigest({ ...captured, options: { ...captured.options } })).toBe(before);
  expect(thermalContextKey(captured.project, captured.options, captured.library)).toBe(thermalContextKey(captured.project, captured.options));
  const changed = structuredClone(captured.project); changed.updatedAt = 'new'; changed.thermalSnapshots = [];
  expect(thermalContextKey(changed, captured.options)).toBe(thermalContextKey(captured.project, captured.options));
  changed.equipment[0].position.x += .1;
  expect(thermalContextKey(changed, captured.options)).not.toBe(thermalContextKey(captured.project, captured.options));
  expect(() => captureExperiment(project, { ...options, supplyAirC: NaN })).toThrow();
});

it('increases explicit rack loads and heat overrides, retaining an untouched baseline', () => {
  const { project, options } = fixture(), catalog = resolveCatalog(project, null);
  const rack = project.equipment.find(e => catalog.items.get(e.catalogId)?.category === 'gpu-rack')!;
  rack.loadFactor = .5; options.airHeatOverridesKW = { [rack.id]: 8 };
  const baseline = captureExperiment(project, options), cases = buildExperimentCases(baseline), load = cases.find(c => c.kind === 'load')!;
  expect(load.inputs.project.equipment.find(e => e.id === rack.id)!.loadFactor).toBeCloseTo(.6);
  expect(load.inputs.options.airHeatOverridesKW![rack.id]).toBeCloseTo(9.6);
  expect(baseline.project.equipment.find(e => e.id === rack.id)!.loadFactor).toBe(.5);
  expect(cases.find(c => c.kind === 'supply')!.inputs.options.supplyAirC).toBe(26);
});

it('preserves failed cabinets and never replaces the last failed cooler with virtual cooling', () => {
  const { project, options } = fixture(), catalog = resolveCatalog(project, null);
  const coolers = project.equipment.filter(e => ['crah', 'fan-wall'].includes(catalog.items.get(e.catalogId)?.category ?? '') && e.hallId === options.hallId);
  const base = withCatalog(catalog, () => buildThermalCase(project, options));
  const failed = withCatalog(catalog, () => buildThermalCase(project, { ...options, disabledCoolerIds: coolers.map(c => c.id) }));
  expect(coolers.length).toBeGreaterThan(0); expect(failed.coolers).toHaveLength(0); expect(failed.solid).toEqual(base.solid);
});

it('rejects a late result after cancel or design invalidation and never starts the remaining cases', async () => {
  for (const invalidate of [false, true]) {
    const { project, options } = fixture(), session = new ThermalExperimentSession(captureExperiment(project, options));
    let finish!: (r: ThermalResult) => void;
    const solve = vi.fn(() => new Promise<ThermalResult>(resolve => { finish = resolve; }));
    const pending = session.execute(solve);
    await vi.waitFor(() => expect(solve).toHaveBeenCalledOnce());
    if (invalidate) session.invalidate(); else session.cancel();
    finish(result(session.baseline)); await pending;
    expect(session.cases.every(c => c.result === null)).toBe(true); expect(session.running).toBe(false); expect(session.stale).toBe(invalidate);
    expect(solve).toHaveBeenCalledOnce();
  }
});

it('rejects a mismatched solver response', async () => {
  const { project, options } = fixture(), session = new ThermalExperimentSession(captureExperiment(project, options));
  await session.execute(async inputs => { const r = result(inputs); r.options.cellSize = 99; return r; });
  expect(session.cases[0].status).toBe('error'); expect(session.cases[0].result).toBeNull();
});

it('executes the real baseline and four alternatives with distinct fields and recorded inputs', async () => {
  const { project, options } = fixture(), before = JSON.stringify(project), session = new ThermalExperimentSession(captureExperiment(project, options));
  await session.execute(async (inputs, signal, onProgress) => {
    // buildThermalCase is synchronous; activate the exact captured catalog while constructing it.
    // runThermal constructs the case before its first await, then uses the solver's own numeric state.
    return withCatalog(resolveCatalog(inputs.project, inputs.library), () => runThermal(inputs.project, inputs.options, { signal, onProgress }));
  });
  expect(JSON.stringify(project)).toBe(before);
  expect(session.cases.map(c => c.status)).toEqual(['done', 'done', 'done', 'done', 'done']);
  const [base, load, supply, containment, loss] = session.cases.map(c => c.result!);
  expect(load.metrics.airHeatKW).toBeGreaterThan(base.metrics.airHeatKW);
  expect(supply.metrics.maxInletC).toBeGreaterThan(base.metrics.maxInletC + 1);
  // Containment is a set of blocked cell faces, not necessarily solid voxel centres.
  expect(containment.temperature).not.toEqual(base.temperature);
  expect(loss.metrics.coolers).toHaveLength(base.metrics.coolers.length - 1);
  for (const c of session.cases) { expect(c.sha256).toMatch(/^[a-f0-9]{64}$/); expect(Number.isFinite(c.result!.metrics.maxInletC)).toBe(true); }
}, 120_000);
