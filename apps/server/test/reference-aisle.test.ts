import { expect, it } from 'vitest';
import * as THREE from 'three';
import { findCatalogItem, rackDeviceLayout, rackDevicePortPanel, rackSlotMap } from '../../../packages/core/src/index.ts';
import { referenceRackDressing } from '../../web/src/viewer/assets/rackDressing.ts';
import {referenceRackCablePlan} from '../../web/src/viewer/assets/referenceRackCables.ts';
import { referenceRows, REFERENCE_ROOM,REFERENCE_LIGHTING } from '../../web/src/viewer/assets/referenceAisle.ts';
import { rackDetailModel } from '../../web/src/viewer/rackDetailModel.ts';
import {referenceServerSpec} from '../../web/src/viewer/assets/referenceServers.ts';

it('keeps a measured 1.5 m clear aisle between six opposing rack footprints', () => {
  const item = findCatalogItem('ubb8-oam-dlc-hpr-5x')!, rows = referenceRows(item.dims.d);
  expect(rows[0].z - item.dims.d/2 - (rows[1].z + item.dims.d/2)).toBeCloseTo(1.5, 8);
  expect(rows.map(r=>r.rotation)).toEqual([0, Math.PI]);
  expect(REFERENCE_ROOM.eyeHeightM).toBe(1.7);
});

it('aims the paired luminaires across the aisle at rack fronts without a ray entering the rack roof first',()=>{
 expect(REFERENCE_LIGHTING.lights).toHaveLength(8);
 const rackLights=REFERENCE_LIGHTING.lights.filter(l=>l.position[2]!==0);
 expect(rackLights).toHaveLength(6);
 for(const light of rackLights){
  expect(Math.abs(light.position[2])).toBeLessThan(REFERENCE_ROOM.aisleClearWidthM/2);
  expect(light.position[2]*light.target[2]).toBeLessThan(0);
  expect(light.target[1]).toBeGreaterThan(0);expect(light.target[1]).toBeLessThan(2.3);
  const fraction=(light.position[1]-2.3)/(light.position[1]-light.target[1]);
  const zAtRoof=light.position[2]+(light.target[2]-light.position[2])*fraction;
  expect(Math.abs(zAtRoof)).toBeLessThan(REFERENCE_ROOM.aisleClearWidthM/2);
 }
 for(const light of REFERENCE_LIGHTING.lights.filter(l=>l.position[2]===0)){
  expect(Math.abs(light.position[0])).toBeGreaterThan(2);
  expect(light.target).toEqual([light.position[0],0,0]);
 }
});

it.each(['liquid','air'] as const)('dresses actual %s catalog sockets in both modes and places rack feet on the floor',cooling => {
  const {item,map}=referenceServerSpec(cooling);
  const expected = rackDeviceLayout(item,map,findCatalogItem).devices.filter(d=>d.kind==='server').reduce((sum,d)=>sum+new Set(rackDevicePortPanel(item,d,findCatalogItem).ports.map(p=>p.cage??p.name)).size,0);
  for (const detailed of [false,true]) {
    const dressed = referenceRackDressing(item,findCatalogItem,detailed);
    expect(dressed.ports).toBe(expected); expect(expected).toBe(cooling==='liquid'?104:52);
    expect(dressed.jackets.map(p=>p.role).sort()).toEqual(['ethernet','oob','roce','storage']);
    for (const g of [...dressed.jackets.map(p=>p.geometry),dressed.sleeves!,...dressed.hardware.map(p=>p.geometry)]) {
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

it('uses shared cabinet packing with axial socket exits, internal returns and explicitly unbound collectors',()=>{
  const item=findCatalogItem('ubb8-oam-dlc-hpr-5x')!,plan=referenceRackCablePlan(item,findCatalogItem);
  expect(plan.record.managerOverflows+plan.record.serviceOverflows+plan.record.roofOverflows).toBe(0);
  expect(plan.record.unboundCollectors).toBe(plan.leads.length);
  for(const {path,socket,group,jacket,device:d,port:p} of plan.leads){
    const {termination}=group,first=path.curves[0],rear=p.face==='rear';
    expect(first.getTangent(0).dot(new THREE.Vector3(0,0,rear?1:-1))).toBeCloseTo(1,6);
    expect(jacket.leadGuides).toHaveLength(4);expect(jacket.roofRoute?.fits).toBe(true);
    expect(Math.abs(jacket.points[3].x)+jacket.radiusM).toBeLessThan(item.dims.w/2);
    expect(path.getPoint(1).y).toBeLessThan(plan.project.halls[0].trayHeight);
    expect(path.getPoint(0).distanceTo(new THREE.Vector3(socket.x,socket.z,-socket.y))).toBeCloseTo(termination.exitM,6);
    for(const v of path.getPoints(500)){
      const inside=Math.abs(v.x)<d.widthM/2&&v.y>d.baseM&&v.y<d.baseM+d.heightM&&v.z>-d.frontM&&v.z<-d.frontM+d.depthM;
      expect(inside).toBe(false);
    }
  }
});
