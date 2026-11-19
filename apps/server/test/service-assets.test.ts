import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { serviceEquipmentModel, type ServiceAssetKind } from '../../web/src/viewer/assets/serviceEquipment.ts';
import { wireBasketGeometry } from '../../web/src/viewer/assets/wireBasket.ts';
import { roundedPath } from '../../web/src/viewer/cableGeometry.ts';

describe('modular service equipment', () => {
  it.each(['cdu', 'crah', 'ups'] as ServiceAssetKind[])('keeps %s dimensions and model complexity bounded', kind => {
    const dims = { w: kind === 'crah' ? 1.6 : .9, d: .85, h: 2.1 };
    const model = serviceEquipmentModel(kind, dims);
    expect(model.dims).toEqual(dims); expect(model.ownsMaterials).toBe(true);
    expect(model.parts.length).toBeLessThanOrEqual(16);
    let triangles = 0;
    const bounds = new THREE.Box3();
    for (const part of model.parts) {
      part.geometry.computeBoundingBox(); bounds.union(part.geometry.boundingBox!);
      triangles += (part.geometry.index?.count ?? part.geometry.attributes.position.count) / 3;
      expect(Array.from(part.geometry.attributes.position.array).every(Number.isFinite)).toBe(true);
    }
    expect(bounds.min.y).toBeCloseTo(0, 5); expect(bounds.max.y).toBeCloseTo(dims.h+(kind==='cdu'?.094:0), 5); // roof sockets + FWS caps protrude above the cabinet
    expect(bounds.getSize(new THREE.Vector3()).x).toBeCloseTo(dims.w, 5);
    expect(triangles).toBeLessThan(80_000);
    for (const part of model.parts) { part.geometry.dispose(); (part.material as THREE.Material).dispose(); }
  });

  it('leaves cooler fan apertures open in the front panel', () => {
    const model = serviceEquipmentModel('crah', { w: 1.6, d: .85, h: 2.1 });
    const panel = model.parts.find(p => p.geometry.userData.component === 'fan-panel')!;
    const material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }), mesh = new THREE.Mesh(panel.geometry, material);
    mesh.updateMatrixWorld();
    // Two equally spaced fans in this 1.6 m cabinet, centred at X=±0.38 m.
    const ray = new THREE.Raycaster(new THREE.Vector3(-.38, 2.1 * .24, -1), new THREE.Vector3(0, 0, 1));
    expect(ray.intersectObject(mesh)).toHaveLength(0);
    ray.set(new THREE.Vector3(0, .075, -1), new THREE.Vector3(0, 0, 1));
    expect(ray.intersectObject(mesh).length).toBeGreaterThan(0);
    material.dispose(); model.parts.forEach(p => { p.geometry.dispose(); (p.material as THREE.Material).dispose(); });
  });

  it('builds an open horizontal wire basket around a rounded elbow, with a bounded triangle budget', () => {
    const path = roundedPath([new THREE.Vector3(-1, 0, 0), new THREE.Vector3(1, 0, 0), new THREE.Vector3(1, 0, 2)], .4);
    const parts = wireBasketGeometry(path, .3, .1);
    expect(parts).toHaveLength(1);
    const geometry = parts[0].geometry;
    expect(geometry.attributes.position.count / 3).toBeLessThan(150_000);
    expect(Array.from(geometry.attributes.position.array).every(Number.isFinite)).toBe(true);
    const material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }), mesh = new THREE.Mesh(geometry, material);
    mesh.updateMatrixWorld();
    const ray = new THREE.Raycaster(new THREE.Vector3(-.7, 1, .02), new THREE.Vector3(0, -1, 0));
    expect(ray.intersectObject(mesh)).toHaveLength(0);
    geometry.dispose(); material.dispose();
    expect(() => wireBasketGeometry(new THREE.LineCurve3(new THREE.Vector3(), new THREE.Vector3(0, 2, 0)), .3, .1)).toThrow('horizontal');
  });
});
