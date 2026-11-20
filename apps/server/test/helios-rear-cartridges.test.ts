import { expect, it } from 'vitest';
import * as THREE from 'three';
import { createGpuExampleProject, findCatalogItem, rackSlotMap } from '../../../packages/core/src/index.ts';
import { rackDetailModel } from '../../web/src/viewer/rackDetailModel.ts';
import { wideRackFrame } from '../../web/src/viewer/wideRackDetail.ts';
import { isPlaceable } from '../../web/src/app/derived.ts';
import type { EquipmentModel } from '../../web/src/viewer/models.ts';

function dispose(model: EquipmentModel) {
  for (const { geometry, material } of model.parts) {
    geometry.dispose();
    for (const m of Array.isArray(material) ? material : [material]) m.dispose();
  }
}

it.each(['amd-helios-mi455x', 'amd-helios-mi455x-2nic', 'amd-helios-mi455x-rack-top'])('mounts %s on the ORW seed and renders four rear UALoE cartridges', id => {
  const item = findCatalogItem(id)!;
  const frame = findCatalogItem('orw-meta-frame')!;
  expect(item.dims).toBe(frame.dims);
  expect(item.rackUnits).toBe(frame.rackUnits);
  expect(frame.formFactor).toMatchObject(item.formFactor!);
  const map = rackSlotMap(item, undefined, findCatalogItem);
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
    for (const component of ['ualoe-perforation','helios-rear-manifolds','ualoe-retainer','psu-trim','port-frame']) {
      expect(model.parts.some(part=>part.geometry.userData.component===component), component).toBe(true);
    }
  } finally {
    dispose(model);
  }
});

it.each([
  ['helios-mi455x','amd-helios-mi455x-2nic'],
  ['helios-mi455x-rack-top','amd-helios-mi455x-rack-top'],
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
