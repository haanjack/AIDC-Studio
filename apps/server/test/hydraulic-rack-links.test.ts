import { describe, expect, it } from 'vitest';
import { analyzeProject, buildHallPrims, createGpuExampleProject, simulateHydraulics } from '../../../packages/core/src/index.ts';
import { disposeParts, hydraulicRackParts } from '../../web/src/viewer/geometry/primMeshes.ts';

describe('hydraulic study rack connections', () => {
  it.each([
    ['mi355x', 512], ['mi355x', 1024],
    ['mi355x-amd', 512], ['mi355x-amd', 1024],
    ['helios-mi455x', 216], ['helios-mi455x', 1008],
    ['gb300-nvl72', 144], ['gb300-nvl72', 576],
  ] as const)('keeps both solved drops connected on %s at %i GPUs', (gpu, count) => {
    const project = createGpuExampleProject(gpu, count);
    const hallId = project.halls[0].id;
    const scene = buildHallPrims(project, analyzeProject(project), { hallId, detail: 'pod' });
    const result = simulateHydraulics(project, hallId, project.cooling.hydraulics ?? {});
    expect(result.converged).toBe(true);
    // The solver limits the residual at each junction. Check the entire
    // bank separately, to 10 ppm of the actual circulating flow.
    const pumped = result.pumps.reduce((s, p) => s + p.flowLpm, 0);
    const delivered = result.racks.reduce((s, r) => s + r.flowLpm, 0);
    expect(pumped).toBeGreaterThan(0);
    expect(Math.abs(pumped - delivered) / pumped).toBeLessThan(1e-5);
    const branches = scene.pipes!.runs.filter(r => r.kind === 'branch');
    expect(branches.length).toBeGreaterThan(0);
    expect(branches).toHaveLength(2 * result.racks.length);
    const prims = scene.prims.filter(p => p.meta?.kind === 'rack-socket' || p.meta?.kind === 'rack-handoff');
    for (const branch of branches) {
      const pipe = result.pipes.find(p => p.runId === branch.id)!;
      const tip = branch.points.at(-1)!;
      expect(pipe.points.at(-1)).toEqual(tip);
      const parts = hydraulicRackParts(prims, [pipe]);
      try {
        expect(parts.length, branch.id).toBeGreaterThan(0);
        const ids = new Set(prims.filter(p => (p.meta?.branchRunId ?? p.meta?.runId) === branch.id).map(p => p.id));
        expect(parts.every(part => part.deco || ids.has(part.primId!))).toBe(true);
      } finally {
        disposeParts(parts);
      }
    }
    const first = result.pipes.find(p => p.runId === branches[0].id)!;
    expect(hydraulicRackParts(prims, [{ ...first, medium: 'hose' }])).toEqual([]);
    const shifted = first.segments.map(s => ({ ...s, a: { ...s.a, x: s.a.x + .045 }, b: { ...s.b, x: s.b.x + .045 } }));
    expect(hydraulicRackParts(prims, [{ ...first, segments: shifted }])).toEqual([]);
  });
});
