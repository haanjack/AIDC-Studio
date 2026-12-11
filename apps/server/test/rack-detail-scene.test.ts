import {expect,it} from 'vitest';
import * as THREE from 'three';
import {analyzeProject,createShowcaseProject,rackDeviceLayout,rackCableGroups,rackDevicePortPanel,portAddressName,rackSlotMap} from '../../../packages/core/src/index.ts';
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
 const switchFace = model.parts.find(part => part.geometry.userData.component === 'body-network')!;
 expect((switchFace.material as THREE.MeshStandardMaterial).color.getHexString()).toBe('383838');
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
 const body = model.parts.find(part => part.geometry.userData.component === 'body-server')!;
 const fascia = model.parts.find(part => part.geometry.userData.component === 'dgx-front-fascia')!;
 expect((body.material as THREE.MeshStandardMaterial).color.getHexString()).toBe('9c9c99');
 expect((fascia.material as THREE.MeshStandardMaterial).color.getHexString()).toBe('272727');
 expect((fascia.material as THREE.MeshStandardMaterial).name).toBe('aidc-demo-coated-panel');
 const mesh = model.parts.find(part => part.geometry.userData.component === 'dgx-bezel-screen')!;
 expect(mesh.geometry.attributes.position.count).toBe(4 * devices.length);
 expect((mesh.material as THREE.MeshStandardMaterial).map?.name).toBe('aidc-dgx-b300-bezel-weave');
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

it('limits the procedural GB300 gold finish to the tray faces and trim', () => {
 const item = findCatalogItem('nvidia-gb300-nvl72')!;
 const group = equipmentModelGroups([{id:'gb300',catalogId:item.id,hallId:'hall-a',tag:'GB300',position:{x:0,y:0},rotationDeg:0}], null)[0];
 const model = rackDetailModel(item, group.rackMap!, findCatalogItem);
 const parts = new Map(model.parts.map(part => [part.geometry.userData.component, part]));
 for (const key of ['gb300-compute-face','gb300-nvlink-face','nvl-gold-trim']) {
  const part = parts.get(key)!;
  expect(part.tint).toBe(false);
  expect((part.material as THREE.MeshStandardMaterial).metalness).toBeGreaterThan(.6);
 }
 const body = parts.get('body-gold-server')!.material as THREE.MeshStandardMaterial;
 expect(body.color.getHexString()).toBe('2e2e2d');
 for (const part of model.parts) {
  part.geometry.dispose();
  for (const material of Array.isArray(part.material)?part.material:[part.material]) material.dispose();
 }
});

it.each([
 ['nvidia-q3400', 72, 'ib-xdr-800'],
 ['nvidia-sn5600-128x400', 64, 'spectrumx-400'],
 ['generic-roce-400', 64, 'roce-generic-400'],
 ['broadcom-th6-128x800', 128, 'roce-generic-800'],
] as const)('keeps all %s data cage apertures distinct and open through the rendered face', (catalogId, count, fabric) => {
 const item = findCatalogItem('network-rack-48u')!;
 const slots = rackSlotMap(item,[{catalogId,fabric,fabricKey:'scale-out',count:1,role:'leaf'}],findCatalogItem);
 const device = rackDeviceLayout(item,slots,findCatalogItem).devices.find(d => d.slot.catalogId === catalogId)!;
 const panel = rackDevicePortPanel(item,device,findCatalogItem);
 const ports = panel.ports.filter(port => port.logicalLane === 0);
 expect(ports).toHaveLength(count);
 if (catalogId === 'nvidia-q3400') {
  const rowSizes = new Map<number,number>();
  for (const port of ports) rowSizes.set(port.z,(rowSizes.get(port.z)??0)+1);
  expect([...rowSizes.values()]).toEqual([12,12,12,12,12,12]);
  expect(ports[0].x).toBeGreaterThan(ports[24].x);
  expect(ports[0].z).toBeGreaterThan(ports[5].z);
 }
 const model = rackDetailModel(item,slots,findCatalogItem);
 const neutral = !catalogId.startsWith('nvidia-');
 const face = model.parts.find(part => part.geometry.userData.component === (neutral?'neutral-switch-face':'body-network'))!;
 if (neutral) {
  const rows=new Map<number,number>();
  for (const port of ports) rows.set(port.z,(rows.get(port.z)??0)+1);
  expect([...rows.values()]).toEqual(Array(count/16).fill(16));
  expect(ports[8].x-ports[7].x).toBeGreaterThan(ports[7].x-ports[6].x+.005);
  expect(model.parts.some(part => String(part.geometry.userData.component).startsWith('role-'))).toBe(false);
 }
 const material = new THREE.MeshBasicMaterial({side:THREE.DoubleSide});
 const probe = new THREE.Mesh(face.geometry,material);
 const ray = new THREE.Raycaster(undefined,undefined,0,.015);
 const forward = new THREE.Vector3(0,0,1);
 for (const [i,port] of ports.entries()) {
  for (const peer of ports.slice(i+1)) {
   const horizontalGap = Math.abs(port.x-peer.x)-(port.widthM+peer.widthM)/2;
   const verticalGap = Math.abs(port.z-peer.z)-(port.heightM+peer.heightM)/2;
   expect(Math.max(horizontalGap,verticalGap),`${port.cage} and ${peer.cage}`).toBeGreaterThan(0);
  }
  for (const corner of [-.4,0,.4]) {
   ray.set(new THREE.Vector3(port.x+port.widthM*corner,device.centerM+port.z+port.heightM*corner,-device.frontM-.010),forward);
   expect(ray.intersectObject(probe),port.cage).toHaveLength(0);
  }
 }
 material.dispose();
 for (const part of model.parts) {
  part.geometry.dispose();
  for (const finish of Array.isArray(part.material)?part.material:[part.material]) finish.dispose();
 }
});

