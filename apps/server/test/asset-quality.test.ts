import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { bevelBox, ladderTrayGeometry, verticalCableLadderGeometry, jacketBundleGeometry } from '../../web/src/viewer/assets/industrialGeometry.ts';
import { perforatedPanel } from '../../web/src/viewer/assets/perforatedPanel.ts';
import { industrialMaterial } from '../../web/src/viewer/assets/surfaceMaps.ts';
import { findCatalogItem, rackSlotMap } from '../../../packages/core/src/index.ts';
import type {Prim} from '../../../packages/core/src/index.ts';
import { rackDetailModel } from '../../web/src/viewer/rackDetailModel.ts';
import {trayParts} from '../../web/src/viewer/geometry/primMeshes.ts';

describe('portable industrial assets', () => {
  it.each(['x','y'] as const)('keeps a %s-row drop at its exact planning envelope while exposing its centre',axis=>{
    const drop:Prim={id:'drop:test',emitter:'drop',cls:'IN-overhead',shape:'bar',a:{x:2,y:3,z:1.5},b:{x:2,y:3,z:2.14},halfW:.06,halfH:.04,layer:'drops',rowId:'r1'};
    const tray:Prim={...drop,id:'tray:test',emitter:'tray',a:{x:2,y:3,z:2.14},b:{x:axis==='x'?4:2,y:axis==='y'?5:3,z:2.14}};
    const before=JSON.stringify([drop,tray]);
    for(const detailed of [false,true]){
      const all=trayParts([drop,tray],{detailed}),parts=all.filter(p=>p.primId===drop.id),material=new THREE.MeshBasicMaterial({side:THREE.DoubleSide});
      const mesh=new THREE.Mesh(parts[0].g,material);mesh.updateMatrixWorld();
      const box=new THREE.Box3().setFromObject(mesh),expected=new THREE.Box3(new THREE.Vector3(1.94,1.5,-3.04),new THREE.Vector3(2.06,2.14,-2.96));
      expect(box.min.distanceTo(expected.min)).toBeLessThan(1e-6);expect(box.max.distanceTo(expected.max)).toBeLessThan(1e-6);
      const ray=new THREE.Raycaster(axis==='x'?new THREE.Vector3(2,1.7736,-3.2):new THREE.Vector3(1.8,1.7736,-3),axis==='x'?new THREE.Vector3(0,0,1):new THREE.Vector3(1,0,0));
      expect(ray.intersectObject(mesh)).toHaveLength(0);
      all.forEach(p=>p.g.dispose());material.dispose();
    }
    expect(JSON.stringify([drop,tray])).toBe(before);
  });
  it('leaves vertical cable drops open between sparse rungs in both quality modes',()=>{
    for(const detailed of [false,true]){
      const parts=verticalCableLadderGeometry({width:.12,height:.614,depth:.12},detailed),material=new THREE.MeshBasicMaterial({side:THREE.DoubleSide});
      const mesh=new THREE.Mesh(parts[0].geometry,material);mesh.updateMatrixWorld();
      const size=new THREE.Box3().setFromObject(mesh).getSize(new THREE.Vector3());
      expect(size.x).toBeCloseTo(.12,6);expect(size.y).toBeCloseTo(.614,6);expect(size.z).toBeCloseTo(.12,6);
      // The actual roof branch formerly disappeared into a full .12 m metal box.
      const ray=new THREE.Raycaster(new THREE.Vector3(0,.2736,-.2),new THREE.Vector3(0,0,1));
      expect(ray.intersectObject(mesh)).toHaveLength(0);
      ray.set(new THREE.Vector3(0,.006,-.2),new THREE.Vector3(0,0,1));expect(ray.intersectObject(mesh).length).toBeGreaterThan(0);
      ray.set(new THREE.Vector3(.059,.2736,-.2),new THREE.Vector3(0,0,1));expect(ray.intersectObject(mesh).length).toBeGreaterThan(0);
      expect(parts[0].geometry.userData.openings).toBe(true);parts.forEach(p=>p.geometry.dispose());material.dispose();
    }
  });
  it('retains every chassis material group when mixing bevelled boxes and perforated faces', () => {
    const item = findCatalogItem('ubb8-oam-dlc-hpr-5x')!, map = rackSlotMap(item, undefined, findCatalogItem);
    const standard = rackDetailModel(item, map, findCatalogItem), detailed = rackDetailModel(item, map, findCatalogItem, true);
    const fixtures = detailed.parts.filter(p => p.geometry.userData.component?.startsWith('interior-light-'));
    expect(fixtures.map(p => p.geometry.userData.component).sort()).toEqual([
      'interior-light-housing', 'interior-light-left', 'interior-light-right',
    ]);
    expect(detailed.parts.length - fixtures.length).toBe(standard.parts.length);
    expect(detailed.parts.every(p => p.geometry.attributes.position.count > 0)).toBe(true);
    for (const model of [standard, detailed]) for (const part of model.parts) {
      part.geometry.dispose(); (Array.isArray(part.material) ? part.material : [part.material]).forEach(m => m.dispose());
    }
  });
  it.each([false, true])('retains both inward-facing Helios LED strips in the rack model (detail %s)', detailed => {
    const item = findCatalogItem('amd-helios-mi455x')!;
    const model = rackDetailModel(item, rackSlotMap(item, undefined, findCatalogItem), findCatalogItem, detailed);
    try {
      for (const [side, name] of [[-1, 'left'], [1, 'right']] as const) {
        const fixture = model.parts.find(part => part.geometry.userData.component === `interior-light-${name}`)!;
        expect(fixture.material).toMatchObject({ name: `aidc-rack-interior-light-${name}`, emissive: { r: 0, g: 0, b: 0 } });
        fixture.geometry.computeBoundingBox();
        const bounds = fixture.geometry.boundingBox!;
        expect(bounds.getCenter(new THREE.Vector3()).x).toBeCloseTo(side * (item.dims.w / 2 - .058), 5);
        expect(bounds.min.z).toBeGreaterThan(-item.dims.d / 2);
      }
    } finally {
      for (const { geometry, material } of model.parts) {
        geometry.dispose(); (Array.isArray(material) ? material : [material]).forEach(entry => entry.dispose());
      }
    }
  });
  it('leaves the tray deck open between rungs and retains its nominal envelope in both quality modes', () => {
    for (const detailed of [false, true]) {
      const parts = ladderTrayGeometry({ length: 2, width: .45, height: .12 }, detailed);
      const mesh = new THREE.Mesh(parts.find(p => p.material === 'tray')!.geometry, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
      mesh.updateMatrixWorld();
      const ray = new THREE.Raycaster(new THREE.Vector3(.12, 1, 0), new THREE.Vector3(0, -1, 0));
      expect(ray.intersectObject(mesh)).toHaveLength(0);
      const bounds = new THREE.Box3().setFromObject(mesh);
      expect(bounds.getSize(new THREE.Vector3()).toArray()).toEqual(expect.arrayContaining([expect.closeTo(2, 5), expect.closeTo(.12, 5), expect.closeTo(.45, 5)]));
      ray.set(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, -1, 0));
      expect(ray.intersectObject(mesh).length).toBeGreaterThan(0);
      parts.forEach(p => p.geometry.dispose()); (mesh.material as THREE.Material).dispose();
    }
  });

  it('exports ventilation as genuine openings with a bounded triangle cost', () => {
    const geometry = perforatedPanel(.06, .06, .006, 100);
    const material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }), mesh = new THREE.Mesh(geometry, material);
    mesh.updateMatrixWorld();
    const ray = new THREE.Raycaster(new THREE.Vector3(-.027, -.027, .1), new THREE.Vector3(0, 0, -1));
    expect(ray.intersectObject(mesh)).toHaveLength(0);
    ray.set(new THREE.Vector3(-.0299, -.027, .1), new THREE.Vector3(0, 0, -1));
    expect(ray.intersectObject(mesh).length).toBeGreaterThan(0);
    expect(geometry.attributes.position.count / 3).toBeLessThanOrEqual(100 * 48);
    geometry.dispose(); material.dispose();
  });

  it('exports open Helios cartridge screens in front of a recessed body', () => {
    const item = findCatalogItem('amd-helios-mi455x-2nic')!;
    const model = rackDetailModel(item, rackSlotMap(item, undefined, findCatalogItem), findCatalogItem, true);
    const screen = model.parts.find(part => part.geometry.userData.component === 'ualoe-perforation')!;
    expect(model.parts.some(part => part.geometry.userData.component === 'ualoe-rear-cover')).toBe(false);
    const material = new THREE.MeshBasicMaterial({side: THREE.DoubleSide});
    const mesh = new THREE.Mesh(screen.geometry, material);
    mesh.updateMatrixWorld();
    const positions = screen.geometry.getAttribute('position');
    const ray = new THREE.Raycaster();
    let through = 0;
    for (let sample = 0; sample < 32; sample++) {
      ray.set(new THREE.Vector3(positions.getX(0) + (sample - 16) * .0005, positions.getY(5), item.dims.d), new THREE.Vector3(0, 0, -1));
      if (!ray.intersectObject(mesh).length) through++;
    }
    expect(through).toBeGreaterThan(0);
    expect(through).toBeLessThan(32);
    for (const part of model.parts) {
      part.geometry.dispose();
      for (const mat of Array.isArray(part.material) ? part.material : [part.material]) mat.dispose();
    }
    material.dispose();
  });

  it('shares portable ORM maps with a full blue metalness multiplier and non-color normal data', () => {
    const material = industrialMaterial('galvanized', '#bfc8cf', .85);
    expect(material.roughnessMap).toBe(material.metalnessMap);
    expect(material.normalMap!.colorSpace).toBe(THREE.NoColorSpace);
    const image = material.metalnessMap!.image as { data: Uint8Array };
    expect(image.data[2]).toBe(255);
    expect(image.data[1]).toBeLessThan(255);
    material.dispose();
  });

  it('keeps representative round cable strands inside the original bundle envelope', () => {
    const path = new THREE.LineCurve3(new THREE.Vector3(0, 0, 0), new THREE.Vector3(2, 0, 0));
    const geometry = jacketBundleGeometry(path, .02, true);
    geometry.computeBoundingBox();
    const size = geometry.boundingBox!.getSize(new THREE.Vector3());
    expect(size.x).toBeCloseTo(2, 4);
    expect(size.y).toBeLessThanOrEqual(.04); expect(size.z).toBeLessThanOrEqual(.04);
    for (const value of geometry.attributes.position.array) expect(Number.isFinite(value)).toBe(true);
    geometry.dispose();
  });

  it('uses plain boxes for sub-millimetre bevels and keeps rounded bevels on macro cabinet members', () => {
    const thin = bevelBox(.0012, .014, .016, .0012);
    const macro = bevelBox(.024, .5, .035, .0012);
    try {
      expect((thin.index?.count ?? thin.attributes.position.count) / 3).toBe(12);
      expect((macro.index?.count ?? macro.attributes.position.count) / 3).toBeGreaterThan(12);
    } finally {
      thin.dispose();
      macro.dispose();
    }
  });
});
