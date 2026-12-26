import { describe, expect, it } from 'vitest';
import {
  analyzeHydraulics, buildHydraulicGraph, createGpuExampleProject, findCatalogItem, hydraulicSettings,
  type Project, type PipeNetwork, type PipeRun,
} from '../src/index.ts';
import { routePipeForest } from '../src/layout/pipeForest.ts';

function checkCircuits(project: Project) {
  const hall = project.halls[0];
  const { graph, network, unmappedRackIds } = buildHydraulicGraph(project, hall.id, hydraulicSettings(project.cooling.hydraulics));
  expect(unmappedRackIds).toEqual([]);
  const parent = graph.nodes.map((_, i) => i);
  const root = (n: number): number => parent[n] === n ? n : parent[n] = root(parent[n]);
  const degree = graph.nodes.map(() => 0);
  for (const edge of graph.edges) {
    degree[edge.from]++;
    degree[edge.to]++;
    if (edge.kind !== 'pipe') continue;
    // An edge with both ends already connected would close a pipe-only ring.
    const a = root(edge.from), b = root(edge.to);
    expect(a, edge.id).not.toBe(b);
    parent[a] = b;
  }
  expect(degree.filter(d => d === 1)).toEqual([]);
  const pumps = graph.edges.filter(e => e.kind === 'pump');
  expect(pumps.length).toBeGreaterThan(0);
  for (const rack of graph.edges.filter(e => e.kind === 'rack')) {
    expect(root(rack.from)).not.toBe(root(rack.to));
    expect(pumps.some(p => !p.disabled && root(p.to) === root(rack.from) && root(p.from) === root(rack.to))).toBe(true);
  }
  const result = analyzeHydraulics(project, hall.id);
  expect(result.converged).toBe(true);
  expect(result.racks.length).toBeGreaterThan(0);
  expect(result.racks.every(r => r.flowLpm > 0)).toBe(true);
  return { network, result, pumps };
}

describe('automatic TCS routing', () => {
  for (const [model, counts] of [
    ['gb300-nvl72', [72, 144, 288, 576]],
    ['gb200-nvl72', [72, 144, 576]],
    ['vr-nvl72', [72, 144, 576]],
    ['mi355x', [8, 128, 256, 512, 1024, 2048, 4096, 8192]],
    ['helios-mi455x', [72, 216, 1008, 6912]],
  ] as const) for (const n of counts) {
    it(`${model} · ${n} GPUs have separate supply and return trees and circulation through every rack`, () => {
      const { result } = checkCircuits(createGpuExampleProject(model, n));
      expect(result.racks.every(r => r.flowLpm >= r.requiredFlowLpm)).toBe(true);
    }, 30000);
  }

  it('keeps both headers connected to all racks through every single CDU transfer', () => {
    const project = createGpuExampleProject('helios-mi455x', 1008);
    const { network, pumps } = checkCircuits(project);
    expect(network.runs.filter(run => run.part === 'zone-trunk')).toHaveLength(2);
    for (const pump of pumps) {
      const result = analyzeHydraulics(project, project.halls[0].id, {
        ...project.cooling.hydraulics, offlineCduIds: [pump.equipmentId!],
      });
      expect(result.converged).toBe(true);
      expect(result.racks).toHaveLength(14);
      expect(result.racks.every(r => r.flowLpm >= r.requiredFlowLpm)).toBe(true);
      expect(result.pumps.find(p => p.equipmentId === pump.equipmentId)?.flowLpm).toBe(0);
    }
  });

  it.each(['mi355x', 'helios-mi455x', 'gb300-nvl72'] as const)('handles an unequal number of racks and a shared bank without a zone name for %s', model => {
    const project = createGpuExampleProject(model, model === 'mi355x' ? 2048 : model === 'helios-mi455x' ? 1008 : 576);
    const racks = project.equipment.filter(e => findCatalogItem(e.catalogId)?.category === 'gpu-rack');
    const pods = [...new Set(racks.map(e => e.podId))].join(',');
    project.equipment = project.equipment.filter(e => e !== racks.at(-1));
    for (const unit of project.equipment) if (findCatalogItem(unit.catalogId)?.category === 'cdu') unit.meta = { pods };
    const { result, network, pumps } = checkCircuits(project);
    expect(result.racks).toHaveLength(racks.length - 1);
    expect(result.warnings).toEqual([]);
    expect(result.racks.every(r => r.flowLpm >= r.requiredFlowLpm)).toBe(true);
    if (model === 'gb300-nvl72') {
      const shared = network.runs.find(r => r.id === 'tcs-R:SU04-A-CDU1:riser:span2')!;
      const socket = network.runs.find(r => r.id === 'tcs-R:SU04-A-CDU1:riser')!;
      expect(shared).toMatchObject({ kind: 'header', part: 'link' });
      expect(shared.points[0]).toEqual(socket.points.at(-1));
      expect(shared.dnMM).toBeGreaterThan(socket.dnMM);
      expect(pumps.filter(p => p.equipmentId === socket.equipmentId)).toHaveLength(1);
    }
  });

  it('breaks a redundant route at real tees and keeps a crossing on a different circuit independent', () => {
    function pipe(id: string, points: number[][], part: PipeRun['part'] = 'row'): PipeRun {
      return { id, hallId: 'hall', system: 'tcs-supply', kind: 'header', part, cduIds: ['unit'], dnMM: 80,
        points: points.map(([x, y]) => ({ x, y, z: 3 })) };
    }
    const row = pipe('row', [[0, 0], [8, 0]]);
    const extra = pipe('feed', [[1, 0], [1, 4], [7, 4], [7, 0]], 'link');
    const tap = pipe('tap', [[1, 2], [-2, 2]]);
    const other = { ...extra, id: 'return', system: 'tcs-return' as const };
    const network: PipeNetwork = {hallId: 'hall', runs: [row, extra, tap, other], fittings: []};
    const tree = routePipeForest(network);
    expect(tree.runs).toEqual([row, pipe('feed', [[1, 0], [1, 2]], 'link'), tap, other]);
    expect(routePipeForest(tree)).toEqual(tree);
  });
});
