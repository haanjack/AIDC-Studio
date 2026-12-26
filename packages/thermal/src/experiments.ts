import { resolveCatalog, type CatalogLibrary, type Project } from '../../core/src/index.ts';
import type { ThermalMetrics, ThermalOptions, ThermalResult } from './types.ts';

/** Bump when the solver, boundaries or experiment interpretation changes. */
export const THERMAL_SOLVER_VERSION = 'cfd-lite/2026-12-23.1';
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
/** v4 UUID that also works on plain-HTTP LAN origins, where `crypto.randomUUID` is undefined (secure-context-only). */
function randomUuid(): string {
  const c = (globalThis as { crypto?: { randomUUID?: () => string; getRandomValues?: (a: Uint8Array) => Uint8Array } }).crypto;
  if (typeof c?.randomUUID === 'function') return c.randomUUID();
  const b = new Uint8Array(16);
  if (typeof c?.getRandomValues === 'function') c.getRandomValues(b);
  else for (let i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const hex = Array.from(b, (n) => n.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** SHA-256 hex digest with a pure-JS fallback: `crypto.subtle` is undefined on insecure (plain HTTP) origins. */
async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const subtle = (globalThis as { crypto?: { subtle?: SubtleCrypto } }).crypto?.subtle;
  if (subtle) return Array.from(new Uint8Array(await subtle.digest('SHA-256', bytes as unknown as ArrayBuffer)), (n) => n.toString(16).padStart(2, '0')).join('');
  return sha256Fallback(bytes);
}

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
  0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
  0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
  0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);
const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));
function sha256Fallback(bytes: Uint8Array): string {
  const h = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
  const length = bytes.length;
  const bitLength = length * 8;
  const padded = new Uint8Array(Math.ceil((length + 9) / 64) * 64);
  padded.set(bytes);
  padded[length] = 0x80;
  const dv = new DataView(padded.buffer);
  dv.setUint32(padded.length - 8, Math.floor(bitLength / 0x100000000), false);
  dv.setUint32(padded.length - 4, bitLength >>> 0, false);
  const w = new Uint32Array(64);
  for (let off = 0; off < padded.length; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = dv.getUint32(off + i * 4, false);
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, hh] = [h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[7]];
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const t1 = (hh + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) >>> 0;
      hh = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    h[0] = (h[0] + a) >>> 0; h[1] = (h[1] + b) >>> 0; h[2] = (h[2] + c) >>> 0; h[3] = (h[3] + d) >>> 0;
    h[4] = (h[4] + e) >>> 0; h[5] = (h[5] + f) >>> 0; h[6] = (h[6] + g) >>> 0; h[7] = (h[7] + hh) >>> 0;
  }
  return Array.from(h, (n) => n.toString(16).padStart(8, '0')).join('');
}

export async function experimentDigest(inputs: ExperimentInputs): Promise<string> {
  const bytes = new TextEncoder().encode(canonicalJSON(inputs));
  return sha256Hex(bytes);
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
  const underfloor = options.raisedFloorPlacement !== 'off' && project.halls.some(h => h.id === options.hallId && h.raisedFloorSupply);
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
    make('cooling-loss', project, { ...options, disabledCoolerIds: [...(options.disabledCoolerIds ?? []), ...(cooler ? [cooler.id] : [])] }, cooler ? [cooler.id] : [], !underfloor && !!cooler && options.roomCoolers !== 'none'),
  ];
}

export type ExperimentSolve = (inputs: ExperimentInputs, signal: AbortSignal, progress: (metrics: ThermalMetrics) => void) => Promise<ThermalResult>;
/** One immutable baseline and at most four alternatives. Late worker responses cannot publish after
 * cancellation or invalidation, even when a transport ignores AbortSignal. */
export class ThermalExperimentSession {
  readonly id = randomUuid();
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
