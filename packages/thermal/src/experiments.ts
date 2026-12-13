import { resolveCatalog, type CatalogLibrary, type Project } from '../../core/src/index.ts';
import type { ThermalMetrics, ThermalOptions, ThermalResult } from './types.ts';

/** Bump when the solver, boundaries or experiment interpretation changes. */
export const THERMAL_SOLVER_VERSION = 'cfd-lite/2026-12-05.1';
export type ExperimentKind = 'baseline' | 'load' | 'supply' | 'containment' | 'cooling-loss';
export type ExperimentStatus = 'pending' | 'running' | 'done' | 'cancelled' | 'error' | 'unavailable';
export interface ExperimentInputs {
  schema: 'aidc.thermal-experiment/1'; solverVersion: string;
  project: Project; options: ThermalOptions; library: CatalogLibrary;
}
export interface ExperimentCase {
  kind: ExperimentKind; inputs: ExperimentInputs; sha256: string; status: ExperimentStatus;
  result: ThermalResult | null; progress: ThermalMetrics | null; error: string | null;
  /** Equipment actually changed by an alternative (for explicit per-rack overrides / unit identity). */
  changedIds: string[];
}

/** Canonical JSON: field order never changes a fingerprint; non-finite inputs are rejected. */
export function canonicalJSON(value: unknown): string {
  const sort = (v: unknown): unknown => {
    if (typeof v === 'number' && !Number.isFinite(v)) throw new Error('Non-finite thermal input');
    if (Array.isArray(v)) return v.map(sort);
    if (v && typeof v === 'object') return Object.fromEntries(Object.keys(v).sort().filter(k => (v as Record<string, unknown>)[k] !== undefined).map(k => [k, sort((v as Record<string, unknown>)[k])]));
    return v;
  };
  return JSON.stringify(sort(value));
}
function freeze<T>(value: T): T {
  if (value && typeof value === 'object') { Object.freeze(value); for (const child of Object.values(value)) freeze(child); }
  return value;
}
function catalogSnapshot(project: Project, library?: CatalogLibrary | null): CatalogLibrary {
  const catalog = resolveCatalog(project, library ?? null);
  // Origin is registry bookkeeping, not a thermal input; reloading the captured catalog as a library
  // must not invalidate its own fingerprint.
  return { items: catalog.list().map(item => ({ ...item, origin: undefined })).sort((a, b) => a.id.localeCompare(b.id)), cables: catalog.cableList().map(item => ({ ...item, origin: undefined })).sort((a, b) => a.id.localeCompare(b.id)) };
}
export function captureExperiment(project: Project, options: ThermalOptions, library?: CatalogLibrary | null): ExperimentInputs {
  if (!project.halls.some(h => h.id === options.hallId)) throw new Error('Experiment hall is missing');
  if (!Number.isFinite(options.cellSize) || options.cellSize <= 0 || !Number.isFinite(options.loadFactor) || options.loadFactor < 0 || (options.maxSteps !== undefined && (!Number.isInteger(options.maxSteps) || options.maxSteps < 1))) throw new Error('Invalid thermal experiment options');
  const inputs: ExperimentInputs = structuredClone({ schema: 'aidc.thermal-experiment/1', solverVersion: THERMAL_SOLVER_VERSION, project, options, library: catalogSnapshot(project, library) });
  canonicalJSON(inputs);
  return freeze(inputs);
}
export async function experimentDigest(inputs: ExperimentInputs): Promise<string> {
  const bytes = new TextEncoder().encode(canonicalJSON(inputs));
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), n => n.toString(16).padStart(2, '0')).join('');
}
/** Include every input used by buildThermalCase, the options and effective catalog. Derived saved
 * snapshots and project timestamps cannot make an otherwise identical solve stale. */
export function thermalContextKey(project: Project, options: ThermalOptions, library?: CatalogLibrary | null): string {
  const halls = project.halls.map(({ cableColorCodes: _displayOnly, ...hall }) => hall);
  return canonicalJSON({ solverVersion: THERMAL_SOLVER_VERSION, projectId: project.id, halls, equipment: project.equipment, containments: project.containments, dividers: project.reservations?.filter(r=>r.dividerHeightM!==undefined), cooling: project.cooling, options, catalog: catalogSnapshot(project, library) });
}

