import {expect,it} from 'vitest';
import * as THREE from 'three';
import {createShowcaseProject,analyzeProject,findCatalogItem,rackSlotMap,rackDeviceLayout,rackDevicePortPanel,rackCableGroups,cableTermination,portAddressName,type CableType} from '../../../packages/core/src/index.ts';
import {rackFrontPanelGeometry} from '../../web/src/viewer/rackFrontPanelGeometry.ts';
import {cablePlugGeometry} from '../../web/src/viewer/cablePlugGeometry.ts';
import {equipmentModelGroups} from '../../web/src/viewer/equipmentModelGroups.ts';
import {rackDetailModel} from '../../web/src/viewer/rackDetailModel.ts';
const project=createShowcaseProject(),analysis=analyzeProject(project),rack=project.equipment.find(e=>e.catalogId==='amd-mi355x-dlc-8x')!,item=findCatalogItem(rack.catalogId)!,map=rackSlotMap(item,undefined,findCatalogItem),device=rackDeviceLayout(item,map,findCatalogItem).devices.find(d=>d.kind==='server')!,panel=rackDevicePortPanel(item,device,findCatalogItem);

it('centers all eight independent RDMA cages and separates the frontend, storage and BMC service decks',()=>{
 const rdma=panel.ports.filter(p=>p.role==='scale-out').sort((a,b)=>a.x-b.x);expect(rdma).toHaveLength(8);expect(panel.profile).toBe('layered-io');
 expect(rdma.reduce((x,p)=>x+p.x,0)/8).toBeCloseTo(0,10);
 for(let i=0;i<4;i++)expect(rdma[i].x).toBeCloseTo(-rdma[7-i].x,10);
 const gaps=rdma.slice(1).map((p,i)=>p.x-rdma[i].x);for(const gap of gaps)expect(gap).toBeCloseTo(gaps[0],10);
 const z=(role:string)=>panel.ports.find(p=>p.role===role)!.z;
 expect(z('scale-out')).toBeGreaterThan(z('frontend'));expect(z('frontend')).toBeGreaterThan(z('storage'));expect(z('storage')).toBeGreaterThan(z('oob'));
 expect(panel.ports.filter(p=>p.role==='frontend')).toHaveLength(2);expect(panel.ports.filter(p=>p.role==='storage')).toHaveLength(2);expect(panel.ports.find(p=>p.role==='oob')!.form).toBe('rj45');
});

it('cuts real holes through the metal face at every declared cage and leaves metal between cages',()=>{
 const geometry=rackFrontPanelGeometry(device.widthM,device.heightM-.006,panel.ports),material=new THREE.MeshBasicMaterial({side:THREE.DoubleSide}),mesh=new THREE.Mesh(geometry,material);mesh.updateMatrixWorld();
 const ray=new THREE.Raycaster();for(const p of panel.ports){ray.set(new THREE.Vector3(p.x,p.z,-.1),new THREE.Vector3(0,0,1));expect(ray.intersectObject(mesh)).toHaveLength(0);}
 const rdma=panel.ports.filter(p=>p.role==='scale-out').sort((a,b)=>a.x-b.x);ray.set(new THREE.Vector3((rdma[0].x+rdma[1].x)/2,rdma[0].z,-.1),new THREE.Vector3(0,0,1));expect(ray.intersectObject(mesh).length).toBeGreaterThan(0);
 geometry.dispose();material.dispose();
});

it('keeps the completed rack shell, device chassis and deck partitions clear of the port mouth',()=>{
 const model=rackDetailModel(item,map,findCatalogItem),material=new THREE.MeshBasicMaterial({side:THREE.DoubleSide}),objects=model.parts.map(p=>{const mesh=new THREE.Mesh(p.geometry,material);mesh.updateMatrixWorld();return mesh;}),ray=new THREE.Raycaster();
 for(const port of panel.ports){ray.set(new THREE.Vector3(port.x,device.centerM+port.z,-device.frontM-.12),new THREE.Vector3(0,0,1));const hits=ray.intersectObjects(objects);expect(hits.length).toBeGreaterThan(0);expect(hits[0].distance).toBeGreaterThan(.14);}
 for(const part of model.parts){part.geometry.dispose();for(const m of Array.isArray(part.material)?part.material:[part.material])m.dispose();}material.dispose();
});

it('matches the same hole layout at rotated racks and starts each cable beyond its plug, outside the metal',()=>{
 const view=rackCableGroups(project,analysis,rack.hallId,{rackIds:[rack.id],detail:true});
 const node=view.groups.filter(g=>g.uStart===device.slot.uStart),be=node.filter(g=>g.port?.includes(':be'));expect(be).toHaveLength(8);
 const a=rack.rotationDeg*Math.PI/180;
 for(const group of node){const port=panel.ports.find(p=>p.name===portAddressName(group.port!))!,socket=group.socketPoint,end=group.points[0];
  expect(socket.x).toBeCloseTo(rack.position.x+Math.cos(a)*port.x-Math.sin(a)*(device.frontM+.001));
  expect(socket.y).toBeCloseTo(rack.position.y+Math.sin(a)*port.x+Math.cos(a)*(device.frontM+.001));
  expect(socket.z).toBeCloseTo((rack.elevation??0)+device.centerM+port.z);
  expect(Math.hypot(end.x-socket.x,end.y-socket.y)).toBeCloseTo(group.termination.exitM);expect(end.z).toBeCloseTo(socket.z);
 }
 const focus=rackCableGroups(project,analysis,rack.hallId,{connectionKey:analysis.network.cablePlan!.rows.find(r=>r.state==='active'&&r.fromEndpoint.equipmentId===rack.id)!.connectionKey,detail:true});
 const f=focus.groups.find(g=>g.rackId===rack.id)!;expect(f.socketPoint).toEqual(view.groups.find(g=>g.port===f.port)!.socketPoint);
});

it('distinguishes detachable optical modules, integrated AOC/DAC plugs and clear RJ45 plugs from the cable medium',()=>{
 const port=panel.ports.find(p=>p.role==='scale-out')!,base=viewGroup();
 const cable=(kind:CableType['kind'],name:string):CableType=>({id:kind,kind,name,gbps:400,maxReachM:100,minReachM:1,cableUSD:1,cableUSDPerM:1,transceiverUSD:1,transceiverW:1,latencyNsPerM:5,source:'estimate'});
 const variants=[cable('mmf','400G SR4 OM4 MPO-12'),cable('smf','100G duplex LC'),cable('aoc','Active optical cable'),cable('dac','Direct attached copper'),cable('cat6a','Cat6A')];
 const expected=['optic','optic','aoc','direct-copper','rj45'];
 for(const [i,c] of variants.entries()){
  const termination=cableTermination(port,c),plug=cablePlugGeometry({...base,termination});expect(termination.attachment).toBe(expected[i]);
  expect(plug.optic.length>0).toBe(i<2);expect(plug.copper.length>0).toBe(i===4);expect(plug.boot.length).toBeGreaterThan(0);
  if(i===0)expect(termination.fibre).toBe('mpo');if(i===1){expect(termination.fibre).toBe('lc');expect(plug.optic).toHaveLength(2);}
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
