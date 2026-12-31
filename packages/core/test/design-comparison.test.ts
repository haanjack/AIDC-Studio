import { describe, expect, it } from 'vitest';
import { createEmptyProject, createGpuExampleProject, evaluateDesignComparison, instanceRect, resolveCatalog } from '../src/index.ts';
import { llamaInferenceWorkload } from './llama-inference-fixture.ts';

describe('design comparison', () => {
  it('uses each design’s supply limit by default and accepts a deliberate shared limit', () => {
    const a = createGpuExampleProject('mi355x', 128);
    const b = structuredClone(a);
    for (const project of [a, b]) for (const hall of project.halls) hall.facilityPowerBudgetKW = 1000 / project.halls.length;
    a.site.utility = [{ ...a.site.utility[0], capacityMVA: 2 }];
    b.site.utility = [{ ...b.site.utility[0], capacityMVA: 0.01 }];
    const conditions = { outdoorC: 33.5 };
    const side = (project: typeof a) => ({ project, hallId: project.halls[0].id });
    const resultA = evaluateDesignComparison(side(a), conditions);
    const resultB = evaluateDesignComparison(side(b), conditions);
    expect(resultA.facilityLimitKW).toBe(1000);
    expect(resultB.facilityLimitKW).toBe(9.5);
    expect(resultB.facilityKW).toBeGreaterThan(9.5);
    expect(resultA.facilityKW).toBe(resultB.facilityKW);
    expect(evaluateDesignComparison(side(b), { ...conditions, facilityLimitKW: 0 }).facilityLimitKW).toBe(0);
  });

  it('recalculates shared workload and CDU scenarios without writing to the design or subtracting the installed fabric', () => {
    const project = createGpuExampleProject('mi355x', 512);
    const workload = llamaInferenceWorkload(project);
    const original = structuredClone(project);
    const hallId = project.halls[0].id;
    const catalog = resolveCatalog(project, null);
    const cdu = project.equipment.find(item => catalog.items.get(item.catalogId)?.category === 'cdu')!;
    const conditions = { outdoorC: 32, facilityLimitKW: 1100, workload, requestsPerSec: 20 };
    const normal = evaluateDesignComparison({ project, hallId }, conditions);
    const peak = evaluateDesignComparison({ project, hallId }, { ...conditions, requestsPerSec: 40 });
    const maintenance = evaluateDesignComparison({ project, hallId, offlineCduId: cdu.id }, conditions);

    expect(normal.pool?.gpus).toBe(512);
    expect(normal.servedRequestsPerSec).toBe(20);
    expect(normal.outputTokensPerSec).toBe(20 * workload.inference!.outputTokens);
    expect(normal.tpotMs).toBeGreaterThan(0);
    expect(normal.meanItKW).toBeGreaterThan(0);
    expect(normal.energyPerMillionKWh).toBeCloseTo(normal.meanItKW! * 1e6 / (3600 * normal.outputTokensPerSec!));
    expect(peak.servedRequestsPerSec).toBe(40);
    expect(normal.facilityLimitKW).toBe(1100);
    expect(normal.fiberM).toBeGreaterThan(0);
    expect(normal.fiberPaths.length).toBeGreaterThan(0);
    expect(maintenance.offlineCduId).toBe(cdu.id);
    expect(maintenance.liquidMarginKW).toBeLessThan(normal.liquidMarginKW!);
    expect(maintenance.fiberM).toBe(normal.fiberM);
    expect(project).toEqual(original);
  });

  it('keeps infrastructure metrics available when the chosen hall has no inference pool', () => {
    const source = createGpuExampleProject('mi355x', 128);
    const project = createEmptyProject();
    const hallId = project.halls[0].id;
    const result = evaluateDesignComparison({ project, hallId }, { outdoorC: 25, workload: source.workloads[0] });
    expect(result.fiberM).toBe(0);
    expect(result.pool).toBeUndefined();
    expect(result.servedRequestsPerSec).toBeUndefined();
    expect(result.facilityKW).toBeUndefined();
  });

  it('routes the preview fiber to a switch rack moved away from its original row', () => {
    const project = createGpuExampleProject('mi355x', 512);
    const leaf = project.equipment.find(item => item.networkRole === 'scale-out-leaf')!;
    leaf.position = { x: 6.5, y: 12.3 };
    const item = resolveCatalog(project, null).items.get(leaf.catalogId)!;
    const roof = instanceRect(leaf, item);
    const result = evaluateDesignComparison({ project, hallId: project.halls[0].id }, { outdoorC: 32 });
    const endpoints = result.fiberPaths.flatMap(path => [path[0], path.at(-1)!]);
    expect(endpoints.some(endpoint => endpoint.z === item.dims.h && endpoint.x >= roof.x && endpoint.x <= roof.x + roof.w
      && endpoint.y >= roof.y && endpoint.y <= roof.y + roof.d)).toBe(true);
  });
});
