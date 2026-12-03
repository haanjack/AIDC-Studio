import { resolveCatalog, withCatalog, type CatalogLibrary } from '../catalog/registry.ts';
import { evaluateHydraulics, prepareHydraulics, type HydraulicRackResult, type HydraulicResult } from '../hydraulics/index.ts';
import type { Project } from '../model/types.ts';
import { replayGpuQueue, type GpuQueueJob, type GpuQueueOutcome } from './gpuQueue.ts';

export const CDU_REHEARSAL_MODEL = 'cdu-rehearsal/1';
export const CDU_REHEARSAL_MAX_SECONDS = 86_400;

export interface CduRehearsalInput {
  hallId: string;
  cduId: string;
  reserveCduId?: string;
  beforeSec: number;
  outageSec: number;
  recoverySec: number;
  coolantLitersPerRack: number;
  returnLimitC: number;
  outageLoadPct: number;
  jobs: readonly GpuQueueJob[];
}

type Phase = 'normal' | 'outage' | 'recovery';

export interface CduRehearsalPoint {
  second: number;
  phase: Phase;
  hottestReturnC: number | null;
  fullLoadReturnC: number | null;
  gpus: number;
  availableITKW: number;
}

export interface CduRehearsalRack {
  id: string;
  tag: string;
  onSelectedLoop: boolean;
  gpus: number;
  initialReturnC: number | null;
  returnLimitC: number;
  normalFlowLpm: number;
  outageFlowLpm: number;
  recoveredFlowLpm: number;
  temperatureLimitSec: number | null;
  fullLoadLimitSec: number | null;
}

export interface CduRehearsalResult {
  model: typeof CDU_REHEARSAL_MODEL;
  input: CduRehearsalInput;
  sampleStepSec: number;
  durationSec: number;
  normalGpus: number;
  normalITKW: number;
  points: CduRehearsalPoint[];
  racks: CduRehearsalRack[];
  queue: { normal: GpuQueueOutcome[]; rehearsed: GpuQueueOutcome[] };
}

interface RackPhase {
  returnC: number | null;
  transferRate: number;
  warmingRate: number;
  itKW: number;
  canCool: boolean;
}

function temperature(phase: RackPhase, startC: number, seconds: number): number {
  if (phase.returnC === null || phase.transferRate === 0) return startC + phase.warmingRate * seconds;
  return startC + (phase.returnC - startC) * -Math.expm1(-phase.transferRate * seconds);
}

function timeToLimit(phase: RackPhase, startC: number, limitC: number): number {
  if (startC >= limitC) return 0;
  if (phase.returnC === null || phase.transferRate === 0) return (limitC - startC) / phase.warmingRate;
  if (phase.returnC <= limitC) return Infinity;
  return -Math.log1p(-(limitC - startC) / (phase.returnC - startC)) / phase.transferRate;
}

function temperatureProfile(phases: readonly RackPhase[], durations: readonly number[], initialC: number | null, limitC: number) {
  const starts: number[] = [];
  let limitSec: number | null = null;
  if (initialC !== null) {
    let startC = initialC;
    let offset = 0;
    for (const [index, phase] of phases.entries()) {
      starts.push(startC);
      const duration = durations[index];
      const crossing = timeToLimit(phase, startC, limitC);
      if (limitSec === null && crossing <= duration) limitSec = offset + crossing;
      startC = temperature(phase, startC, duration);
      offset += duration;
    }
  }
  return { limitSec, at(index: number, elapsed: number, second: number) {
    if (initialC === null) return null;
    if (limitSec !== null && second >= limitSec) return limitC;
    return temperature(phases[index], starts[index], elapsed);
  } };
}

function validInput(input: CduRehearsalInput): boolean {
  const seconds = [input.beforeSec, input.outageSec, input.recoverySec];
  return seconds.every(value => Number.isSafeInteger(value) && value >= 0)
    && input.outageSec > 0 && seconds.reduce((a, b) => a + b, 0) <= CDU_REHEARSAL_MAX_SECONDS
    && Number.isFinite(input.coolantLitersPerRack) && input.coolantLitersPerRack >= 1 && input.coolantLitersPerRack <= 10_000
    && Number.isFinite(input.returnLimitC) && input.returnLimitC > 0 && input.returnLimitC <= 100
    && Number.isFinite(input.outageLoadPct) && input.outageLoadPct >= 0 && input.outageLoadPct <= 100;
}

