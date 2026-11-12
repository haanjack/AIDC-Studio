import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { ladderTrayGeometry, jacketBundleGeometry } from '../../web/src/viewer/assets/industrialGeometry.ts';
import { perforatedPanel } from '../../web/src/viewer/assets/perforatedPanel.ts';
import { industrialMaterial } from '../../web/src/viewer/assets/surfaceMaps.ts';
import { findCatalogItem, rackSlotMap } from '../../../packages/core/src/index.ts';
import { rackDetailModel } from '../../web/src/viewer/rackDetailModel.ts';

describe('portable industrial assets', () => {
  it('retains every chassis material group when mixing bevelled boxes and perforated faces', () => {
    const item = findCatalogItem('ubb8-oam-dlc-hpr-5x')!, map = rackSlotMap(item, undefined, findCatalogItem);
    const standard = rackDetailModel(item, map, findCatalogItem), detailed = rackDetailModel(item, map, findCatalogItem, true);
    expect(detailed.parts.length).toBe(standard.parts.length);
    expect(detailed.parts.every(p => p.geometry.attributes.position.count > 0)).toBe(true);
    for (const model of [standard, detailed]) for (const part of model.parts) {
      part.geometry.dispose(); (Array.isArray(part.material) ? part.material : [part.material]).forEach(m => m.dispose());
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
});