export function buildExperimentCases(baseline: ExperimentInputs): ExperimentCase[] {
  const { project, options, library } = baseline;
  const catalog = resolveCatalog(project, library);
  const racks = project.equipment.filter(e => e.hallId === options.hallId && catalog.items.get(e.catalogId)?.category.endsWith('-rack'));
  const cooler = project.equipment.find(e => e.hallId === options.hallId && ['crah', 'fan-wall'].includes(catalog.items.get(e.catalogId)?.category ?? '') && !(options.disabledCoolerIds ?? []).includes(e.id));
  const make = (kind: ExperimentKind, p = project, o = options, changedIds: string[] = [], available = true): ExperimentCase => ({ kind, inputs: kind === 'baseline' ? baseline : captureExperiment(p, o, library), sha256: '', status: available ? 'pending' : 'unavailable', result: null, progress: null, error: null, changedIds });
  // Apply the 20% increase explicitly to each rack: per-rack loadFactor otherwise overrides the global option.
  const loaded = structuredClone(project), loadedOptions = structuredClone(options);
  const rackIds = new Set(racks.map(e => e.id));
  for (const e of loaded.equipment) if (rackIds.has(e.id)) e.loadFactor = (e.loadFactor ?? options.loadFactor) * 1.2;
  for (const id of rackIds) {
    if (loadedOptions.airHeatOverridesKW?.[id] !== undefined) loadedOptions.airHeatOverridesKW[id] *= 1.2;
    // The solver's network-rack default is fixed at 25 kW; make its changed duty explicit.
    else if (catalog.items.get(project.equipment.find(e => e.id === id)!.catalogId)?.category === 'network-rack') loadedOptions.airHeatOverridesKW = { ...loadedOptions.airHeatOverridesKW, [id]: 25 * 1.2 };
  }
  return [
    make('baseline'),
    make('load', loaded, loadedOptions, [...rackIds], racks.length > 0),
    make('supply', project, { ...options, supplyAirC: (options.supplyAirC ?? project.cooling?.supplyAirC ?? 24) + 2 }),
    make('containment', project, { ...options, overrides: { ...options.overrides, containment: 'none' } }, project.containments.filter(c => c.hallId === options.hallId).map(c => c.id), options.overrides?.containment !== 'none' && project.containments.some(c => c.hallId === options.hallId)),
    make('cooling-loss', project, { ...options, disabledCoolerIds: [...(options.disabledCoolerIds ?? []), ...(cooler ? [cooler.id] : [])] }, cooler ? [cooler.id] : [], !!cooler && options.roomCoolers !== 'none'),
  ];
}

export type ExperimentSolve = (inputs: ExperimentInputs, signal: AbortSignal, progress: (metrics: ThermalMetrics) => void) => Promise<ThermalResult>;
/** One immutable baseline and at most four alternatives. Late worker responses cannot publish after
 * cancellation or invalidation, even when a transport ignores AbortSignal. */
export class ThermalExperimentSession {
  readonly id = crypto.randomUUID();
  readonly at = new Date().toISOString();
  readonly cases: ExperimentCase[];
  readonly contextKey: string;
  readonly controller = new AbortController();
  stale = false;
  running = false;
  private started = false;
  constructor(readonly baseline: ExperimentInputs) {
    this.contextKey = thermalContextKey(baseline.project, baseline.options, baseline.library);
    this.cases = buildExperimentCases(baseline);
  }
  cancel() {
    this.controller.abort(); this.running = false;
    for (const c of this.cases) if (c.status === 'pending' || c.status === 'running') c.status = 'cancelled';
  }
  invalidate() { this.stale = true; this.cancel(); }
  async execute(solve: ExperimentSolve, changed: () => void = () => {}) {
    if (this.started || this.controller.signal.aborted) return;
    this.started = true; this.running = true; changed();
    try {
      for (const c of this.cases) {
        if (this.controller.signal.aborted) break;
        c.sha256 = await experimentDigest(c.inputs);
        if (this.controller.signal.aborted) break;
        if (c.status === 'unavailable') continue;
        c.status = 'running'; changed();
        try {
          const result = await solve(c.inputs, this.controller.signal, metrics => { if (!this.controller.signal.aborted) { c.progress = structuredClone(metrics); changed(); } });
          if (this.controller.signal.aborted) break;
          if (canonicalJSON(result.options) !== canonicalJSON(c.inputs.options)) throw new Error('Solver returned mismatched options');
          const n = result.grid.nx * result.grid.ny * result.grid.nz;
          if (!Number.isSafeInteger(n) || n <= 0 || result.temperature.length !== n || result.velocity.length !== n * 3 || result.solid.length !== n) throw new Error('Solver returned incomplete fields');
          if (!Number.isFinite(result.metrics.maxInletC) || !Number.isFinite(result.metrics.residual) || result.temperature.some(v => !Number.isFinite(v)) || result.velocity.some(v => !Number.isFinite(v))) throw new Error('Solver returned non-finite results');
          c.result = result; c.progress = structuredClone(result.metrics); c.status = 'done';
        } catch (error) {
          if (this.controller.signal.aborted) break;
          c.status = 'error'; c.error = String(error);
        }
        changed();
      }
    } finally { this.running = false; changed(); }
  }
}
