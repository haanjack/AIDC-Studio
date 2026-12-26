import { describe, expect, it } from 'vitest';
import { analyzeProject, analyzeWorkloadScenarios, buildMixedScalableUnitHall, calibrationRecord, calibrateFromBenchmark, createGpuExampleProject, energyNetworkInput, energySettings, findCatalogItem, joinHalls, saveScalableUnit, scalableUnitDraft, setProjectClusters, splitCluster, type WorkloadBlueprint } from '../src/index.ts';
import { allocateEnergyWorkloads, energyGpuPools } from '../src/energy/workloadAllocation.ts';

function inference(id: string, requestsPerSec: number, clusterId?: string): WorkloadBlueprint {
  return {
    id, name: id, kind: 'llm-inference', gpuShare: 1, durationDays: 1, clusterId,
    model: { name: '70B', paramsB: 70, activeParamsB: 70, layers: 80, hiddenSize: 8192, seqLen: 8192 },
    inference: {
      requestsPerSec, inputTokens: 2000, outputTokens: 600, ttftSloMs: 1000, tpotSloMs: 40, disaggregated: false,
      parallelism: { tp: 2, pp: 1, ep: 1, cp: 1 },
    },
  };
}

describe('workload compute placement', () => {
  it('checks model memory against the selected pool instead of the project-wide GPU majority', () => {
    const project = createGpuExampleProject('gb200-nvl72', 576);
    const amd = createGpuExampleProject('mi355x', 128);
    const hallId = 'amd-inference-hall';
    project.halls.push({ ...amd.halls[0], id: hallId });
    project.equipment.push(...amd.equipment.map(e => ({ ...e, id: `amd-${e.id}`, hallId, podId: e.podId && `amd-${e.podId}` })));
    delete project.clusters;
    const job = inference('memory', 10, `cluster-${hallId}`);
    job.model = { ...job.model, name: 'Dense 100B', paramsB: 100, activeParamsB: 100 };
    job.inference = { ...job.inference!, weightPrecision: 'bf16', kvPrecision: 'fp8', parallelism: { tp: 1, pp: 1, ep: 1, cp: 1 } };
    project.workloads = [job];
    const result = analyzeProject(project);
    expect(result.workloads[0]).toMatchObject({ computeRackCatalogId: 'amd-mi355x-dlc-8x', servedRequestsPerSec: 10 });
    expect(result.issues.filter(issue => issue.id.startsWith('workload-inference-memory-memory'))).toEqual([]);
  });

  it('uses the same rack inventory and fabric for each cluster, with separate GPU shares', () => {
    const project = createGpuExampleProject('mi355x', 512);
    const [hall] = project.halls;
    const template = project.equipment.find(item => item.catalogId === 'amd-mi355x-dlc-8x')!;
    for (const suffix of ['b', 'c']) {
      const hallId = `hall-${suffix}`;
      project.halls.push({ ...structuredClone(hall), id: hallId, name: hallId });
      for (let i = 0; i < 4; i++) project.equipment.push({
        ...template, id: `${hallId}-rack-${i}`, hallId, catalogId: 'nvidia-gb300-nvl72', meta: undefined,
        position: { x: 4 + i * 2, y: 5 },
      });
    }
    delete project.clusters;
    project.workloads = [inference('amd', 30), inference('nvidia', 30, 'cluster-hall-b')];
    const analysis = analyzeProject(project);
    expect(analysis.workloads).toMatchObject([
      { clusterId: `cluster-${hall.id}`, clusterGpus: 512, gpus: 512, computeRackCatalogId: 'amd-mi355x-dlc-8x' },
      { clusterId: 'cluster-hall-b', clusterGpus: 288, gpus: 288, computeRackCatalogId: 'nvidia-gb300-nvl72' },
    ]);
    const energyJobs = energyNetworkInput(project, analysis).workloads ?? [];
    expect(energyJobs).toMatchObject([{ clusterId: `cluster-${hall.id}` }, { clusterId: 'cluster-hall-b' }]);
    const { pools, poolByEquipment } = energyGpuPools(project, (_id, percent) => 10 + 2.9 * percent);
    const power = allocateEnergyWorkloads(pools, energyJobs, energySettings(project), 0);
    expect(power.pct.get(poolByEquipment.get('hall-b-rack-0')!)).toBeGreaterThan(0);
    expect(power.pct.get(poolByEquipment.get('hall-c-rack-0')!)).toBe(0);
    expect(analysis.issues.some(issue => issue.id.startsWith('workload-share-over'))).toBe(false);
    project.workloads[1].clusterId = 'deleted-cluster';
    expect(analyzeProject(project).workloads[1]).toMatchObject({ clusterId: 'deleted-cluster', gpus: 0 });
  });

  it('keeps workload estimates independent of the traffic report selected for display', () => {
    const project = createGpuExampleProject('mi355x', 128);
    project.workloads = [inference('light', 15), inference('heavy', 300)];
    const comparison = () => analyzeProject(project).workloads.map(({ servedRequestsPerSec, maxRequestsPerSec, ttftMs, tpotMs }) =>
      ({ servedRequestsPerSec, maxRequestsPerSec, ttftMs, tpotMs }));
    const automatic = comparison();
    for (const id of ['light', 'heavy']) {
      project.network.trafficWorkloadId = id;
      expect(comparison()).toEqual(automatic);
    }
  });

  it('compares request rates without editing the saved workload and rejects invalid demand', () => {
    const project = createGpuExampleProject('mi355x', 128);
    const baseline = inference('baseline', 20);
    project.workloads = [baseline];
    const [same, high, invalid] = analyzeWorkloadScenarios(project, [baseline, ...[320, -5].map(requestsPerSec => ({
      ...baseline, inference: { ...baseline.inference!, requestsPerSec },
    }))]);
    expect(same.servedRequestsPerSec).toBe(analyzeProject(project).workloads[0].servedRequestsPerSec);
    expect(high.servedRequestsPerSec).toBeGreaterThan(0);
    expect(invalid.servedRequestsPerSec).toBeUndefined();
    expect(invalid.notesEn?.[0]).toMatch(/positive/);
    expect(baseline.inference?.requestsPerSec).toBe(20);
  });
  it('keeps plan estimates but reports incomplete compute wiring for the affected cluster', () => {
    const project = createGpuExampleProject('mi355x', 512);
    project.workloads = [inference('serving', 20)];
    const connected = analyzeProject(project).workloads[0];
    expect(connected.networkReadiness).toBeUndefined();
    project.equipment = project.equipment.filter(e => findCatalogItem(e.catalogId)?.category !== 'network-rack');
    const affected = analyzeProject(project).workloads[0];
    expect(affected.networkReadiness?.status).toBe('incomplete');
    expect(affected.networkReadiness?.missingLinks).toBeGreaterThan(0);
    expect(affected.servedRequestsPerSec).toBe(connected.servedRequestsPerSec);
  });

  it('uses a fixed per-replica compute limit at different offered request rates', () => {
    const project = createGpuExampleProject('mi355x', 128);
    const job = inference('fixed', 1);
    job.inference!.parallelism!.dp = 4;
    project.workloads = [job];
    const results = analyzeWorkloadScenarios(project, [1, 20, 50].map(requestsPerSec => ({
      ...job, inference: { ...job.inference!, requestsPerSec },
    })));
    expect(results.map(row => row.details?.decodeReplicas)).toEqual([4, 4, 4]);
    const limits = results.map(row => row.details?.computeCapacityRequestsPerSec);
    expect(Number(limits[0])).toBeGreaterThan(1);
    expect(new Set(limits).size).toBe(1);
  });

  it('offers separate GPU pools for mixed SU fabrics and normalizes shares within each pool', () => {
    const source = createGpuExampleProject('mi355x', 128);
    const hall = source.halls[0];
    hall.itPowerBudgetKW = hall.airCoolingBudgetKW = 1000;
    const first = scalableUnitDraft(source, hall.id);
    saveScalableUnit(source, first);
    const next = { ...structuredClone(first), id: 'secondary', name: 'Independent B300', platformId: 'nvidia-dgx-b300-4x' };
    next.network.switchCatalogId = 'nvidia-q3400';
    saveScalableUnit(source, next);
    const { project, analysis } = buildMixedScalableUnitHall(source, hall.id);
    const pools = analysis.network.workloadPools!;
    expect(pools).toHaveLength(2);
    project.workloads = pools.map(pool => ({ ...inference(pool.id, 20, pool.clusterId), computePoolId: pool.id }));
    const scoped = analyzeProject(project);
    expect(scoped.workloads.map(row => [row.computeRackCatalogId, row.gpus])).toEqual(
      pools.map(pool => [pool.rackCatalogId, pool.gpus]),
    );
    expect(scoped.issues.some(issue => issue.id.startsWith('workload-share-over'))).toBe(false);
  });

  it('keeps fabric overload visible and rejects a benchmark after changing GPU families', () => {
    const project = createGpuExampleProject('mi355x', 128);
    const other = createGpuExampleProject('gb300-nvl72', 144);
    const hallId = 'gb300-hall';
    project.halls.push({ ...other.halls[0], id: hallId });
    project.equipment.push(...other.equipment.map(e => ({ ...e, id: 'other-' + e.id, hallId, podId: e.podId && 'other-' + e.podId })));
    const a = inference('amd', 1000, `cluster-${project.halls[0].id}`);
    const b = inference('nvidia', 1, `cluster-${hallId}`);
    a.inference!.parallelism!.tp = 8;
    project.workloads = [a, b];
    delete project.network.trafficWorkloadId;
    const both = analyzeProject(project).network.traffic!;
    expect(both.fabricGroups).toHaveLength(2);
    project.workloads.reverse();
    expect(analyzeProject(project).network.traffic!.perTier).toEqual(both.perTier);
    project.network.trafficWorkloadId = a.id;
    const single = analyzeProject(project).network.traffic!;
    expect(Math.max(...single.perTier.map(row => row.utilization))).toBeGreaterThan(1);
    expect(Math.max(...both.perTier.map(row => row.utilization))).toBeGreaterThanOrEqual(Math.max(...single.perTier.map(row => row.utilization)));

    const item = findCatalogItem('amd-mi355x-dlc-8x')!;
    const measured = { tokensPerSec: 25000, gpus: 64 };
    a.calibration = calibrationRecord(calibrateFromBenchmark(a, measured, item), measured, [], 'en', a);
    expect(a.calibration.targetRackCatalogId).toBe(item.id);
    expect(analyzeProject(project).workloads.find(row => row.workloadId === a.id)!.details?.calibrationApplied).toBe(1);
    project.workloads = [a];
    a.clusterId = b.clusterId;
    const moved = analyzeProject(project);
    expect(moved.workloads[0].details?.calibrationApplied).toBe(0);
    expect(moved.network.traffic?.quality?.calibratedWorkloads).toBe(0);
  });

  it('remaps pinned targets on join and requests a choice when splitting an ambiguous target', () => {
    const project = createGpuExampleProject('mi355x', 128);
    const first = project.halls[0], second = { ...structuredClone(first), id: 'second-hall' };
    project.halls.push(second);
    project.equipment.push(...project.equipment.map(e => ({ ...e, id: 'second-' + e.id, hallId: second.id, podId: e.podId && 'second-' + e.podId })));
    const job = inference('pinned', 20, `cluster-${first.id}`);
    project.workloads = [job];
    const before = analyzeProject(project);
    const joined = joinHalls(project, [first.id, second.id]);
    expect(setProjectClusters(project, joined, before.network)).toBe(0);
    expect(job.clusterId).toBe(joined[0].id);
    const united = analyzeProject(project);
    expect(united.workloads[0].gpus).toBeGreaterThan(0);
    expect(united.workloads[0].computeRackCatalogId).toBe(before.workloads[0].computeRackCatalogId);
    expect(setProjectClusters(project, splitCluster(project, joined[0].id), united.network)).toBe(1);
    expect(job.targetHallChoices).toEqual([first.id, second.id]);
    expect(analyzeProject(project).workloads[0].notesEn?.[0]).toMatch(/Choose the target compute cluster/);
  });
});

