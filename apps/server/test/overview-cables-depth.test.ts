import {expect,it} from 'vitest';
import * as THREE from 'three';
import {createShowcaseProject,analyzeProject,findCatalogItem,rackSlotMap,rackDeviceLayout,rackDevicePortPanel} from '../../../packages/core/src/index.ts';
import {buildRackCableGeometry} from '../../web/src/viewer/rackCableGeometry.ts';
import {serverFaceRelief} from '../../web/src/viewer/serverFaceRelief.ts';

it('keeps all eight GPU NIC leads in overview at exactly the detailed-view sockets, with no rack selected',()=>{
 const p=createShowcaseProject({nodesPerRack:4}),rack=p.equipment.find(e=>e.catalogId==='amd-mi355x-dlc-4x')!;
 p.equipment=p.equipment.filter(e=>e.id===rack.id||e.hallId===rack.hallId&&findCatalogItem(e.catalogId)?.category==='network-rack');
 const a=analyzeProject(p),overview=buildRackCableGeometry(p,a,rack.hallId,[]),detail=buildRackCableGeometry(p,a,rack.hallId,[rack.id]);
 const source=overview.groups.filter(g=>g.rackId===rack.id),u=source.find(g=>g.fabricKey==='scale-out')!.uStart,be=source.filter(g=>g.uStart===u&&g.fabricKey==='scale-out');
 expect(be).toHaveLength(8);expect(source).toHaveLength(detail.groups.length);expect(source.every(g=>g.ports===1)).toBe(true);
 const lines=overview.buckets.find(b=>b.kind==='roce')!.lines,vertices=new Set(lines.map(p=>JSON.stringify(p)));
 for(const group of be){
  expect(vertices.has(JSON.stringify([group.points[0].x,group.points[0].z,-group.points[0].y]))).toBe(true);
  expect(group.socketPoint).toEqual(detail.groups.find(g=>g.port===group.port)!.socketPoint);
 }
 expect(new Set(be.map(g=>JSON.stringify(g.socketPoint))).size).toBe(8);
 expect(overview.connectorLines.length).toBe(overview.fanCount*2);expect(overview.fanCount).toBeLessThanOrEqual(overview.groups.length);expect(overview.riserCount).toBeLessThan(overview.groups.length);
 expect(overview.buckets.every(b=>!b.tubes&&!b.boots)).toBe(true);expect(overview.omitted).toBe(0);
 for(const b of overview.buckets)expect([...b.lines,...b.trunks].flat().every(Number.isFinite)).toBe(true);
 for(const b of detail.buckets){b.tubes?.dispose();b.boots?.dispose();}for(const g of [detail.sockets,detail.collars,detail.optics,detail.copper])g?.dispose();
});

it('adds projecting server handles and perforated service cassettes without moving or blocking the cable sockets',()=>{
 const p=createShowcaseProject(),rack=p.equipment.find(e=>e.catalogId==='amd-mi355x-dlc-8x')!,item=findCatalogItem(rack.catalogId)!,map=rackSlotMap(item,undefined,findCatalogItem),device=rackDeviceLayout(item,map,findCatalogItem).devices.find(d=>d.kind==='server')!,panel=rackDevicePortPanel(item,device,findCatalogItem);
 const relief=serverFaceRelief(device,panel),material=new THREE.MeshBasicMaterial({side:THREE.DoubleSide}),objects=relief.map(p=>{const m=new THREE.Mesh(p.geometry,material);m.updateMatrixWorld();return m;});
 expect(relief.filter(p=>p.kind==='pcie-bracket')).toHaveLength(10);
 const bounds=new THREE.Box3();for(const p of relief){p.geometry.computeBoundingBox();bounds.union(p.geometry.boundingBox!);expect([...p.geometry.attributes.position.array].every(Number.isFinite)).toBe(true);}
 expect(bounds.min.z).toBeLessThanOrEqual(-.05);expect(relief.some(p=>p.kind==='pull-grip')).toBe(true);
 const ray=new THREE.Raycaster();for(const port of panel.ports){const rear=port.face==='rear',faceObjects=objects.filter((_,i)=>(relief[i].face==='rear')===rear);ray.set(new THREE.Vector3(port.x,port.z,rear?.15:-.15),new THREE.Vector3(0,0,rear?-1:1));expect(ray.intersectObjects(faceObjects)).toHaveLength(0);}
 // A ray beside a cage hits the projecting cassette face, showing that its relief is actual geometry.
 const port=panel.ports.find(p=>p.role==='scale-out')!;ray.set(new THREE.Vector3(port.x+.014,port.z,-.15),new THREE.Vector3(0,0,1));const hit=ray.intersectObjects(objects)[0];expect(hit).toBeDefined();expect(hit.point.z).toBeLessThan(-.009);
 relief.forEach(p=>p.geometry.dispose());material.dispose();
});
