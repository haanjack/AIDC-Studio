import { expect, it } from 'vitest';
import { analyzeProject, buildCableSchedule, buildSwitchUnits, buildExperimentGraph, testExperimentPath, createGpuExampleProject } from '../src/index.ts';

it.each([[144, 8, 4], [288, 16, 8], [576, 32, 12]])(
  'wires both published Enterprise planes on %i GPUs', (gpus, leaves, spines) => {
    const project = createGpuExampleProject('gb300-nvl72', gpus);
    const analysis = analyzeProject(project);
    expect(project.scalableUnits?.[0]).toMatchObject({count: gpus / 72, computeRacks: 1});
    const units = buildSwitchUnits(project, analysis).filter(unit => unit.fabricKey === 'scale-out');
    const rows = buildCableSchedule(project, analysis).filter(row => row.fabricKey === 'scale-out');
    const graph = buildExperimentGraph(rows, units, project.equipment);
    const hosts = graph.nodes.filter(node => node.role === 'endpoint');
    expect(graph.unresolved).toBe(0);
    for (const plane of [1, 2]) {
      const switches = units.filter(unit => unit.plane === plane);
      expect(switches.filter(unit => unit.role === 'leaf')).toHaveLength(leaves / 2);
      expect(switches.filter(unit => unit.role === 'spine')).toHaveLength(spines / 2);
      const cables = rows.filter(row => row.plane === plane);
      const endpoints = cables.filter(row => row.tier === 'endpoint-leaf');
      const disabled = cables.map(row => row.connectionKey!);
      const failover = testExperimentPath(graph, hosts[0].id, hosts.at(-1)!.id, disabled);
      expect(failover.valid).toBe(true);
      expect(failover.surviving?.bottleneckGbps).toBe(400);
      expect(endpoints).toHaveLength(gpus);
      expect(cables.filter(row => row.tier === 'leaf-spine')).toHaveLength(gpus);
      expect(new Set(endpoints.map(row => JSON.stringify(row.fromEndpoint))).size).toBe(gpus);
      expect(endpoints.every(row => row.fromEndpoint?.port.endsWith('/' + plane))).toBe(true);
      expect(cables.every(row => row.speedGbps === 400 && row.toPort !== '?' && row.fromPort !== '?')).toBe(true);
    }
  });

it.each([
  ['dgx-b300', 2304, 18], ['dgx-b300', 4608, 36],
  ['gb300-superpod', 2304, 18], ['gb300-superpod', 9216, 72],
] as const)('installs the published spine count for %s at %i GPUs', (id, count, expected) => {
  const project = createGpuExampleProject(id, count);
  const switches = buildSwitchUnits(project, analyzeProject(project));
  expect(switches.filter(s => s.fabricKey === 'scale-out' && s.role === 'spine')).toHaveLength(expected);
});

it('provisions MI355X upstream headroom and negotiates the installed management uplinks', () => {
  const project = createGpuExampleProject('mi355x', 512);
  const analysis = analyzeProject(project);
  const rows = buildCableSchedule(project, analysis);
  const uplinks = rows.filter(row => row.fabricKey === 'oob' && row.tier === 'uplink');
  expect(uplinks.length).toBeGreaterThan(0);
  expect(uplinks.every(row => row.speedGbps === 10)).toBe(true);
  const scale = rows.filter(row => row.fabricKey === 'scale-out');
  const capacity = (tier: string) => scale.filter(row => row.tier === tier).reduce((sum, row) => sum + row.speedGbps!, 0);
  expect(capacity('leaf-spine')).toBeGreaterThanOrEqual(1.16 * capacity('endpoint-leaf'));
  expect(analysis.network.unconnectedLinks).toBe(0);
});
