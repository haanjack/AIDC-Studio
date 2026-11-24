import {expect,it} from 'vitest';
import {analyzeProject,createShowcaseProject,findCatalogItem,rackSlotMap,rackDeviceLayout,rackDeviceIdentity,rackMountingFrame,rackCableEnds,rackDeviceCorners,type CatalogItem} from '../src/index.ts';
const p=createShowcaseProject({nodesPerRack:4}),a=analyzeProject(p),rack=p.equipment.find(e=>e.catalogId==='amd-mi355x-dlc-4x')!,item=findCatalogItem(rack.catalogId)!,map=rackSlotMap(item,undefined,findCatalogItem);
it('uses physical U/OU pitches and leaves a cabinet that is too short unpopulated',()=>{
 const u=rackMountingFrame(item,map);expect(u.declaredPitchM).toBeCloseTo(.04445);expect(u.fitsHeight).toBe(true);
 const ou=rackMountingFrame({...item,formFactor:{unitPitchMm:48}}, {...map,totalU:44,unit:'OU'});expect(ou.pitchM).toBe(.048);
 const short=rackMountingFrame({...item,dims:{...item.dims,h:1}},map);expect(short.fitsHeight).toBe(false);expect(short.pitchM).toBe(.04445);expect(short.heightM).toBeCloseTo(map.totalU*.04445);expect(rackDeviceLayout({...item,dims:{...item.dims,h:1}},map).devices).toEqual([]);
});
it('retains known equipment depth and reports legacy racks with a chassis that cannot fit',()=>{
 const project=structuredClone(p),equipment=project.equipment.find(e=>e.id===rack.id)!;
 const slot=map.slots.find(s=>s.category==='gpu-node')!;
 const chassis={...item,id:'depth-test-chassis',dims:{w:.445,d:item.dims.d-.005,h:.17}};
 const lookup=(id:string)=>id===chassis.id?chassis:findCatalogItem(id);
 const requested={...map,slots:[{...slot,catalogId:chassis.id}]};
 const nearLimit=rackDeviceLayout(item,requested,lookup).devices[0];
 expect(nearLimit.depthM).toBe(chassis.dims.d);
 expect(nearLimit.servicePlacement.rearInsetM).toBeGreaterThanOrEqual(-1e-8);
 expect(nearLimit.servicePlacement.fits).toBe(false);
 chassis.dims.d=item.dims.d+.05;
 const tooDeep=rackDeviceLayout(item,requested,lookup);
 expect(tooDeep.devices).toEqual([]);
 expect(tooDeep.depthIssues).toEqual([{slot:requested.slots[0],depthM:chassis.dims.d}]);
 const legacy={...item,id:'depth-test-rack',meta:{...item.meta,umap:[{u:1,units:4,kind:'node',label:'Deep chassis',ref:chassis.id}]}};
 equipment.catalogId=legacy.id;
 project.catalogExtensions=[...(project.catalogExtensions??[]),legacy,{...chassis,category:'switch'}];
 expect(analyzeProject(project).issues).toContainEqual(expect.objectContaining({
  id:`space-rack-fit-${rack.id}`,severity:'error',messageEn:expect.stringContaining('Chassis depth exceeds'),
 }));
});
it('reports a legacy rack whose mounting span exceeds its cabinet height',()=>{
 const project=structuredClone(p);
 const equipment=project.equipment.find(e=>e.id===rack.id)!;
 const short={...item,id:'short-rack',dims:{...item.dims,h:1}};
 project.catalogExtensions=[...(project.catalogExtensions??[]),short];
 equipment.catalogId=short.id;
 expect(analyzeProject(project).issues).toContainEqual(expect.objectContaining({id:`space-rack-fit-${rack.id}`,severity:'error'}));
});
it('preserves composition references/identity across a U move and reuses slot centers for cable heights',()=>{
 const original=map.slots.find(s=>s.nodeIndex===0)!;expect(original.componentId).toBeTruthy();expect(original.componentRef).toBeTruthy();
 const key=rackDeviceIdentity(rack.id,original);expect(key.basis).toBe('component');
 expect(rackDeviceIdentity(rack.id,{...original,uStart:21,uEnd:24}).key).toBe(key.key);
 const rows=a.network.cablePlan!.rows.filter(r=>r.state==='active'&&r.fromEndpoint.equipmentId===rack.id);
 const end=rackCableEnds(p,a,rows[0])[0],device=rackDeviceLayout(item,map,findCatalogItem,rack.id).devices.find(d=>d.slot.uStart===end.slot!.uStart)!;
 expect(end.point!.z-(rack.elevation??0)).toBeCloseTo(device.centerM);
});
it('keeps all generic bodies within the rack, separates depth assumptions, and bounds known switch dimensions',()=>{
 const layout=rackDeviceLayout(item,map,findCatalogItem,rack.id);for(const d of layout.devices){expect(d.baseM).toBeGreaterThanOrEqual(0);expect(d.baseM+d.heightM).toBeLessThanOrEqual(item.dims.h+1e-8);expect(d.widthM).toBeLessThanOrEqual(item.dims.w);expect(d.depthM).toBeLessThanOrEqual(item.dims.d);}
 const sw:CatalogItem={...item,id:'test-sw',dims:{w:.44,d:.6,h:.04445}},custom={...map,slots:[{...map.slots[0],catalogId:sw.id}]};
 const body=rackDeviceLayout(item,custom,id=>id===sw.id?sw:undefined).devices[0];expect(body.depthM).toBe(.6);expect(body.depthBasis).toBe('catalog');
 expect(layout.devices.find(d=>d.kind==='server')!.depthBasis).toBe('generic');
});

