import {expect,it} from 'vitest';
import * as THREE from 'three';
import {createShowcaseProject,analyzeProject,findCatalogItem,rackSlotMap,rackDeviceLayout,rackDevicePortPanel,rackCableGroups,cableTermination,portAddressName,type CableType} from '../../../packages/core/src/index.ts';
import {rackFrontPanelGeometry} from '../../web/src/viewer/rackFrontPanelGeometry.ts';
import {cablePlugGeometry} from '../../web/src/viewer/cablePlugGeometry.ts';
import {equipmentModelGroups} from '../../web/src/viewer/equipmentModelGroups.ts';
import {rackDetailModel} from '../../web/src/viewer/rackDetailModel.ts';
import {rackPatchPath} from '../../web/src/viewer/cableGeometry.ts';
const project=createShowcaseProject(),analysis=analyzeProject(project),rack=project.equipment.find(e=>e.catalogId==='amd-mi355x-dlc-8x')!,item=findCatalogItem(rack.catalogId)!,map=rackSlotMap(item,undefined,findCatalogItem),device=rackDeviceLayout(item,map,findCatalogItem).devices.find(d=>d.kind==='server')!,panel=rackDevicePortPanel(item,device,findCatalogItem);

it('groups eight front RDMA cages in four paired risers, separates host/storage cards and moves BMC to the rear',()=>{
 const rdma=panel.ports.filter(p=>p.role==='scale-out').sort((a,b)=>a.x-b.x);expect(rdma).toHaveLength(8);expect(panel.profile).toBe('layered-io');
 expect(rdma.reduce((x,p)=>x+p.x,0)/8).toBeCloseTo(0,10);
 for(let i=0;i<4;i++)expect(rdma[i].x).toBeCloseTo(-rdma[7-i].x,10);
 const gaps=rdma.slice(1).map((p,i)=>p.x-rdma[i].x);expect(gaps[1]).toBeGreaterThan(gaps[0]*1.4);expect(gaps[5]).toBeGreaterThan(gaps[6]*1.4);
 expect(panel.chassis).toBe('hybrid-gpu/1');expect(rdma.every(p=>p.face==='front')).toBe(true);
  expect(panel.ports.filter(p=>p.role==='frontend'||p.role==='storage').every(p=>p.z<rdma[0].z)).toBe(true);
 expect(panel.ports.filter(p=>p.role==='oob').every(p=>p.face==='rear')).toBe(true);
 expect(panel.ports.filter(p=>p.role==='frontend')).toHaveLength(2);expect(panel.ports.filter(p=>p.role==='storage')).toHaveLength(2);expect(panel.ports.find(p=>p.role==='oob')!.form).toBe('rj45');
});

it('cuts real holes through the metal face at every declared cage and leaves metal between cages',()=>{
 const geometry=rackFrontPanelGeometry(device.widthM,device.heightM-.006,panel.ports),material=new THREE.MeshBasicMaterial({side:THREE.DoubleSide}),mesh=new THREE.Mesh(geometry,material);mesh.updateMatrixWorld();
 const ray=new THREE.Raycaster();for(const p of panel.ports){ray.set(new THREE.Vector3(p.x,p.z,-.1),new THREE.Vector3(0,0,1));expect(ray.intersectObject(mesh)).toHaveLength(0);}
 const rdma=panel.ports.filter(p=>p.role==='scale-out').sort((a,b)=>a.x-b.x);ray.set(new THREE.Vector3((rdma[0].x+rdma[1].x)/2,rdma[0].z,-.1),new THREE.Vector3(0,0,1));expect(ray.intersectObject(mesh).length).toBeGreaterThan(0);
 geometry.dispose();material.dispose();
});

it('keeps the completed rack shell, device chassis and deck partitions clear of the port mouth',()=>{
 for(const detailed of [false,true]){
 const model=rackDetailModel(item,map,findCatalogItem,detailed),material=new THREE.MeshBasicMaterial({side:THREE.DoubleSide}),objects=model.parts.map(p=>{const mesh=new THREE.Mesh(p.geometry,material);mesh.updateMatrixWorld();return mesh;}),ray=new THREE.Raycaster();
 for(const port of panel.ports){const rear=port.face==='rear',mouth=-device.frontM+(rear?device.depthM:0);ray.set(new THREE.Vector3(port.x,device.centerM+port.z,mouth+(rear?.12:-.12)),new THREE.Vector3(0,0,rear?-1:1));const hits=ray.intersectObjects(objects);expect(hits.length).toBeGreaterThan(0);expect(hits[0].distance,`${port.name}: ${(hits[0].object as THREE.Mesh).geometry.userData.component}`).toBeGreaterThan(.14);}
 for(const part of model.parts){part.geometry.dispose();for(const m of Array.isArray(part.material)?part.material:[part.material])m.dispose();}material.dispose();
 }
});

