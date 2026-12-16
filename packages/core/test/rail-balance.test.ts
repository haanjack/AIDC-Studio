import { describe, expect, it } from 'vitest';
import {
  analyzeProject, buildCableSchedule, buildSwitchUnits, createGpuExampleProject, summarizeCableSchedule,
  type Project,
} from '../src/index.ts';

function landings(project: Project) {
  const analysis = analyzeProject(project);
  const units = buildSwitchUnits(project, analysis);
  const rows = buildCableSchedule(project, analysis).filter(r => r.fabricKey === 'scale-out');
  expect(summarizeCableSchedule(rows, units)).toMatchObject({ unresolvedEnds: 0, overflowPorts: 0 });
  const leaves = new Map(units.filter(u => u.rail !== undefined).map(u => [
    u.id, { u, hosts: new Set<string>(), links: 0, uplinks: 0 },
  ]));
  const byRail = new Map<string, number[]>();
  const landings = new Map<string, string>();
  for (const row of rows) {
    if (row.tier === 'leaf-spine') {
      leaves.get(row.fromEndpoint!.equipmentId + '-U' + row.fromU)!.uplinks++;
    }
    if (row.tier !== 'endpoint-leaf') continue;
    const leaf = leaves.get(row.toEndpoint!.equipmentId + '-U' + row.toU)!;
    const {equipmentId, port} = row.fromEndpoint!;
    const [, node, nic] = /(?:^|:)(N\d+):be(\d+)/.exec(port)!;
    expect(leaf.u.plane).toBe(row.plane);
    if (!row.plane) expect(Number(nic) % leaf.u.rails!).toBe(leaf.u.rail);
    leaf.hosts.add(equipmentId + ':' + node);
    leaf.links++;
    landings.set(equipmentId + ':' + port, leaf.u.id + ':' + row.toEndpoint!.port);
  }
  for (const {u, hosts, links} of leaves.values()) {
    const key = JSON.stringify([u.hallId, u.clusterId, u.podId, u.plane, u.rail]);
    const group = byRail.get(key) ?? [];
    group.push(hosts.size);
    byRail.set(key, group);
    expect(links).toBe(hosts.size);
  }
  return { leaves, byRail, landings };
}

describe('physical leaf allocation within a rail', () => {
  it('balances all eight MI355X rails within and across switch racks, preserving the NIC and uplink split', () => {
    const project = createGpuExampleProject('mi355x', 512);
    const {leaves, byRail, landings: before} = landings(project);
    expect(byRail.size).toBe(8);
    expect(before.size).toBe(512);
    for (const counts of byRail.values()) expect(counts).toEqual([32, 32]);
    for (const {u, uplinks} of leaves.values()) {
      expect(u.downlinks).toBe(59);
      expect(uplinks).toBe(38);
    }
    const racks = [...new Set([...leaves.values()].map(l => l.u.rackId))].sort();
    expect(racks.length).toBeGreaterThan(1);
    // Deliberately put rack names in the opposite order from their stable equipment IDs.
    for (const rack of project.equipment) if (racks.includes(rack.id)) rack.tag = 'NET-' + (racks.length - racks.indexOf(rack.id));
    expect(landings(project).landings).toEqual(before);
  });

  it('counts both 400G NICs on each 800G breakout port and never assigns a lane twice', () => {
    const project = createGpuExampleProject('mi355x', 1024);
    project.network.scaleOut.switchCatalogId = 'broadcom-th6-128x800';
    const { byRail, landings: ports } = landings(project);
    expect(byRail.size).toBe(8);
    for (const counts of byRail.values()) expect(counts).toEqual([64, 64]);
    expect(ports.size).toBe(1024);
    const lanes = new Set(ports.values());
    expect(lanes.size).toBe(1024);
    for (const id of lanes) {
      expect(id).toMatch(/:P\d+\/[12]$/);
      expect(lanes.has(id.slice(0,-1)+(id.endsWith('1')?'2':'1'))).toBe(true);
    }
  });

  it('flags an unavailable rail instead of silently landing on another rail with free ports', () => {
    const project = createGpuExampleProject('mi355x', 512);
    const analysis = analyzeProject(project);
    const units = buildSwitchUnits(project, analysis);
    const net2 = units.find(u => u.rail === 7 && u.rackTag.endsWith('NET2'))!;
    const run = analysis.network.cableRuns.find(r => r.toId === net2.rackId && r.railCounts?.[7])!;
    run.railCounts![7]--;
    run.railCounts![6]++;
    const rows = buildCableSchedule(project,analysis).filter(r => r.fabricKey === 'scale-out');
    expect(summarizeCableSchedule(rows,units).unresolvedEnds).toBeGreaterThan(0);
  });

  it.each([
    ['mi355x', 1024, 8, [42, 43, 43]],
    ['gb200-nvl72', 576, 4, [28, 29, 29, 29, 29]],
    ['vr-nvl72-lpx', 288, 8, [24, 24, 24]],
    ['vr-nvl72', 576, 8, [72, 72]],
  ] as const)('rotates remainders across all leaves of %s at %i GPUs', (example, size, rails, expected) => {
    const {byRail} = landings(createGpuExampleProject(example, size));
    expect(byRail.size).toBe(rails);
    for (const counts of byRail.values()) expect(counts.sort((a,b) => a-b)).toEqual(expected);
  });
});