it('transforms the same generic body through rack rotation and elevation without moving its height',()=>{
 const device=rackDeviceLayout(item,map,findCatalogItem,rack.id).devices.find(d=>d.kind==='server')!;
 for(const rotationDeg of [0,90,180,270] as const){
  const e={...rack,rotationDeg,elevation:1.25},corners=rackDeviceCorners(e,device);expect(corners).toHaveLength(8);
  expect(Math.min(...corners.map(c=>c.z))).toBeCloseTo(1.25+device.baseM);
  expect(Math.max(...corners.map(c=>c.z))).toBeCloseTo(1.25+device.baseM+device.heightM);
  const xs=corners.map(c=>c.x),ys=corners.map(c=>c.y);
  expect(Math.max(...xs)-Math.min(...xs)).toBeCloseTo(rotationDeg%180===0?device.widthM:device.depthM);
  expect(Math.max(...ys)-Math.min(...ys)).toBeCloseTo(rotationDeg%180===0?device.depthM:device.widthM);
 }
});

it.each([
 ['dell-xe9785l-mi355x-8x', 'OU', 3, .537, 1.04795, .1405],
 ['hpe-xd685-mi355x-8x', 'U', 5, .448, 1.049, .2177],
 ['supermicro-as4126gs-mi355x-8x', 'U', 4, .449, .89535, .174],
] as const)('uses the published server body and rack units for %s', (id, unit, units, width, depth, height) => {
 const rack = findCatalogItem(id)!;
 const map = rackSlotMap(rack, undefined, findCatalogItem);
 const servers = rackDeviceLayout(rack, map, findCatalogItem).devices.filter(device => device.kind === 'server');
 expect(map.unit).toBe(unit);
 expect(rack.compute?.gpus).toBe(64);
 expect(servers).toHaveLength(8);
 for (const server of servers) {
  expect(server.slot.units).toBe(units);
  expect(server.widthM).toBeCloseTo(width);
  expect(server.depthM).toBeCloseTo(depth);
  expect(server.heightM).toBeCloseTo(height);
 }
});

it('uses the lower six units for Dell power shelves while preserving the eight MI355X servers', () => {
 const rack = findCatalogItem('dell-xe9785l-mi355x-8x')!;
 const map = rackSlotMap(rack, undefined, findCatalogItem);
 const shelves = map.slots.filter(slot => slot.category === 'power-shelf');
 expect(shelves.map(slot => slot.uStart).sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6]);
 expect(shelves.every(slot => slot.units === 1 && slot.model.includes('33 kW'))).toBe(true);
 expect(map.slots.filter(slot => slot.category === 'gpu-node')).toHaveLength(8);
 expect(rack.power?.nameplateKW).toBe(116);
});

it('reserves front and rear service volumes and distinguishes the advisory ORv3 envelope from generic placement',()=>{
 const frame=findCatalogItem('ubb8-oam-dlc-hpr-5x')!,layout=rackDeviceLayout(frame,rackSlotMap(frame,undefined,findCatalogItem),findCatalogItem),node=layout.devices.find(d=>d.kind==='server')!;
 expect(node.depthM).toBe(.805);expect(frame.dims.d/2-node.frontM).toBeCloseTo(.20894-(.8055-.7875),10);
 expect(node.servicePlacement.basis).toBe('orv3-it-gear-reference');expect(node.servicePlacement.fits).toBe(true);
 const generic=rackDeviceLayout(item,map,findCatalogItem).devices.find(d=>d.kind==='server')!;
 expect(generic.servicePlacement.basis).toBe('generic-service-volume');expect(generic.servicePlacement.frontInsetM).toBe(.19);expect(generic.servicePlacement.rearInsetM).toBeGreaterThanOrEqual(.11-1e-9);
 const deep:CatalogItem={...item,id:'deep-known-node',dims:{w:.44,d:1.1,h:.04445}},slot=map.slots.find(s=>s.category==='gpu-node')!;
 const known=rackDeviceLayout(item,{...map,slots:[{...slot,catalogId:deep.id}]},id=>id===deep.id?deep:undefined).devices[0];
 expect(known.depthM).toBe(1.1);expect(known.depthBasis).toBe('catalog');expect(known.servicePlacement.fits).toBe(false);
});
