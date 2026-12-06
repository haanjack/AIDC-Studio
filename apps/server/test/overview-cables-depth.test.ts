import {expect,it} from 'vitest';
import * as THREE from 'three';
import {createShowcaseProject,analyzeProject,findCatalogItem,rackSlotMap,rackDeviceLayout,rackDevicePortPanel,UNSPECIFIED_CABLE_JACKET} from '../../../packages/core/src/index.ts';
import {buildRackCableGeometry} from '../../web/src/viewer/rackCableGeometry.ts';
import {cableVisualKind} from '../../web/src/viewer/cableAppearance.ts';
import {serverFaceRelief} from '../../web/src/viewer/serverFaceRelief.ts';
import {physicalRackCords} from '../../web/src/viewer/cableGeometry.ts';
import {physicalJacketKey,RACK_CABLE_GEOMETRY_MODEL} from '../../web/src/viewer/physicalRackJackets.ts';

it('exports per-port round jackets and bounded rack/role risers without changing addressed connections',()=>{
 const project=createShowcaseProject({nodesPerRack:4}),rack=project.equipment.find(e=>e.catalogId==='amd-mi355x-dlc-4x')!;
 project.equipment=project.equipment.filter(e=>e.id===rack.id||e.hallId===rack.hallId&&findCatalogItem(e.catalogId)?.category==='network-rack');
 const before=JSON.stringify(project),analysis=analyzeProject(project);
 const overview=buildRackCableGeometry(project,analysis,rack.hallId,[],undefined,{includePortHardware:false});
 const native=buildRackCableGeometry(project,analysis,rack.hallId,[],undefined,{includePortHardware:false,physicalOverview:true});
 try{
  expect(JSON.stringify(project)).toBe(before);expect(native.groups).toEqual(overview.groups);expect(native.omitted).toBe(0);
  expect(native.fanCount).toBe(overview.fanCount);expect(native.riserCount).toBe(overview.riserCount);
  expect(native.buckets.every(b=>b.tubes&&b.rackId&&b.physical&&b.lines.length===0&&b.trunks.length===0)).toBe(true);
  expect(new Set(native.buckets.map(b=>b.id)).size).toBe(native.buckets.length);
  expect(native.buckets.reduce((sum,b)=>sum+b.physical!.leadCount,0)).toBe(native.fanCount);
  expect(native.buckets.reduce((sum,b)=>sum+b.physical!.riserCount,0)).toBe(native.riserCount);
  expect(native.buckets.reduce((sum,b)=>sum+b.physical!.jacketCount,0)).toBe(native.jackets!.size);
  expect(native.buckets.every(b=>b.physical!.schema==='aidc.patch-cable-geometry/3'&&b.physical!.diameterBasis==='termination-jacket-radius'&&b.physical!.managerOverflows===0)).toBe(true);
  expect(native.buckets.every(b=>b.physical!.geometryModel===RACK_CABLE_GEOMETRY_MODEL&&b.physical!.serviceOverflows===0&&(b.physical!.networkRouteCount?b.physical!.managerPacking==='source-row-grid'&&b.physical!.managerWidthM>.0145:b.physical!.managerWidthM===.0145))).toBe(true);
  expect(native.buckets.reduce((sum,b)=>sum+b.physical!.cordCount,0)).toBe(physicalRackCords(native.jackets!.values()).size);
  expect(native.buckets.every(b=>b.physical!.cordCount+b.physical!.localCordCount===b.physical!.jacketCount)).toBe(true);
  expect(native.buckets.reduce((sum,b)=>sum+b.physical!.serviceArcCount,0)).toBe([...native.jackets!.values()].filter(j=>j.serviceArcHandleM).length);
  expect(native.buckets.some(b=>b.physical!.serviceFan==='row-preserving-cubic'&&b.physical!.serviceArcCount>0)).toBe(true);
  expect(native.buckets.every(b=>b.physical!.representation==='per-cage-leads;joined-local-cords;cabinet-collectors'&&b.physical!.collectorHandoff==='unbound-representative-route')).toBe(true);
  expect(native.buckets.reduce((sum,b)=>sum+b.physical!.roofPlannedCount,0)).toBe([...native.jackets!.values()].filter(j=>j.group.routing==='overhead').length);
  for(const bucket of native.buckets){
   const cords=native.groups.filter(g=>{
    const jacket=native.jackets!.get(physicalJacketKey(g))!.group;
    return g.rackId===bucket.rackId&&g.routing!=='local'&&
     cableVisualKind(jacket.fabric,jacket.fabricKey,project.network.scaleOut.fabric)===bucket.kind&&
     (jacket.jacket?.color??UNSPECIFIED_CABLE_JACKET)===bucket.color;
   });
   const unique=new Set(cords.map(g=>JSON.stringify([g.socketPoint,g.points[0]])));
   expect(bucket.physical!.managerRouting).toBe('internal-side-channel');
   expect(bucket.physical!.bundledCordCount).toBe(unique.size);
  }
  expect(native.sockets).toBeNull();expect(native.connectorLines).toEqual([]);
  const source=native.groups.filter(g=>g.rackId===rack.id&&g.fabricKey==='scale-out'),firstU=source[0].uStart;
  const eight=source.filter(g=>g.uStart===firstU);expect(eight).toHaveLength(8);
  const geometry=native.buckets.find(b=>b.rackId===rack.id&&b.kind==='roce')!.tubes!,positions=geometry.attributes.position;
  for(const group of eight){
   const center=new THREE.Vector3(group.points[0].x,group.points[0].z,-group.points[0].y),direction=new THREE.Vector3(group.points[1].x,group.points[1].z,-group.points[1].y).sub(center).normalize();
   const ring=new Map<string,THREE.Vector3>();
   for(let i=0;i<positions.count;i++){
    const point=new THREE.Vector3().fromBufferAttribute(positions,i),delta=point.clone().sub(center);
    if(Math.abs(delta.dot(direction))<1e-5&&Math.abs(delta.length()-group.termination.radiusM)<1e-5)ring.set(point.toArray().map(v=>v.toFixed(6)).join(','),point);
   }
   expect(ring.size).toBe(8);
   const actual=[...ring.values()].reduce((sum,p)=>sum.add(p),new THREE.Vector3()).multiplyScalar(1/ring.size);
   expect(actual.distanceTo(center)).toBeLessThan(2e-6);
  }
  for(const bucket of native.buckets){
   const g=bucket.tubes!;expect(g.index!.count).toBeGreaterThan(0);
   expect([...g.attributes.position.array,...g.attributes.normal.array,...g.attributes.uv.array].every(Number.isFinite)).toBe(true);
  }
 }finally{for(const data of [overview,native])for(const b of data.buckets){b.tubes?.dispose();b.boots?.dispose();}}
});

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