it.each([0,90,180,270] as const)('keeps front and rear cable sockets/exits aligned after a %s degree rack rotation',rotationDeg=>{
 const rotated=structuredClone(project),placed=rotated.equipment.find(e=>e.id===rack.id)!;
 placed.rotationDeg=rotationDeg;placed.position={x:9.25,y:6.5};placed.elevation=.25;
 const groups=rackCableGroups(rotated,analysis,rack.hallId,{rackIds:[rack.id],detail:true,portsOnly:true}).groups.filter(g=>g.uStart===device.slot.uStart);
 expect(groups.some(g=>g.port?.endsWith(':bmc'))).toBe(true);
 const a=rotationDeg*Math.PI/180;
 for(const g of groups){
  const p=panel.ports.find(p=>p.name===portAddressName(g.port!))!,rear=p.face==='rear',depth=device.frontM-(rear?device.depthM+.001:-.001),s=g.socketPoint;
  expect(s.x).toBeCloseTo(9.25+Math.cos(a)*p.x-Math.sin(a)*depth,8);
  expect(s.y).toBeCloseTo(6.5+Math.sin(a)*p.x+Math.cos(a)*depth,8);
  expect(s.z).toBeCloseTo(.25+device.centerM+p.z,8);
  expect(g.rotationDeg).toBe((rotationDeg+(rear?180:0))%360);
  const vector=new THREE.Vector3(g.points[0].x-s.x,g.points[0].z-s.z,-g.points[0].y+s.y),exit=new THREE.Vector3(-Math.sin(a),0,-Math.cos(a)).multiplyScalar(rear?-1:1);
  expect(vector.normalize().dot(exit)).toBeCloseTo(1,8);
 }
});

it('joins a synthetic local front/rear service patch above the cabinet without crossing a server body',()=>{
 // Isolates the physical routing contract; network compatibility is tested by the cabling engine.
 const copy=structuredClone(analysis),source=copy.network.cablePlan!.rows.find(r=>r.fabricKey==='oob')!;
 const row={...source,fromEndpoint:{equipmentId:rack.id,port:`U${device.slot.uStart}:bmc`},toEndpoint:{equipmentId:rack.id,port:`U${device.slot.uStart}:fe0`}};
 copy.network.cablePlan!.rows=[row];
 const groups=rackCableGroups(project,copy,rack.hallId,{detail:true,portsOnly:true}).groups;
 expect(groups).toHaveLength(2);expect(groups.every(g=>g.routing==='local')).toBe(true);
 expect(groups[0].points.at(-1)).toEqual(groups[1].points.at(-1));
 expect(groups[0].points.at(-1)!.z).toBeGreaterThan((rack.elevation??0)+item.dims.h);
 const a=rack.rotationDeg*Math.PI/180;
 for(const g of groups)for(const v of rackPatchPath(g.points.map(p=>new THREE.Vector3(p.x,p.z,-p.y)),g.leadGuides?.map(p=>new THREE.Vector3(p.x,p.z,-p.y))).getPoints(500)){
  const dx=v.x-rack.position.x,dy=-v.z-rack.position.y,x=Math.cos(a)*dx+Math.sin(a)*dy,depth=-Math.sin(a)*dx+Math.cos(a)*dy,z=v.y-(rack.elevation??0);
  expect(Math.abs(x)<device.widthM/2-.001&&z>device.baseM&&z<device.baseM+device.heightM&&depth>device.frontM-device.depthM&&depth<device.frontM).toBe(false);
 }
});