describe('aggregated inference at partial load', () => {
  it.each([['mi355x-amd', 512], ['helios-mi455x', 1008], ['gb300-nvl72', 144]] as const)(
    'uses offered demand for %s latency while retaining the capacity and TTFT/TPOT targets', (id, n) => {
      const project = createGpuExampleProject(id, n);
      const inf = project.workloads[0].inference!;
      expect(inf.disaggregated).toBe(false);
      const initial = analyzeProject(project).workloads[0];
      expect(initial.outputTokensPerSec).toBe(inf.requestsPerSec * inf.outputTokens);
      expect(initial.tpotMs).toBeGreaterThan(0);
      expect(initial.tpotMs).toBeLessThan(inf.tpotSloMs);
      inf.requestsPerSec = 5;
      const loaded = analyzeProject(project).workloads[0];
      expect(loaded.details?.decodeReplicas).toBe(initial.details?.decodeReplicas);
      expect(loaded.tpotMs).toBeGreaterThan(initial.tpotMs!);
      expect(loaded.outputCapacityTokensPerSec).toBeCloseTo(initial.outputCapacityTokensPerSec!);
      expect(inf).toMatchObject({ttftSloMs: 2000, tpotSloMs: 50});
      inf.tpotSloMs = 0.1;
      expect(analyzeProject(project).issues.some(i => i.id.startsWith('workload-tpot-'))).toBe(true);
    });
});
