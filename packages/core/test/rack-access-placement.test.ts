import { heliosCapacityFixture } from './fixtures/heliosCapacity.ts';
import { describe, expect, it } from 'vitest';
import { accessPlacementImpacts, addHall, analyzeProject, autoSizeHall, buildCableSchedule, buildSwitchUnits, catalogItems, createGpuExampleProject, findCatalogItem, findGpuExample, layoutOptionsFromProject, rackSlotMap, upgradeProject, type AutoSizeRequest } from '../src/index.ts';

describe('explicit access-switch placement', () => {
  it('loads the retired Helios study at reference dimensions and rejects its saved rack-top selection', () => {
    const legacy = 'amd-helios-mi455x-rack-top';
    const project = heliosCapacityFixture();
    const rack = project.equipment.find(e => e.catalogId === 'amd-helios-mi455x-2nic')!;
    rack.catalogId = legacy;
    project.scalableUnits![0].platformId = legacy;
    project.network.scaleOut.accessPlacement = 'rack-top';
    const upgraded = upgradeProject(project);
    const analysis = analyzeProject(upgraded);
    expect(upgraded.equipment.find(e => e.id === rack.id)).toMatchObject({ catalogId: 'amd-helios-mi455x-2nic', position: rack.position });
    expect(upgraded.scalableUnits![0].platformId).toBe('amd-helios-mi455x-2nic');
    expect(upgradeProject(upgraded)).toBe(upgraded);
    expect(findGpuExample('helios-mi455x-rack-top')).toBeUndefined();
    expect(catalogItems().some(item => item.id === legacy)).toBe(false);
    expect(findCatalogItem(legacy)).toBe(findCatalogItem('amd-helios-mi455x-2nic'));
    expect(buildSwitchUnits(upgraded, analysis).filter(unit => unit.rackId === rack.id).map(unit => [unit.fabricKey, unit.u])).toEqual([['oob', 44]]);
    expect(analysis.issues.some(issue => issue.id.includes('rack-access:') && issue.refs?.includes(rack.id) && issue.severity === 'error')).toBe(true);
    const map = rackSlotMap(findCatalogItem(legacy)!, analysis.network.rackLoads?.find(load => load.rackId === rack.id)?.switches, findCatalogItem);
    expect(map.totalU).toBe(44);
    expect(map.slots.filter(slot => slot.category === 'power-shelf').map(slot => slot.units)).toEqual(Array(9).fill(2));
  });

  it('replans equipment and cables for dedicated switch racks without storing a stale rack-top assignment', () => {
    const project = heliosCapacityFixture();
    project.network.scaleOut.accessPlacement = 'rack-top';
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

  it('reports when a draft layout would disconnect an existing hall', () => {
    const seed = heliosCapacityFixture();
    const [existing] = seed.halls;
    const options = layoutOptionsFromProject(seed, existing);
    const request: AutoSizeRequest = {
      templateId: options.templateId!, template: options.template, pods: 1,
      services: options.services, crahCatalogId: options.crahCatalogId,
      autoSize: true, rightSize: true, marginM: 1, budgets: 'fit', podsPerWave: options.podsPerWave,
      servicesZone: 'row-ends', crahStrategy: 'perimeter', crahWalls: 'auto',
      grid: { auto: true, orientation: 'x', columns: 1 },
    };
    expect(autoSizeHall(seed, existing.id, {
      ...request, accessPlacement: 'switch-racks', template: { ...request.template, gpuRackCatalogId: 'amd-helios-mi455x' },
    }).ok).toBe(true);
    const { project, hallId } = addHall(seed, { name: 'Hall B' });
    expect(analyzeProject(project).network.unconnectedLinks).toBe(0);
    const draft = structuredClone(project);
    const result = autoSizeHall(draft, hallId, { ...request, accessPlacement: 'rack-top' });
    if (!result.ok) throw new Error('Rack-top draft did not fit');
    expect(accessPlacementImpacts(project, draft, result.analysis, hallId)).toEqual([
      { hallId: existing.id, lostLinks: 432, newUnplacedGroups: 6, newUnreachableRuns: 0 },
    ]);
    expect(accessPlacementImpacts(draft, draft, result.analysis, hallId)).toEqual([]);
  });

  it('uses the same upper slot for a composed Dell rack in the cable schedule and the elevation', () => {
    const project = createGpuExampleProject('gb300-nvl72', 72);
    project.network.scaleOut.accessPlacement = 'management-top';
    const rack = project.equipment.find(e => e.catalogId === 'nvidia-gb300-nvl72')!;
    rack.catalogId = 'dell-xe9785l-mi355x-8x';
    const analysis = analyzeProject(project);
    const load = analysis.network.rackLoads?.find(entry => entry.rackId === rack.id);
    const map = rackSlotMap(findCatalogItem(rack.catalogId)!, load?.switches, findCatalogItem);
    expect(map.slots[0]).toMatchObject({ category: 'switch', catalogId: 'nvidia-sn2201', uStart: 44, uEnd: 44 });
    expect(map.slots.filter(slot => slot.category === 'gpu-node')).toHaveLength(8);
    const localOob = buildCableSchedule(project, analysis).filter(row => row.fabricKey === 'oob'
      && row.fromEndpoint?.equipmentId === rack.id && row.toEndpoint?.equipmentId === rack.id);
    expect(localOob.length).toBeGreaterThan(0);
    expect(new Set(localOob.map(row => row.toU))).toEqual(new Set([44]));
  });

  it.each(['gb200-nvl72', 'gb300-nvl72', 'vr-nvl72'] as const)('mounts the two NVL72 management switches at the top in %s', (id) => {
    const project = createGpuExampleProject(id, 72);
    expect(project.network.scaleOut.accessPlacement).toBe('reference');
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

  it('uses the Helios management bay in reference mode and the network rack when explicitly selected', () => {
    const project = createGpuExampleProject('helios-mi455x', 72);
    const rack = project.equipment.find(e => e.catalogId === 'amd-helios-mi455x-2nic')!;
    const installed = () => buildSwitchUnits(project, analyzeProject(project)).filter(unit => unit.rackId === rack.id);
    expect(project.network.scaleOut.accessPlacement).toBe('reference');
    expect(installed().map(unit => [unit.fabricKey, unit.u])).toEqual([['oob', 44]]);
    project.network.scaleOut.accessPlacement = 'switch-racks';
    expect(installed()).toEqual([]);
  });
});