it('deduplicates visually identical racks across pods and planes while keeping distinct layouts separate', () => {
 const helios = findCatalogItem('amd-helios-mi455x-2nic')!;
 const net = findCatalogItem('network-rack-48u')!;
 const makeRack = (id: string, catalogId: string, x: number) => ({ id, catalogId, hallId: 'hall-a', tag: id, position: { x, y: 0 }, rotationDeg: 0 as const });
 const items = [
  makeRack('h1', helios.id, 0),
  makeRack('h2', helios.id, 2),
  makeRack('n-p1', net.id, 4),
  makeRack('n-p3', net.id, 6),
  makeRack('n-spine', net.id, 8),
 ];
 const fakeAnalysis = {
  network: {
   rackLoads: [
    { rackId: 'h1', switches: [{ catalogId: 'generic-roce-400', role: 'leaf' as const, fabric: 'Ethernet 400G', fabricKey: 'frontend', count: 1, podId: 'rack-access:h1' }] },
    { rackId: 'h2', switches: [{ catalogId: 'generic-roce-400', role: 'leaf' as const, fabric: 'Ethernet 400G', fabricKey: 'frontend', count: 1, podId: 'rack-access:h2' }] },
    { rackId: 'n-p1', switches: [{ catalogId: 'generic-th6-512x200', role: 'leaf' as const, fabric: 'Generic RoCEv2 Ethernet 800G · Plane 1/8', fabricKey: 'scale-out', count: 4, podId: 'leaf-group:su1', plane: 1 }] },
    { rackId: 'n-p3', switches: [{ catalogId: 'generic-th6-512x200', role: 'leaf' as const, fabric: 'Generic RoCEv2 Ethernet 800G · Plane 3/8', fabricKey: 'scale-out', count: 4, podId: 'leaf-group:su2', plane: 3 }] },
    { rackId: 'n-spine', switches: [{ catalogId: 'generic-th6-512x200', role: 'spine' as const, fabric: 'Generic RoCEv2 Ethernet 800G · Plane 1/8', fabricKey: 'scale-out', count: 4, plane: 1 }] },
   ],
  },
 } as unknown as ReturnType<typeof analyzeProject>;
 const groups = equipmentModelGroups(items, fakeAnalysis);
 const heliosGroups = groups.filter(g => g.item.id === helios.id);
 const netGroups = groups.filter(g => g.item.id === net.id);
 expect(heliosGroups).toHaveLength(1);
 expect(heliosGroups[0].instances.map(i => i.id)).toEqual(['h1', 'h2']);
 expect(netGroups).toHaveLength(2);
 expect(netGroups.find(g => g.instances.some(i => i.id === 'n-p1'))!.instances.map(i => i.id)).toEqual(['n-p1', 'n-p3']);
 expect(netGroups.find(g => g.instances.some(i => i.id === 'n-spine'))!.instances.map(i => i.id)).toEqual(['n-spine']);
});
