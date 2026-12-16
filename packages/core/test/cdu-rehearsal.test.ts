import { describe, expect, it } from 'vitest';
import { analyzeHydraulics, createGpuExampleProject, rehearseCduOutage, replayGpuQueue, type CduRehearsalInput, type GpuQueueJob } from '../src/index.ts';
import { heliosCapacityFixture } from './fixtures/heliosCapacity.ts';

function setup() {
  const project = heliosCapacityFixture();
  const hallId = project.halls[0].id;
  const normal = analyzeHydraulics(project, hallId);
  const input: CduRehearsalInput = {
    hallId, cduId: normal.loops[0].cduIds[0], beforeSec: 60, outageSec: 120, recoverySec: 180,
    coolantLitersPerRack: 150, returnLimitC: 55, outageLoadPct: 100, jobs: [],
  };
  return { project, normal, input };
}

describe('CDU outage rehearsal', () => {
  it('reuses routed flow, limits only the affected loop, and replays the same jobs against both capacities', () => {
    const { project, input, normal } = setup();
    input.jobs = [{ id: 'hall-training', name: 'Training', gpus: 864, arrivalSec: 0, runSec: 120, priority: 'normal' }];
    const before = structuredClone(project);
    const result = rehearseCduOutage(project, input);
    expect(result.normalGpus).toBe(864);
    expect(result.points.find(point => point.second === 60)).toMatchObject({ phase: 'outage', gpus: 648 });
    expect(result.points.find(point => point.second === 180)).toMatchObject({ phase: 'recovery', gpus: 864 });
    expect(result.racks.filter(rack => rack.onSelectedLoop).map(rack => rack.id)).toEqual(normal.loops[0].rackIds);
    for (const rack of result.racks.filter(rack => !rack.onSelectedLoop)) {
      expect(rack.outageFlowLpm).toBeCloseTo(rack.normalFlowLpm, 3);
    }
    expect(result.queue.normal[0]).toMatchObject({ finishSec: 120, waitSec: 0, pauses: 0 });
    expect(result.queue.rehearsed[0]).toMatchObject({ finishSec: 240, waitSec: 120, pauses: 1 });
    expect(project).toEqual(before);
  });

  it('calculates time to the return limit from heat and coolant mass if all flow stops', () => {
    const { project, input, normal } = setup();
    project.cooling.hydraulics!.offlineCduIds = normal.loops[0].cduIds.slice(1);
    const before = analyzeHydraulics(project, input.hallId);
    const rack = before.racks.find(item => normal.loops[0].rackIds.includes(item.equipmentId))!;
    const expected = input.beforeSec + (input.returnLimitC - rack.returnC!) * input.coolantLitersPerRack
      * before.fluid.densityKgM3 / 1000 * before.fluid.cpKJkgK / rack.heatKW;
    const result = rehearseCduOutage(project, input);
    const row = result.racks.find(item => item.id === rack.equipmentId)!;
    expect(row.outageFlowLpm).toBe(0);
    expect(row.temperatureLimitSec).toBeCloseTo(expected, 8);
    expect(result.points.at(-1)!.hottestReturnC).toBe(input.returnLimitC);
    expect(row.recoveredFlowLpm).toBeCloseTo(row.normalFlowLpm);
  });

  it('compares the entered cap to design load and withholds no-power racks', () => {
    const { project, input } = setup();
    const limited = rehearseCduOutage(project, { ...input, returnLimitC: 45, outageLoadPct: 50 });
    expect(limited.points.find(point => point.second === 60)).toMatchObject({ phase: 'outage', gpus: 864 });
    const rack = limited.racks.find(item => item.onSelectedLoop)!;
    expect(rack.temperatureLimitSec).toBeNull();
    expect(rack.fullLoadLimitSec).toBeGreaterThan(input.beforeSec);
    const zero = rehearseCduOutage(project, { ...input, outageLoadPct: 0 });
    expect(zero.points.find(point => point.second === 60)!.gpus).toBe(648);
  });

  it('starts a connected standby CDU and rejects a standby on a different loop', () => {
    const { project, input, normal } = setup();
    const result = rehearseCduOutage(project, { ...input, outageSec: 10, reserveCduId: normal.loops[0].cduIds[1] });
    for (const rack of result.racks.filter(rack => rack.onSelectedLoop)) {
      expect(rack.outageFlowLpm).toBe(0);
      expect(rack.recoveredFlowLpm).toBeGreaterThan(0);
    }
    expect(() => rehearseCduOutage(project, { ...input, reserveCduId: normal.loops[1].cduIds[0] })).toThrow('maintenance-reserve');
  });

  it('ramps only the surviving pumps and measures recovery before the failed CDU returns', () => {
    const project = createGpuExampleProject('helios-mi455x', 1008);
    const hall = project.halls[0];
    project.cooling.hydraulics = { ...project.cooling.hydraulics, offlineCduIds: [], pumpSpeedPct: 52.42 };
    hall.cduPumpRamp = { detectionSec: 0.5, rampSec: 2, targetSpeedPct: 61 };
    const normal = analyzeHydraulics(project, hall.id);
    const [cduId, ...survivors] = normal.loops[0].cduIds;
    const input = { ...setup().input, hallId: hall.id, cduId, beforeSec: 0, outageSec: 10 };
    const result = rehearseCduOutage(project, input);
    const ramp = result.pumpRecovery!;
    expect(ramp.boostCduIds).toEqual(survivors);
    expect(ramp.boostCduIds).toHaveLength(3);
    expect(ramp.lowestRack.flowLpm).toBeLessThan(ramp.lowestRack.requiredFlowLpm);
    expect(ramp.points.find(point => point.second === 0.5)?.speedPct).toBe(52.42);
    expect(ramp.points.at(-1)).toMatchObject({ second: 2.5, speedPct: 61 });
    expect(ramp.points.at(-1)!.minimumFlowRatio).toBeGreaterThan(1);
    // The common trunk changes the pressure losses and the 100% flow crossing.
    const restored = ramp.points.findIndex(point => point.minimumFlowRatio >= 1);
    expect(restored).toBeGreaterThan(0);
    expect(ramp.recoverySec).toBeGreaterThan(ramp.points[restored - 1].second);
    expect(ramp.recoverySec).toBeLessThanOrEqual(ramp.points[restored].second);
    expect(ramp.recoverySec).toBeCloseTo(1.342, 2);
    const coolant = ramp.lowestRack.coolant;
    expect(coolant.points[0]).toMatchObject({ second: 0, returnC: coolant.normalReturnC });
    expect(coolant.points.find(point => point.second === ramp.recoverySec)?.returnC).toBeGreaterThan(coolant.normalReturnC!);
    expect(result.points.find(point => point.second === 2)?.phase).toBe('outage');
    expect(rehearseCduOutage(project, { ...input, outageSec: 1 }).pumpRecovery?.recoverySec).toBeNull();
  });

  it('keeps unverified normal temperatures out of the reported capacity', () => {
    const { project, input } = setup();
    project.cooling.fwsReturnC = project.cooling.fwsSupplyC + 0.01;
    const result = rehearseCduOutage(project, input);
    expect(result.normalGpus).toBe(0);
    expect(result.points.every(point => point.hottestReturnC === null && point.gpus === 0)).toBe(true);
    expect(() => rehearseCduOutage(project, { ...input, coolantLitersPerRack: 0 })).toThrow('maintenance-input');
  });
});

