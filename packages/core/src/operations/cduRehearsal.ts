import { resolveCatalog, withCatalog, type CatalogLibrary } from '../catalog/registry.ts';
import { evaluateHydraulics, prepareHydraulics, solveHydraulicGraph, type HydraulicRackResult, type HydraulicResult } from '../hydraulics/index.ts';
import type { CduPumpRamp, Project } from '../model/types.ts';
import { replayGpuQueue, type GpuQueueJob, type GpuQueueOutcome } from './gpuQueue.ts';
import type { TrayThermalRack } from './trayThermal.ts';

export const CDU_REHEARSAL_MODEL = 'cdu-rehearsal/3';
export const CDU_REHEARSAL_MAX_SECONDS = 86_400;

export interface CduRehearsalInput {
  hallId: string;
  cduId: string;
  reserveCduId?: string;
  pumpRamp?: CduPumpRamp;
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
  rampFlowLpm?: number;
  requiredFlowLpm: number;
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
  trayThermalRacks: TrayThermalRack[];
  pumpRecovery?: {
    boostCduIds: string[];
    recoverySec: number | null;
    lowestRack: {
      tag: string; flowLpm: number; normalFlowLpm: number; requiredFlowLpm: number;
      coolant: {
        normalSupplyC: number | null;
        normalReturnC: number | null;
        returnLimitC: number;
        points: { second: number; supplyC: number | null; returnC: number | null }[];
      };
    };
    points: { second: number; speedPct: number; minimumFlowLpm: number; minimumFlowRatio: number }[];
  };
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

function recoveryAt(points: NonNullable<CduRehearsalResult['pumpRecovery']>['points'], outageSec: number): number | null {
  // Report the final crossing so a brief pass earlier in the ramp does not count as recovery.
  let lastBelow = points.length - 1;
  while (lastBelow >= 0 && points[lastBelow].minimumFlowRatio >= 1) lastBelow--;
  if (lastBelow < 0) return 0;
  const after = points[lastBelow + 1];
  if (!after) return null;
  const before = points[lastBelow];
  const crossing = before.second + (after.second - before.second) *
    (1 - before.minimumFlowRatio) / (after.minimumFlowRatio - before.minimumFlowRatio);
  return crossing < outageSec ? crossing : null;
}

/** A first-order mixed coolant volume per rack, driven by routed steady flow in each CDU state. */
export function rehearseCduOutage(project: Project, input: CduRehearsalInput, library?: CatalogLibrary): CduRehearsalResult {
  if (!validInput(input)) throw new Error('maintenance-input');
  const hall = project.halls.find(item => item.id === input.hallId);
  if (!hall) throw new Error('maintenance-hall');
  if (hall.tcsRouting?.mode === 'direct-hose' && input.reserveCduId) throw new Error('maintenance-reserve');
  const ramp = !input.reserveCduId && hall.tcsRouting?.mode !== 'direct-hose' ? input.pumpRamp ?? hall.cduPumpRamp : undefined;
  if (ramp && (!Number.isFinite(ramp.targetSpeedPct) || ramp.targetSpeedPct <= 0 || ramp.targetSpeedPct > 120
    || !Number.isFinite(ramp.detectionSec) || ramp.detectionSec < 0 || ramp.detectionSec > CDU_REHEARSAL_MAX_SECONDS
    || !Number.isFinite(ramp.rampSec) || ramp.rampSec <= 0 || ramp.rampSec > CDU_REHEARSAL_MAX_SECONDS)) throw new Error('maintenance-input');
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
    const load = input.outageLoadPct / 100;
    const outageDesign = load === 1 ? project : { ...project, equipment: project.equipment.map(item => affected.has(item.id)
      ? { ...item, loadFactor: (item.loadFactor ?? 1) * load } : item) };
    const boostIds = ramp ? loop.cduIds.filter(id => id !== input.cduId && normal.pumps.some(pump =>
      pump.equipmentId === id && pump.flowLpm > 1e-4)) : [];
    const baseSpeed = normal.settings.pumpSpeedPct;
    const targetSpeed = Math.max(baseSpeed, ramp?.targetSpeedPct ?? baseSpeed);
    const offsets = [0];
    if (ramp && boostIds.length && targetSpeed > baseSpeed && ramp.detectionSec < input.outageSec) {
      const end = Math.min(input.outageSec, ramp.detectionSec + ramp.rampSec);
      if (ramp.detectionSec > 0) offsets.push(ramp.detectionSec);
      for (let i = 1; i <= 8; i++) offsets.push(ramp.detectionSec + (end - ramp.detectionSec) * i / 8);
    }
    const outage = offsets.map(offset => {
      const speedPct = ramp && boostIds.length
        ? baseSpeed + (targetSpeed - baseSpeed) * Math.min(1, Math.max(0, (offset - ramp.detectionSec) / ramp.rampSec))
        : baseSpeed;
      const graph = speedPct === baseSpeed ? outageState.graph : { ...outageState.graph, edges: outageState.graph.edges.map(edge =>
        edge.kind === 'pump' && boostIds.includes(edge.equipmentId!) ? { ...edge, speed: speedPct / 100 } : edge) };
      const state = graph === outageState.graph ? outageState : { ...outageState, graph, solution: solveHydraulicGraph(graph, outageState.fluid) };
      const full = evaluate(project, state);
      const actual = load === 1 ? full : evaluate(outageDesign, state);
      return { offset, speedPct, full, actual };
    });

    let recovered = normal;
    if (input.reserveCduId) {
      const reserve = input.reserveCduId;
      recovered = evaluate(project, prepare([...offline, input.cduId].filter(id => id !== reserve)));
      if (!recovered.loops.some(item => item.cduIds.includes(reserve) && item.rackIds.some(id => affected.has(id)))
        || !recovered.pumps.some(pump => pump.equipmentId === reserve && pump.flowLpm > 1e-4)) throw new Error('maintenance-reserve');
    }

    const equipment = new Map(project.equipment.map(item => [item.id, item]));
    const { densityKgM3, cpKJkgK } = normal.fluid;
    const heatCapacity = input.coolantLitersPerRack * densityKgM3 / 1000 * cpKJkgK;
    const durationSec = input.beforeSec + input.outageSec + input.recoverySec;
    const restoreSec = input.beforeSec + input.outageSec;
    const steps = [
      { start: 0, phase: 'normal' as const, actual: normal, full: normal },
      ...outage.filter(step => step.offset < input.outageSec).map(step => ({
        start: input.beforeSec + step.offset, phase: 'outage' as const, actual: step.actual, full: step.full,
      })),
      ...(input.recoverySec > 0 ? [{ start: restoreSec, phase: 'recovery' as const, actual: recovered, full: recovered }] : []),
    ].map(step => ({
      start: step.start, phase: step.phase,
      actual: new Map(step.actual.racks.map(rack => [rack.equipmentId, rack])),
      full: new Map(step.full.racks.map(rack => [rack.equipmentId, rack])),
    }));
    const durations = steps.map((step, i) => (steps[i + 1]?.start ?? durationSec) - step.start);
    const initialOutage = new Map(outage[0].actual.racks.map(rack => [rack.equipmentId, rack]));
    const finalOutage = new Map(outage.at(-1)!.actual.racks.map(rack => [rack.equipmentId, rack]));
    const restored = new Map(recovered.racks.map(rack => [rack.equipmentId, rack]));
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
      const phases = steps.map(step => phase(step.actual.get(id), onSelectedLoop && step.phase === 'outage' ? load : 1));
      const unchanged = steps.map(step => phase(step.full.get(id)));
      const profile = temperatureProfile(phases, durations, rack.returnC, limitC);
      const reference = load === 1 ? profile : temperatureProfile(unchanged, durations, rack.returnC, limitC);
      const row: CduRehearsalRack = { id, tag: rack.tag, gpus, onSelectedLoop, initialReturnC: rack.returnC,
        returnLimitC: limitC, requiredFlowLpm: initialOutage.get(id)?.requiredFlowLpm ?? rack.requiredFlowLpm,
        normalFlowLpm: rack.flowLpm, outageFlowLpm: initialOutage.get(id)?.flowLpm ?? 0,
        recoveredFlowLpm: restored.get(id)?.flowLpm ?? 0,
        ...(ramp && onSelectedLoop ? { rampFlowLpm: finalOutage.get(id)?.flowLpm ?? 0 } : {}),
        temperatureLimitSec: profile.limitSec, fullLoadLimitSec: reference.limitSec };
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
      for (const limit of [row.temperatureLimitSec, row.fullLoadLimitSec]) if (limit !== null) seconds.add(Math.min(durationSec, Math.max(0, Math.ceil(limit))));
    }
    for (const step of steps) seconds.add(Math.min(durationSec, Math.max(0, Math.ceil(step.start))));
    let index = 0;
    const points = [...seconds].sort((a, b) => a - b).map(second => {
      while (steps[index + 1] && steps[index + 1].start <= second) index++;
      const step = steps[index];
      return collect(second, index, second - step.start, step.phase);
    });
    const capacity = points.filter((point, index) => index === 0 || point.gpus !== points[index - 1].gpus);
    const trayThermalRacks = normal.racks.flatMap(rack => {
      if (!affected.has(rack.equipmentId)) return [];
      const item = catalog.items.get(equipment.get(rack.equipmentId)!.catalogId);
      const trayCount = item?.compute?.nodesPerRack ?? 0;
      if (!Number.isSafeInteger(trayCount) || trayCount < 1 || trayCount > (item?.compute?.gpus ?? 0)) return [];
      const sample = (second: number, state: HydraulicRackResult | undefined) => ({
        second, flowLpm: state?.flowLpm ?? 0, heatKW: state?.heatKW ?? 0, supplyC: state?.supplyC ?? null,
      });
      return [{
        id: rack.equipmentId, tag: rack.tag, trayCount, fluidCapacityKJPerLiterK: densityKgM3 * cpKJkgK / 1000,
        normal: sample(0, rack), durationSec: durationSec - input.beforeSec,
        states: steps.slice(1).map(step => sample(step.start - input.beforeSec, step.actual.get(rack.equipmentId))),
      }];
    });
    let pumpRecovery: CduRehearsalResult['pumpRecovery'];
    if (ramp) {
      const selected = outage.map(({ actual }) => actual.racks.filter(rack => affected.has(rack.equipmentId)));
      const allSelected = selected.flat();
      if (allSelected.length > 0) {
        const points = outage.map(({ offset, speedPct }, i) => ({
          second: offset, speedPct,
          minimumFlowLpm: selected[i].length ? Math.min(...selected[i].map(rack => rack.flowLpm)) : 0,
          minimumFlowRatio: selected[i].length ? Math.min(...selected[i].map(rack => rack.flowRatio)) : 0,
        }));
        const lowest = allSelected.reduce((a, b) => a.flowLpm <= b.flowLpm ? a : b);
        const rack = tracks.find(track => track.row.id === lowest.equipmentId)!;
        const recoverySec = recoveryAt(points, input.outageSec);
        const sampleOffsets = new Set([...offsets, input.outageSec]);
        if (recoverySec !== null) sampleOffsets.add(recoverySec);
        let stepIndex = 1;
        const coolantPoints = [...sampleOffsets].sort((a, b) => a - b).map(second => {
          const absoluteSec = input.beforeSec + second;
          while (steps[stepIndex + 1]?.phase === 'outage' && steps[stepIndex + 1].start <= absoluteSec) stepIndex++;
          const step = steps[stepIndex];
          return { second, supplyC: step.actual.get(rack.row.id)?.supplyC ?? null,
            returnC: rack.profile.at(stepIndex, absoluteSec - step.start, absoluteSec) };
        });
        pumpRecovery = { boostCduIds: boostIds, recoverySec, points,
          lowestRack: { tag: lowest.tag, flowLpm: lowest.flowLpm, normalFlowLpm: rack.row.normalFlowLpm,
            requiredFlowLpm: lowest.requiredFlowLpm, coolant: {
              normalSupplyC: steps[0].actual.get(rack.row.id)?.supplyC ?? null,
              normalReturnC: rack.row.initialReturnC, returnLimitC: rack.row.returnLimitC, points: coolantPoints,
            } } };
      }
    }
    return { model: CDU_REHEARSAL_MODEL, input: { ...input, pumpRamp: ramp }, sampleStepSec, durationSec, points, pumpRecovery, trayThermalRacks,
      normalGpus: baseline.gpus, normalITKW: baseline.availableITKW, racks: tracks.map(track => track.row),
      queue: { normal: replayGpuQueue(input.jobs, [{ second: 0, gpus: baseline.gpus }], durationSec),
        rehearsed: replayGpuQueue(input.jobs, capacity, durationSec) } };
  });
}