/** A first-order mixed coolant volume per rack, driven by routed steady flow in each CDU state. */
export function rehearseCduOutage(project: Project, input: CduRehearsalInput, library?: CatalogLibrary): CduRehearsalResult {
  if (!validInput(input)) throw new Error('maintenance-input');
  const hall = project.halls.find(item => item.id === input.hallId);
  if (!hall) throw new Error('maintenance-hall');
  if (hall.tcsRouting?.mode === 'direct-hose' && input.reserveCduId) throw new Error('maintenance-reserve');
  const catalog = resolveCatalog(project, library);

  return withCatalog(catalog, () => {
    const offline = new Set(project.cooling.hydraulics?.offlineCduIds ?? []);
    if (input.reserveCduId === input.cduId || offline.has(input.cduId)) throw new Error('maintenance-cdu');
    if (input.reserveCduId) offline.add(input.reserveCduId);
    const prepare = (offlineCduIds: Iterable<string>) => prepareHydraulics(project, input.hallId, { offlineCduIds: [...offlineCduIds] });
    const evaluate = (design: Project, state: ReturnType<typeof prepare>): HydraulicResult => {
      const result = evaluateHydraulics(design, state, undefined, { includePipes: false });
      if (!result.converged || result.warnings.some(warning => warning.code === 'thermal-not-converged')) throw new Error('maintenance-solver');
      return result;
    };

    const normal = evaluate(project, prepare(offline));
    const loop = normal.loops.find(item => item.cduIds.includes(input.cduId));
    if (!loop || !normal.pumps.some(pump => pump.equipmentId === input.cduId && pump.flowLpm > 1e-4)) throw new Error('maintenance-cdu');
    const affected = new Set(loop.rackIds);
    const outageState = prepare([...offline, input.cduId]);
    const fullLoad = evaluate(project, outageState);
    const load = input.outageLoadPct / 100;
    const adjusted = load === 1 ? fullLoad : evaluate({ ...project, equipment: project.equipment.map(item => affected.has(item.id)
      ? { ...item, loadFactor: (item.loadFactor ?? 1) * load } : item) }, outageState);

    let recovered = normal;
    if (input.reserveCduId) {
      const reserve = input.reserveCduId;
      recovered = evaluate(project, prepare([...offline, input.cduId].filter(id => id !== reserve)));
      if (!recovered.loops.some(item => item.cduIds.includes(reserve) && item.rackIds.some(id => affected.has(id)))
        || !recovered.pumps.some(pump => pump.equipmentId === reserve && pump.flowLpm > 1e-4)) throw new Error('maintenance-reserve');
    }

    const [outageRacks, recoveredRacks, fullLoadRacks] = [adjusted, recovered, fullLoad].map(result =>
      new Map(result.racks.map(rack => [rack.equipmentId, rack])));
    const equipment = new Map(project.equipment.map(item => [item.id, item]));
    const { densityKgM3, cpKJkgK } = normal.fluid;
    const heatCapacity = input.coolantLitersPerRack * densityKgM3 / 1000 * cpKJkgK;
    const durationSec = input.beforeSec + input.outageSec + input.recoverySec;
    const restoreSec = input.beforeSec + input.outageSec;
    const durations = [input.beforeSec, input.outageSec, input.recoverySec];
    const tracks = normal.racks.map(rack => {
      const id = rack.equipmentId;
      const placed = equipment.get(id)!;
      const item = catalog.items.get(placed.catalogId)!;
      const count = item.compute?.gpus ?? 0;
      const gpus = Number.isSafeInteger(count) && count > 0 ? count : 0;
      const itKW = (item.power?.nameplateKW ?? 0) * (placed.loadFactor ?? 1);
      const limitC = Math.min(input.returnLimitC, item.liquidInterface?.maxFluidC ?? input.returnLimitC);
      const phase = (state: HydraulicRackResult | undefined, ratio = 1): RackPhase => {
        const flowLpm = state?.flowLpm ?? 0;
        return { returnC: state?.returnC ?? null, transferRate: flowLpm / (60 * input.coolantLitersPerRack),
          warmingRate: (state?.heatKW ?? rack.heatKW * ratio) / heatCapacity, itKW: itKW * ratio,
          canCool: state?.status === 'ok' && state.supplyC !== null && state.returnC !== null && state.returnC <= limitC
            && state.supplyC <= (item.cooling?.maxCoolantSupplyC ?? Infinity) };
      };
      const onSelectedLoop = affected.has(id);
      const phases = [phase(rack), phase(outageRacks.get(id), onSelectedLoop ? load : 1), phase(recoveredRacks.get(id))];
      const unchanged = [phases[0], phase(fullLoadRacks.get(id)), phases[2]];
      const profile = temperatureProfile(phases, durations, rack.returnC, limitC);
      const reference = load === 1 ? profile : temperatureProfile(unchanged, durations, rack.returnC, limitC);
      const row: CduRehearsalRack = { id, tag: rack.tag, gpus, onSelectedLoop, initialReturnC: rack.returnC,
        returnLimitC: limitC, normalFlowLpm: rack.flowLpm, outageFlowLpm: outageRacks.get(id)?.flowLpm ?? 0,
        recoveredFlowLpm: recoveredRacks.get(id)?.flowLpm ?? 0, temperatureLimitSec: profile.limitSec, fullLoadLimitSec: reference.limitSec };
      return { row, phases, profile, reference };
    });

    const collect = (second: number, index: number, elapsed: number, phase: Phase): CduRehearsalPoint => {
      const point: CduRehearsalPoint = { second, phase, hottestReturnC: null, fullLoadReturnC: null, gpus: 0, availableITKW: 0 };
      for (const track of tracks) {
        const { row, phases, profile, reference } = track;
        const current = profile.at(index, elapsed, second);
        const uncapped = reference.at(index, elapsed, second);
        if (row.onSelectedLoop) {
          if (current !== null) point.hottestReturnC = Math.max(point.hottestReturnC ?? -Infinity, current);
          if (uncapped !== null) point.fullLoadReturnC = Math.max(point.fullLoadReturnC ?? -Infinity, uncapped);
        }
        if (current !== null && phases[index].canCool && phases[index].itKW > 0 && (profile.limitSec === null || second < profile.limitSec)) {
          point.gpus += row.gpus;
          point.availableITKW += row.gpus > 0 ? phases[index].itKW : 0;
        }
      }
      return point;
    };

    const baseline = collect(0, 0, 0, 'normal');
    const sampleStepSec = Math.max(1, Math.ceil(durationSec / 900));
    const seconds = new Set([0, input.beforeSec, restoreSec, durationSec]);
    for (let second = sampleStepSec; second < durationSec; second += sampleStepSec) seconds.add(second);
    for (const { row } of tracks) {
      for (const limit of [row.temperatureLimitSec, row.fullLoadLimitSec]) if (limit !== null) seconds.add(Math.ceil(limit));
    }
    const points = [...seconds].sort((a, b) => a - b).map(second => second < input.beforeSec ? collect(second, 0, second, 'normal')
      : second < restoreSec || input.recoverySec === 0 ? collect(second, 1, second - input.beforeSec, 'outage')
        : collect(second, 2, second - restoreSec, 'recovery'));
    const capacity = points.filter((point, index) => index === 0 || point.gpus !== points[index - 1].gpus);
    return { model: CDU_REHEARSAL_MODEL, input, sampleStepSec, durationSec, points,
      normalGpus: baseline.gpus, normalITKW: baseline.availableITKW, racks: tracks.map(track => track.row),
      queue: { normal: replayGpuQueue(input.jobs, [{ second: 0, gpus: baseline.gpus }], durationSec),
        rehearsed: replayGpuQueue(input.jobs, capacity, durationSec) } };
  });
}
