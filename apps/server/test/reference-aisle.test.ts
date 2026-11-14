import { expect, it } from 'vitest';
import * as THREE from 'three';
import { findCatalogItem, rackDeviceLayout, rackDevicePortPanel, rackSlotMap } from '../../../packages/core/src/index.ts';
import { referenceRackDressing } from '../../web/src/viewer/assets/rackDressing.ts';
import { referenceRows, REFERENCE_ROOM } from '../../web/src/viewer/assets/referenceAisle.ts';
import { rackDetailModel } from '../../web/src/viewer/rackDetailModel.ts';

it('keeps a measured 1.5 m clear aisle between six opposing rack footprints', () => {
  const item = findCatalogItem('ubb8-oam-dlc-hpr-5x')!, rows = referenceRows(item.dims.d);
  expect(rows[0].z - item.dims.d/2 - (rows[1].z + item.dims.d/2)).toBeCloseTo(1.5, 8);
  expect(rows.map(r=>r.rotation)).toEqual([0, Math.PI]);
  expect(REFERENCE_ROOM.eyeHeightM).toBe(1.7);
});

it('dresses distinct actual generic sockets in both geometry modes and places rack feet on the floor', () => {
  const item = findCatalogItem('ubb8-oam-dlc-hpr-5x')!, map = rackSlotMap(item,undefined,findCatalogItem);
  const expected = rackDeviceLayout(item,map,findCatalogItem).devices.filter(d=>d.kind==='server').reduce((sum,d)=>sum+new Set(rackDevicePortPanel(item,d,findCatalogItem).ports.map(p=>p.cage??p.name)).size,0);
  for (const detailed of [false,true]) {
    const dressed = referenceRackDressing(item,findCatalogItem,detailed);
    expect(dressed.ports).toBe(expected); expect(expected).toBe(65);
    expect(dressed.jackets.map(p=>p.role).sort()).toEqual(['ethernet','oob','roce','storage']);
    for (const g of [...dressed.jackets.map(p=>p.geometry),dressed.sleeves!]) {
      g.computeBoundingBox(); expect(g.attributes.position.count).toBeGreaterThan(0);
      expect(g.boundingBox!.max.y).toBeLessThanOrEqual(2.73);
      for (const value of g.attributes.position.array) expect(Number.isFinite(value)).toBe(true);
      g.dispose();
    }
    const model = rackDetailModel(item,map,findCatalogItem,detailed), bounds = new THREE.Box3();
    for (const p of model.parts) { p.geometry.computeBoundingBox(); bounds.union(p.geometry.boundingBox!); p.geometry.dispose(); (Array.isArray(p.material)?p.material:[p.material]).forEach(m=>m.dispose()); }
    expect(bounds.min.y).toBeCloseTo(0,6);
    expect(bounds.max.x-bounds.min.x).toBeLessThanOrEqual(item.dims.w+.001);
  }
});
