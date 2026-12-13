import { describe, expect, it } from 'vitest';
import {
  analyzeCost,
  analyzeProject,
  analyzeProjectSummary,
  analyzeSchedule,
  createEmptyProject,
  createGpuExampleProject,
  createNvidiaReferenceProject,
  findCatalogItem,
} from '../src/index.ts';

describe('analyzeProjectSummary — lightweight summary without workloads, validation or post-analyses', () => {
  it('matches analyzeProject().summary across reference, GPU example, and empty projects', () => {
    const cases = [
      ['nvidia-ref', createNvidiaReferenceProject().project],
      ['mi355x-2048', createGpuExampleProject('mi355x', 2048)],
      ['helios-6912', createGpuExampleProject('helios-mi455x', 6912)],
      ['empty', createEmptyProject()],
    ] as const;

    for (const [label, project] of cases) {
      const full = analyzeProject(project, undefined, { skipPlacement: true });
      const fast = analyzeProjectSummary(project);
      expect(fast, label).toEqual({
        gpus: full.summary.gpus,
        racks: full.summary.racks,
        itMW: full.summary.itMW,
        capexUSD: full.summary.capexUSD,
        readyForService: full.summary.readyForService,
      });
      expect(analyzeCost(project).capexUSD, `${label} cost`).toBe(full.cost.capexUSD);
      expect(analyzeSchedule(project).readyForServiceDate, `${label} schedule`).toBe(full.schedule.readyForServiceDate);
    }
  });

  it('respects project-scoped catalog extensions and ignores broken workload parameters', () => {
    const base = createNvidiaReferenceProject().project;
    const baseSummary = analyzeProjectSummary(base);
    const project = structuredClone(base);
    const baseRack = findCatalogItem('nvidia-gb300-nvl72')!;
    const customRack = { ...structuredClone(baseRack), id: 'custom-summary-rack', name: 'Custom Summary Rack', compute: { ...baseRack.compute!, gpus: 128 } };
    project.catalogExtensions = [customRack];
    project.equipment.push({
      id: 'eq-custom-summary',
      catalogId: customRack.id,
      hallId: project.halls[0].id,
      tag: 'ZZ-SUM-01',
      position: { x: 1, y: 1 },
      rotationDeg: 0,
    });
    const brokenWorkloads = structuredClone(project);
    brokenWorkloads.workloads = brokenWorkloads.workloads.map((w) => (w.training ? { ...w, training: { ...w.training, globalBatchTokensM: 0, tokensB: NaN } } : w));

    const full = analyzeProject(project, undefined, { skipPlacement: true });
    const fast = analyzeProjectSummary(project);
    const fastBroken = analyzeProjectSummary(brokenWorkloads);
    expect(fast.gpus).toBe(baseSummary.gpus + 128);
    expect(fast).toEqual({
      gpus: full.summary.gpus,
      racks: full.summary.racks,
      itMW: full.summary.itMW,
      capexUSD: full.summary.capexUSD,
      readyForService: full.summary.readyForService,
    });
    expect(fastBroken).toEqual(fast);
  });
});