describe('GPU queue replay', () => {
  it('preempts for urgent jobs and capacity reductions while retaining completed work', () => {
    const jobs: GpuQueueJob[] = [
      { id: 'training', name: 'Training', gpus: 4, arrivalSec: 0, runSec: 10, priority: 'normal' },
      { id: 'urgent', name: 'Urgent', gpus: 2, arrivalSec: 2, runSec: 3, priority: 'urgent' },
    ];
    const result = replayGpuQueue(jobs, [{ second: 0, gpus: 4 }, { second: 8, gpus: 0 }, { second: 10, gpus: 4 }], 15);
    expect(result[0]).toMatchObject({ firstStartSec: 0, finishSec: 15, waitSec: 5, executedSec: 10, pauses: 2, state: 'finished' });
    expect(result[1]).toMatchObject({ firstStartSec: 2, finishSec: 5, waitSec: 0, pauses: 0 });
  });

  it('uses free slots and measures waits only after a job arrives', () => {
    const job: GpuQueueJob = { id: 'large', name: 'Large', gpus: 8, arrivalSec: 0, runSec: 4, priority: 'normal' };
    const result = replayGpuQueue([job, { ...job, id: 'small', gpus: 2 }, { ...job, id: 'future', arrivalSec: 10 }], [{ second: 0, gpus: 4 }], 7);
    expect(result[0]).toMatchObject({ waitSec: 7, firstStartSec: null, state: 'waiting' });
    expect(result[1]).toMatchObject({ finishSec: 4, waitSec: 0 });
    expect(result[2]).toMatchObject({ waitSec: 0, state: 'not-arrived' });
    expect(() => replayGpuQueue([job, job], [{ second: 0, gpus: 4 }], 7)).toThrow('queue-jobs');
  });
});