it('matches the same hole layout at rotated racks and starts each cable beyond its plug, outside the metal',()=>{
 const view=rackCableGroups(project,analysis,rack.hallId,{rackIds:[rack.id],detail:true});
 const node=view.groups.filter(g=>g.uStart===device.slot.uStart),be=node.filter(g=>g.port?.includes(':be'));expect(be).toHaveLength(8);
 const a=rack.rotationDeg*Math.PI/180;
 for(const group of node){const port=panel.ports.find(p=>p.name===portAddressName(group.port!))!,socket=group.socketPoint,end=group.points[0];
  const depth=device.frontM-(port.face==='rear'?device.depthM+.001:-.001);
  expect(socket.x).toBeCloseTo(rack.position.x+Math.cos(a)*port.x-Math.sin(a)*depth);
  expect(socket.y).toBeCloseTo(rack.position.y+Math.sin(a)*port.x+Math.cos(a)*depth);
  expect(socket.z).toBeCloseTo((rack.elevation??0)+device.centerM+port.z);
  expect(Math.hypot(end.x-socket.x,end.y-socket.y)).toBeCloseTo(group.termination.exitM);expect(end.z).toBeCloseTo(socket.z);
  const outward=port.face==='rear'?-1:1;
  expect((end.x-socket.x)*(-Math.sin(a))+(end.y-socket.y)*Math.cos(a)).toBeCloseTo(outward*group.termination.exitM,8);
 }
 const focus=rackCableGroups(project,analysis,rack.hallId,{connectionKey:analysis.network.cablePlan!.rows.find(r=>r.state==='active'&&r.fromEndpoint.equipmentId===rack.id)!.connectionKey,detail:true});
 const f=focus.groups.find(g=>g.rackId===rack.id)!;expect(f.socketPoint).toEqual(view.groups.find(g=>g.port===f.port)!.socketPoint);
});

it('distinguishes detachable optical modules, integrated AOC/DAC plugs and RJ45 plugs from the cable medium',()=>{
 const port=panel.ports.find(p=>p.role==='scale-out')!,base=viewGroup();
 const cable=(kind:CableType['kind'],name:string):CableType=>({id:kind,kind,name,gbps:400,maxReachM:100,minReachM:1,cableUSD:1,cableUSDPerM:1,transceiverUSD:1,transceiverW:1,latencyNsPerM:5,source:'estimate'});
 const variants=[cable('mmf','400G SR4 OM4 MPO-12'),cable('smf','100G duplex LC'),cable('aoc','Active optical cable'),cable('dac','Direct attached copper'),cable('cat6a','Cat6A')];
 const expected=['optic','optic','aoc','direct-copper','rj45'];
 for(const [i,c] of variants.entries()){
  const termination=cableTermination(port,c),plug=cablePlugGeometry({...base,termination});expect(termination.attachment).toBe(expected[i]);
  expect(plug.optic.length>0).toBe(i<2);expect(plug.copper.length>0).toBe(i===4);expect(plug.boot.length).toBeGreaterThan(0);
  if(i===0)expect(termination.fibre).toBe('mpo');
  if(i===1){
   expect(termination.fibre).toBe('lc');
   // Duplex LC has two plug bodies and a single bridge across their latches.
   expect(plug.optic).toHaveLength(3);
   const [left,right,bridge]=plug.optic.map(g=>{g.computeBoundingSphere();return g.boundingSphere!.center;});
   expect(left.distanceTo(right)).toBeCloseTo(.007,5);
   expect(bridge.distanceTo(left)).toBeCloseTo(bridge.distanceTo(right),5);
  }
  for(const g of Object.values(plug).flat()){expect([...g.attributes.position.array].every(Number.isFinite)).toBe(true);g.dispose();}
 }
 function viewGroup(){return rackCableGroups(project,analysis,rack.hallId,{rackIds:[rack.id],detail:true}).groups.find(g=>g.port?.includes(':be'))!;}
});

it('uses one port-bearing rack model without any dependency on overlays or selection',()=>{
 const groups=equipmentModelGroups(project.equipment,analysis);
 expect(groups.filter(g=>g.item.category.endsWith('-rack')).every(g=>g.detail)).toBe(true);
});

it('retains dense logical switch ports and management sockets without overlapping duplicate cage holes',()=>{
 const group=equipmentModelGroups(project.equipment,analysis).find(g=>g.rackMap?.slots.some(s=>s.ports===128))!,d=rackDeviceLayout(group.item,group.rackMap!,findCatalogItem).devices.find(d=>d.slot.ports===128)!,p=rackDevicePortPanel(group.item,d,findCatalogItem);
 expect(p.ports.filter(p=>p.name.startsWith('P'))).toHaveLength(128);expect(p.ports.find(p=>p.name==='mgmt0')?.form).toBe('rj45');
 expect(p.ports.some(p=>(p.logicalLanes??1)>1)).toBe(true);
 const geometry=rackFrontPanelGeometry(d.widthM,d.heightM-.006,p.ports),material=new THREE.MeshBasicMaterial({side:THREE.DoubleSide}),mesh=new THREE.Mesh(geometry,material);mesh.updateMatrixWorld();
 const ray=new THREE.Raycaster();for(const port of p.ports){ray.set(new THREE.Vector3(port.x,port.z,-.1),new THREE.Vector3(0,0,1));expect(ray.intersectObject(mesh)).toHaveLength(0);}
 geometry.dispose();material.dispose();
});
