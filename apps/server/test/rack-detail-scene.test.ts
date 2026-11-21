import {expect,it} from 'vitest';
import * as THREE from 'three';
import {analyzeProject,createShowcaseProject,rackDeviceLayout,rackCableGroups,rackDevicePortPanel,portAddressName} from '../../../packages/core/src/index.ts';
import {equipmentModelGroups} from '../../web/src/viewer/equipmentModelGroups.ts';
import {rackDetailModel} from '../../web/src/viewer/rackDetailModel.ts';
import {rackPatchPath} from '../../web/src/viewer/cableGeometry.ts';
import {findCatalogItem} from '../../../packages/core/src/index.ts';

const project=createShowcaseProject(),analysis=analyzeProject(project);
it('gives placed leaf switches to the render model and keeps unchanged rack maps and model keys stable',()=>{
 const all=equipmentModelGroups(project.equipment,analysis),leaf=project.equipment.find(e=>e.networkRole==='scale-out-leaf')!,group=all.find(g=>g.instances.some(e=>e.id===leaf.id))!;
 const load=analysis.network.rackLoads!.find(l=>l.rackId===leaf.id)!;
 expect(group.detail).toBe(true);expect(group.rackMap!.slots.filter(s=>s.role==='leaf')).toHaveLength(load.switches.filter(s=>s.role==='leaf').reduce((n,s)=>n+s.count,0));
 const selected=equipmentModelGroups(project.equipment,analysis).find(g=>g.instances.some(e=>e.id===leaf.id))!;
 expect(selected.rackMap).toBe(group.rackMap);expect(selected.key).toBe(group.key);
 const gpu=project.equipment.find(e=>e.catalogId==='amd-mi355x-dlc-8x')!;
 expect(equipmentModelGroups(project.equipment,analysis).find(g=>g.instances.some(e=>e.id===gpu.id))!.detail).toBe(true);
 const model=rackDetailModel(group.item,group.rackMap!,findCatalogItem);
 expect(model.parts.length).toBeGreaterThan(5);
 // Cast through the generated central roof, independently of the path guard's
 // box envelope. A deep solid slab would occupy the upper equipment space.
 const frame=model.parts.find(p=>p.geometry.userData.component==='frame')!,probeMaterial=new THREE.MeshBasicMaterial({side:THREE.DoubleSide}),probe=new THREE.Mesh(frame.geometry,probeMaterial);
 probe.updateMatrixWorld();const h=group.item.dims.h,ray=new THREE.Raycaster(new THREE.Vector3(0,h+.1,0),new THREE.Vector3(0,-1,0));
 const roof=[...new Set(ray.intersectObject(probe).filter(hit=>hit.point.y>h-.05).map(hit=>Number(hit.point.y.toFixed(6))))].sort((a,b)=>a-b);
 expect(roof).toEqual([Number((h-.0095).toFixed(6)),Number((h-.0075).toFixed(6))]);probeMaterial.dispose();
 for(const p of model.parts){expect([...p.geometry.attributes.position.array].every(Number.isFinite)).toBe(true);p.geometry.dispose();for(const m of Array.isArray(p.material)?p.material:[p.material])m.dispose();}
});

it('places the cable connector on the actual switch chassis front and declared numbered port bank',()=>{
 const leaf=project.equipment.find(e=>e.networkRole==='scale-out-leaf')!,group=equipmentModelGroups(project.equipment,analysis).find(g=>g.instances.some(e=>e.id===leaf.id))!;
 const term=rackCableGroups(project,analysis,leaf.hallId,{rackIds:[leaf.id],detail:true}).groups.find(g=>g.fabricKey==='scale-out')!;
 const device=rackDeviceLayout(group.item,group.rackMap!,findCatalogItem).devices.find(d=>d.slot.uStart===term.uStart)!,bank=rackDevicePortPanel(group.item,device,findCatalogItem).ports.find(p=>p.name===portAddressName(term.port!))!,a=leaf.rotationDeg*Math.PI/180,p=term.socketPoint;
 expect(p.x).toBeCloseTo(leaf.position.x+Math.cos(a)*bank.x-Math.sin(a)*(device.frontM+.001));
 expect(p.y).toBeCloseTo(leaf.position.y+Math.sin(a)*bank.x+Math.cos(a)*(device.frontM+.001));
 expect(p.z).toBeCloseTo((leaf.elevation??0)+device.centerM+bank.z);
});

it('uses an axial service lead through the frame opening into an internal manager and unchanged tray endpoint',()=>{
 const rack=project.equipment.find(e=>e.catalogId==='amd-mi355x-dlc-8x')!,group=rackCableGroups(project,analysis,rack.hallId,{rackIds:[rack.id],detail:true}).groups[0];
 const points=group.points.map(p=>new THREE.Vector3(p.x,p.z,-p.y)),curve=rackPatchPath(points,group.leadGuides?.map(p=>new THREE.Vector3(p.x,p.z,-p.y))),first=curve.curves[0];
 expect(group.leadGuides).toHaveLength(2);expect(group.managerFits).toBe(true);expect(curve.getPoint(0).distanceTo(points[0])).toBeLessThan(1e-7);expect(curve.getPoint(1).distanceTo(points.at(-1)!)).toBeLessThan(1e-7);
 const direction=points[1].clone().sub(points[0]).normalize();expect(first.getTangent(0).dot(direction)).toBeCloseTo(1,5);
 const outgoing=first.getTangent(1),incoming=curve.curves[1].getTangent(0);expect(outgoing.dot(incoming)).toBeCloseTo(1,4);
 expect(first.getPoints(40).some(p=>p.y<Math.min(points[0].y,points[3].y)-.005)).toBe(true);
 expect(curve.getPoints(200).every(p=>p.toArray().every(Number.isFinite))).toBe(true);
});

it('keeps the DGX B300 gold bezel above its front-facing ports', () => {
 const item = findCatalogItem('nvidia-dgx-b300-4x')!;
 const group = equipmentModelGroups([{id:'b300',catalogId:item.id,hallId:'hall-a',tag:'B300',position:{x:0,y:0},rotationDeg:0}], null)[0];
 const devices = rackDeviceLayout(item, group.rackMap!, findCatalogItem).devices.filter(device => device.kind === 'server');
 const model = rackDetailModel(item, group.rackMap!, findCatalogItem);
 const mesh = model.parts.find(part => part.geometry.userData.component === 'dgx-bezel-screen')!;
 expect(mesh.geometry.attributes.position.count).toBe(4 * devices.length);
 const ray = new THREE.Raycaster();
 const probe = new THREE.Mesh(mesh.geometry, mesh.material);
 for (const device of devices) {
  const panel = rackDevicePortPanel(item, device, findCatalogItem);
  expect(panel.chassisCooling).toBe('air');
  expect(panel.ports.filter(port => port.role === 'oob')).toHaveLength(2);
  for (const port of panel.ports) {
   expect(port.face).toBe('front');
   ray.set(new THREE.Vector3(port.x,device.centerM+port.z,-device.frontM-.15),new THREE.Vector3(0,0,1));
   expect(ray.intersectObject(probe)).toHaveLength(0);
  }
 }
 for (const part of model.parts) {
  part.geometry.dispose();
  for (const material of Array.isArray(part.material)?part.material:[part.material]) material.dispose();
 }
});
