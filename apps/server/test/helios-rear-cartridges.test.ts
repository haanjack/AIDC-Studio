import { expect, it } from 'vitest';
import * as THREE from 'three';
import { createGpuExampleProject, findCatalogItem, HELIOS_REAR_CARTRIDGE, rackDeviceLayout, rackSlotMap } from '../../../packages/core/src/index.ts';
import { rackDetailModel } from '../../web/src/viewer/rackDetailModel.ts';
import { rackPowerShelf } from '../../web/src/viewer/rackPowerShelves.ts';
import { wideRackFrame } from '../../web/src/viewer/wideRackDetail.ts';
import { isPlaceable } from '../../web/src/app/derived.ts';
import type { EquipmentModel } from '../../web/src/viewer/models.ts';

function dispose(model: EquipmentModel) {
  for (const { geometry, material } of model.parts) {
    geometry.dispose();
    for (const m of Array.isArray(material) ? material : [material]) m.dispose();
  }
}

it.each(['amd-helios-mi455x', 'amd-helios-mi455x-2nic'])('mounts %s on the ORW seed and renders four rear UALoE cartridges', id => {
  const item = findCatalogItem(id)!;
  const frame = findCatalogItem('orw-meta-frame')!;
  expect(item.dims).toBe(frame.dims);
  expect(item.rackUnits).toBe(frame.rackUnits);
  expect(frame.formFactor).toMatchObject(item.formFactor!);
  const map = rackSlotMap(item, undefined, findCatalogItem);
  const layout = rackDeviceLayout(item, map, findCatalogItem);
  const model = rackDetailModel(item, map, findCatalogItem, true);
  try {
    const cartridges = model.parts.filter(part => String(part.geometry.userData.component).startsWith('ualoe-cartridge-'));
    expect(cartridges).toHaveLength(4);
    for (const { geometry } of cartridges) {
      geometry.computeBoundingBox();
      expect(geometry.boundingBox!.min.z).toBeGreaterThan(0);
      expect(geometry.boundingBox!.max.z).toBeLessThan(item.dims.d / 2);
    }
    expect(map.slots.filter(s=>s.category==='compute-tray')).toHaveLength(18);
    expect(map.slots.filter(s=>s.category==='scaleup-switch-tray')).toHaveLength(6);
    for (const component of ['ualoe-perforation','helios-rear-manifolds','ualoe-retainer','psu-trim','port-frame','helios-rear-power-cover']) {
      expect(model.parts.some(part=>part.geometry.userData.component===component), component).toBe(true);
    }
    const [psuTrim, frontCover, outlet, rearCover, rearCoverEdge] = [
      'psu-trim', 'helios-power-bank-cover', 'psu-rear-outlet', 'helios-rear-power-cover', 'helios-rear-power-cover-edge',
    ].map(component => {
      const part = model.parts.find(part => part.geometry.userData.component === component)!;
      part.geometry.computeBoundingBox();
      return part.geometry.boundingBox!;
    });
    expect(psuTrim.max.x).toBeLessThan(item.dims.w * .33);
    expect(frontCover.max.x).toBeGreaterThan(item.dims.w * .40);
    expect(item.dims.d / 2 - outlet.max.z).toBeLessThan(.075);
    expect(outlet.max.z).toBeLessThan(item.dims.d / 2);
    expect(rearCover.max.z).toBeCloseTo(outlet.max.z, 5);
    expect(rearCoverEdge.max.z).toBeCloseTo(outlet.max.z, 5);
    expect(layout.devices.filter(device => device.kind === 'power').every(device => Math.abs(device.servicePlacement.rearInsetM - .075) < 1e-9)).toBe(true);
    for (const device of layout.devices.filter(d => d.slot.category === 'compute-tray' || d.slot.category === 'scaleup-switch-tray')) {
      expect(device.depthM - device.frontM).toBeCloseTo(item.dims.d / 2 - HELIOS_REAR_CARTRIDGE.centerInsetM - HELIOS_REAR_CARTRIDGE.depthM / 2);
    }
  } finally {
    dispose(model);
  }
});

it.each([
  ['nvidia-gb200-nvl72', 'gb', 8, 6, 1],
  ['nvidia-gb300-nvl72', 'gb', 8, 6, 1],
  ['nvidia-vr-nvl72-dual-800', 'rubin', 4, 2, 3],
] as const)('shows %s power modules in the vendor-documented arrangement', (id, style, count, columns, rows) => {
  const item = findCatalogItem(id)!;
  const map = rackSlotMap(item, undefined, findCatalogItem);
  const shelves = rackDeviceLayout(item, map, findCatalogItem).devices.filter(device => device.kind === 'power');
  expect(shelves).toHaveLength(count);
  const modules: { x: number; y: number }[] = [];
  expect(rackPowerShelf(shelves[0], style, false, (component, _color, _w, _h, _d, x, y) => {
    if (component === 'psu-trim') modules.push({ x, y });
  })).toBe(true);
  expect(modules).toHaveLength(6);
  expect(new Set(modules.map(module => module.x)).size).toBe(columns);
  expect(new Set(modules.map(module => module.y)).size).toBe(rows);
});

it.each([
  ['helios-mi455x','amd-helios-mi455x-2nic'],
] as const)('loads the ORW-based Helios catalog item in the %s sample', (sample,id) => {
  const project = createGpuExampleProject(sample,72);
  const rack = project.equipment.find(e=>e.catalogId===id);
  expect(rack).toBeDefined();
  expect(findCatalogItem(rack!.catalogId)?.asset?.parametricDetail).toBe('helios-rack');
});

it('places the empty ORW frame with open forklift channels and no compute load', () => {
  const item = findCatalogItem('orw-meta-frame')!;
  expect(isPlaceable(item)).toBe(true);
  expect(item.compute).toBeUndefined();
  expect(item.power).toBeUndefined();
  const model = wideRackFrame(item.dims,true);
  try {
    expect(model.parts.some(p=>p.geometry.userData.component==='mounting-rails')).toBe(true);
    const meshes = model.parts.map(p=>new THREE.Mesh(p.geometry,p.material));
    const channel = new THREE.Raycaster(new THREE.Vector3(.25,.055,-1),new THREE.Vector3(0,0,1));
    expect(channel.intersectObjects(meshes)).toHaveLength(0);
    channel.ray.origin.x=0;
    expect(channel.intersectObjects(meshes).length).toBeGreaterThan(0);
  } finally {
    dispose(model);
  }
});
