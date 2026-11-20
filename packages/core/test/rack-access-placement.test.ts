import { describe, expect, it } from 'vitest';
import { analyzeProject, autoSizeHall, buildCableSchedule, buildSwitchUnits, createGpuExampleProject, findCatalogItem, layoutOptionsFromProject, rackSlotMap, type AutoSizeRequest } from '../src/index.ts';

describe('explicit access-switch placement', () => {
  it.each([864, 3456])('keeps both Helios planes and management in the compute rack at %i GPUs', (gpuCount) => {
    const project = createGpuExampleProject('helios-mi455x-rack-top', gpuCount);
    const analysis = analyzeProject(JSON.parse(JSON.stringify(project)));
    const units = buildSwitchUnits(project, analysis);
    const compute = new Set(project.equipment.filter(e => e.catalogId === 'amd-helios-mi455x-rack-top').map(e => e.id));
    for (const rackId of compute) {
      const mounted = units.filter(unit => unit.rackId === rackId);
      expect(mounted.map(unit => [unit.fabricKey, unit.u, unit.plane])).toEqual([
        ['scale-out', 41, 1], ['scale-out', 37, 2], ['oob', 36, undefined],
      ]);
    }
    const cables = buildCableSchedule(project, analysis);
    const toLeaf = cables.filter(row => row.tier === 'endpoint-leaf' && row.fabricKey === 'scale-out');
    expect(toLeaf).toHaveLength(gpuCount * 2);
    expect(toLeaf.every(row => row.fromEndpoint && row.toEndpoint && row.fromEndpoint.equipmentId === row.toEndpoint.equipmentId)).toBe(true);
    expect(cables.every(row => row.fromEndpoint && row.toEndpoint && !row.fromEndpoint.port.includes('?') && !row.toEndpoint.port.includes('?'))).toBe(true);
    const localSwitchManagement = cables.filter(row => row.fabricKey === 'oob' && row.fromEndpoint
      && compute.has(row.fromEndpoint.equipmentId) && /^U(?:37|41):mgmt0$/.test(row.fromEndpoint.port));
    expect(localSwitchManagement).toHaveLength(compute.size * 2);
    expect(analysis.network.unconnectedLinks).toBe(0);
    expect(analysis.network.unreachableRuns).toEqual([]);
    expect(analysis.issues.filter(issue => issue.severity === 'error')).toEqual([]);
  });

  it('replans equipment and cables for dedicated switch racks without storing a stale rack-top assignment', () => {
    const project = createGpuExampleProject('helios-mi455x-rack-top', 864);
    const hall = project.halls[0];
    const options = layoutOptionsFromProject(project, hall);
    const request: AutoSizeRequest = {
      templateId: options.templateId!, template: options.template, pods: options.pods,
      accessPlacement: 'switch-racks', services: options.services, crahCatalogId: options.crahCatalogId,
      autoSize: true, rightSize: true, marginM: 1, budgets: 'fit', podsPerWave: options.podsPerWave,
      servicesZone: 'row-ends', crahStrategy: 'perimeter', crahWalls: 'auto',
      grid: { auto: true, orientation: 'x', columns: 1 },
    };
    expect(autoSizeHall(project, 'missing-hall', request).ok).toBe(false);
    expect(project.network.scaleOut.accessPlacement).toBe('rack-top');
    const result = autoSizeHall(project, hall.id, request);
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error('Dedicated switch-rack layout did not fit');
    expect(result.analysis.summary.gpus).toBe(864);
    expect(project.network.scaleOut.accessPlacement).toBe('switch-racks');
    const units = buildSwitchUnits(project, result.analysis);
    const networkRacks = new Set(project.equipment.filter(e => findCatalogItem(e.catalogId)?.category === 'network-rack').map(e => e.id));
    expect(units.every(unit => networkRacks.has(unit.rackId))).toBe(true);
    expect(result.analysis.network.unconnectedLinks).toBe(0);
  });

  it('reports an undersized standard Helios rack instead of putting its rack-top leaves elsewhere', () => {
    const project = createGpuExampleProject('helios-mi455x', 216);
    project.network.scaleOut.accessPlacement = 'rack-top';
    const analysis = analyzeProject(project);
    expect(analysis.issues.some(issue => issue.id.includes('rack-access:') && issue.messageEn?.includes('rack-top space'))).toBe(true);
    expect(analysis.network.unconnectedLinks).toBeGreaterThan(0);
  });

  it.each(['gb200-nvl72', 'gb300-nvl72', 'vr-nvl72'] as const)('mounts the two NVL72 management switches at the top in %s', (id) => {
    const project = createGpuExampleProject(id, 72);
    const rack = project.equipment.find(e => findCatalogItem(e.catalogId)?.category === 'gpu-rack')!;
    const analysis = analyzeProject(project);
    const installed = buildSwitchUnits(project, analysis).filter(unit => unit.rackId === rack.id);
    expect(installed.map(unit => [unit.fabricKey, unit.u])).toEqual([['oob', 48], ['oob', 47]]);
    const management = buildCableSchedule(project, analysis).filter(row => row.fabricKey === 'oob'
      && row.fromEndpoint?.equipmentId === rack.id && row.toEndpoint?.equipmentId === rack.id);
    expect(new Set(management.map(row => row.toU))).toEqual(new Set([48, 47]));
    const map = rackSlotMap(findCatalogItem(rack.catalogId)!, analysis.network.rackLoads?.find(load => load.rackId === rack.id)?.switches, findCatalogItem);
    expect(map.slots.filter(slot => slot.category === 'compute-tray')).toHaveLength(18);
    expect(map.slots.filter(slot => slot.category === 'scaleup-switch-tray')).toHaveLength(9);
    if (id === 'vr-nvl72') expect(map.slots.filter(slot => slot.category === 'power-shelf').map(slot => slot.units)).toEqual([3, 3, 3, 3]);
  });
});
