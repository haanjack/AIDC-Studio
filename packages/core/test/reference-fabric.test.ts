import { expect, it } from 'vitest';
import { analyzeProject, buildCableSchedule, buildSwitchUnits, buildExperimentGraph, testExperimentPath, createGpuExampleProject, getCatalogItem, resolveCatalog, withCatalog, upgradeProject, validateProjectFile, sizeFabricFromCounts, spineSwitchesFor } from '../src/index.ts';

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

it('populates the smallest balanced spine tier for unpublished scales and changed port budgets', () => {
  const wiring = {uniformSpineLinks: true};
  const size = (pods: number, k: number, spineK: number) => sizeFabricFromCounts({portsPerPod: 576, pods, rails: 8, k, spineK, oversubscription: 1, wiring});
  for (const k of [96, 128, 144]) for (const spineK of [96, 128, 144]) for (let pods = 1; pods <= 6; pods++) {
    const r = size(pods, k, spineK);
    const options = Array.from({length: r.upPerLeaf}, (_, i) => i + 1)
      .filter(s => r.upPerLeaf % s === 0 && r.leaves * (r.upPerLeaf / s) <= spineK);
    expect(r.feasible).toBe(options.length > 0);
    if (r.feasible) expect(r.spines).toBe(options[0]);
  }
  expect([3, 5].map(n => size(n, 144, 144).spines)).toEqual([12, 24]);
  expect(sizeFabricFromCounts({portsPerPod: 8, pods: 2, rails: 1, k: 10, oversubscription: 1,
    wiring: {uniformSpineLinks: true, spineGroupSize: 2}}).feasible).toBe(false);
});

it('uses a custom switch with the same ports and stripes actual cables across all 18 spines', () => {
  const p = createGpuExampleProject('dgx-b300', 2304);
  const sw = {...getCatalogItem('nvidia-q3400'), id: 'operator-xdr-switch'};
  p.catalogExtensions = [...(p.catalogExtensions ?? []), sw];
  p.network.scaleOut.switchCatalogId = sw.id;
  withCatalog(resolveCatalog(p), () => {
    const a = analyzeProject(p), rows = buildCableSchedule(p, a).filter(r => r.fabricKey === 'scale-out' && r.tier === 'leaf-spine');
    const pairs = new Map<string, Map<string, number>>();
    for (const r of rows) {
      const leaf = JSON.stringify([r.fromEndpoint!.equipmentId, r.fromU]), spine = JSON.stringify([r.toEndpoint!.equipmentId, r.toU]);
      const targets = pairs.get(leaf) ?? new Map<string, number>();
      targets.set(spine, (targets.get(spine) ?? 0) + 1);
      pairs.set(leaf, targets);
    }
    expect(pairs.size).toBe(32);
    expect([...pairs.values()].every(s => s.size === 18 && [...s.values()].every(links => links === 4))).toBe(true);
    expect(spineSwitchesFor(576, 4, sw, 1, getCatalogItem('nvidia-dgx-b300-4x'), false, 1, 1, sw, false, p.network.scaleOut.closWiring).spines).toBe(18);
    p.network.scaleOut.closWiring = {};
    expect(buildSwitchUnits(p, analyzeProject(p)).filter(s => s.fabricKey === 'scale-out' && s.role === 'spine')).toHaveLength(16);
  });
});

it('keeps the final partial rack group and gives its hosts leaves from the assigned group', () => {
  const p = createGpuExampleProject('gb300-nvl72', 288);
  const sw = {...getCatalogItem('nvidia-sn5600-128x400'), id: 'operator-ethernet-switch'};
  p.catalogExtensions = [sw];
  p.network.scaleOut.switchCatalogId = sw.id;
  p.network.scaleOut.closWiring!.racksPerLeafGroup = 3;
  withCatalog(resolveCatalog(p), () => {
    const a = analyzeProject(p), units = new Map(buildSwitchUnits(p, a).map(u => [JSON.stringify([u.rackId, u.u]), u]));
    const runs = new Map(a.network.cableRuns.map(r => [r.id, r]));
    const targets = buildCableSchedule(p, a).filter(r => r.fabricKey === 'scale-out' && r.tier === 'endpoint-leaf');
    expect(new Set(targets.map(r => runs.get(r.runId!)?.leafGroupId)).size).toBe(2);
    expect(targets.every(r => runs.get(r.runId!)?.leafGroupId === units.get(JSON.stringify([r.toEndpoint!.equipmentId, r.toU]))?.podId)).toBe(true);
    const estimated = spineSwitchesFor(72, 4, sw, 1, getCatalogItem('nvidia-gb300-nvl72'), false, 2, 2, sw, false, p.network.scaleOut.closWiring);
    expect([...units.values()].filter(u => u.fabricKey === 'scale-out' && u.role === 'leaf')).toHaveLength(estimated.leaves);
    expect([...units.values()].filter(u => u.fabricKey === 'scale-out' && u.role === 'spine')).toHaveLength(estimated.spines);
  });
});

it('migrates old saved reference designs once and preserves edited policies', () => {
  for (const id of ['gb300-nvl72', 'dgx-b300'] as const) {
    const p = createGpuExampleProject(id, id === 'dgx-b300' ? 576 : 144);
    const old = structuredClone(p);
    delete old.network.scaleOut.closWiring;
    if (id === 'dgx-b300') old.network.scaleOut.referenceDesign = id;
    if (id === 'gb300-nvl72') old.notes = []; // A renamed or edited historical design retains its wiring.
    const updated = upgradeProject(old);
    expect(updated.network.scaleOut.closWiring).toEqual(p.network.scaleOut.closWiring);
    expect(old.network.scaleOut.closWiring).toBeUndefined();
    expect(upgradeProject(updated)).toBe(updated);
    old.network.scaleOut.closWiring = {uniformSpineLinks: false};
    expect(upgradeProject(old).network.scaleOut.closWiring).toEqual({uniformSpineLinks: false});
  }
});

it('rejects a fractional rack group in imported project wiring', () => {
  const p = createGpuExampleProject('gb300-nvl72', 144);
  expect(validateProjectFile({...p, network: {...p.network, scaleOut: {...p.network.scaleOut, closWiring: {racksPerLeafGroup: 1.5}}}}))
    .toEqual({field: 'network.scaleOut.closWiring'});
});
