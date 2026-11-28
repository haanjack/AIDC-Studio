import {expect,it} from 'vitest';
import * as THREE from 'three';
import {createReferenceProject,analyzeProject,resolveCatalog,findCatalogItem,rackSlotMap,rackDeviceLayout,rackDevicePortPanel,rackDeviceSocket,rackCableGroups,cableViewRows,cableEditFromRow,compactHostRegions,type CatalogItem} from '../../../packages/core/src/index.ts';
import {rackDetailModel} from '../../web/src/viewer/rackDetailModel.ts';
import {compactHostRelief} from '../../web/src/viewer/compactHostRelief.ts';

const material=new THREE.MeshBasicMaterial({side:THREE.DoubleSide});
const objects=(parts:{geometry:THREE.BufferGeometry}[])=>parts.map(p=>{const mesh=new THREE.Mesh(p.geometry,material);mesh.updateMatrixWorld();return mesh;});
const lookup=findCatalogItem;
for(const [id,count,ports]of [['cpu-rack-2s-20',20,{frontend:2,storage:0,oob:1}],['storage-rack-afa',8,{frontend:2,storage:2,oob:1}]] as const){
 const item=lookup(id)!,map=rackSlotMap(item,[],lookup),devices=rackDeviceLayout(item,map,lookup).devices.filter(d=>d.slot.nodeIndex!==undefined);
 it(`${id}: agrees on declared node count, 2U mounting space and physical ports`,()=>{
  expect(item.compute!.nodesPerRack).toBe(count);expect(devices).toHaveLength(count);
  for(const d of devices){
   expect(d.heightM).toBeCloseTo(id === 'storage-rack-afa' ? .087 : .0889,8);expect(d.slot.units).toBe(2);expect(d.widthM).toBe(.445);
   const panel=rackDevicePortPanel(item,d,lookup);expect(panel.chassis).toBe('compact-host/1');
   for(const [role,n]of Object.entries(ports))expect(panel.ports.filter(p=>p.role===role)).toHaveLength(n);
   for(const p of panel.ports){expect(p.face).toBe('rear');expect(Math.abs(p.x)+p.widthM/2).toBeLessThan(d.widthM/2-.003);expect(Math.abs(p.z)+p.heightM/2).toBeLessThan(d.heightM/2-.003);expect(rackDeviceSocket(d,p).y).toBeCloseTo(d.frontM-d.depthM-.001,10);}
  }
  expect(devices.flatMap(d=>rackDevicePortPanel(item,d,lookup).ports).filter(p=>p.role==='frontend')).toHaveLength(count*ports.frontend);
  expect(item.compute!.frontendPorts).toBe(id==='storage-rack-afa'?8:count*ports.frontend);
  expect(devices.flatMap(d=>rackDevicePortPanel(item,d,lookup).ports).filter(p=>p.role==='storage')).toHaveLength(item.compute!.storagePorts);
 });
 for(const detailed of [false,true])it(`${id} / detail ${detailed}: leaves all assembled rear connector mouths open`,()=>{
  const model=rackDetailModel(item,map,lookup,detailed),meshes=objects(model.parts),body=meshes.filter(m=>m.geometry.userData.component==='body-'+devices[0].kind),ray=new THREE.Raycaster();
  try{
   for(const d of devices){const panel=rackDevicePortPanel(item,d,lookup),rear=-d.frontM+d.depthM;
    for(const p of panel.ports)for(const dx of [-.40,0,.40])for(const dy of [-.40,0,.40]){
     ray.set(new THREE.Vector3(p.x+dx*p.widthM,d.centerM+p.z+dy*p.heightM,rear+.08),new THREE.Vector3(0,0,-1));ray.far=.084;
     expect(ray.intersectObjects(meshes),`${d.slot.label}:${p.name}`).toHaveLength(0);
    }
    for(const p of compactHostRegions(d).rearIoOpenings){ray.set(new THREE.Vector3(p.x,d.centerM+p.z,rear+.020),new THREE.Vector3(0,0,-1));ray.far=.025;expect(ray.intersectObjects(body),p.kind).toHaveLength(0);}
    for(const p of compactHostRegions(d).bays){ray.set(new THREE.Vector3(p.x,d.centerM+p.z,-d.frontM-.020),new THREE.Vector3(0,0,1));ray.far=.025;expect(ray.intersectObjects(body),'front carrier seat').toHaveLength(0);}
   }
   for(const p of model.parts)expect([...p.geometry.attributes.position.array].every(Number.isFinite)).toBe(true);
  }finally{for(const p of model.parts){p.geometry.dispose();for(const m of Array.isArray(p.material)?p.material:[p.material])m.dispose();}}
 });
 it(`${id}: gives front carrier seats actual openings and keeps exterior detail inside each chassis`,()=>{
  const d=devices[0],panel=rackDevicePortPanel(item,d,lookup),source=JSON.stringify({item,devices,panel}),regions=compactHostRegions(d),parts=compactHostRelief(d,panel,true);
  try{expect(regions.bays).toHaveLength(id==='storage-rack-afa'?24:8);
   for(const p of parts){p.geometry.computeBoundingBox();const b=p.geometry.boundingBox!;expect(b.min.x).toBeGreaterThan(-d.widthM/2-.00001);expect(b.max.x).toBeLessThan(d.widthM/2+.00001);expect(b.min.y).toBeGreaterThan(-d.heightM/2+.001);expect(b.max.y).toBeLessThan(d.heightM/2-.001);expect(Math.max(Math.abs(b.min.z),Math.abs(b.max.z))).toBeLessThan(.030);}
   expect(JSON.stringify({item,devices,panel})).toBe(source);
  }finally{parts.forEach(p=>p.geometry.dispose());}
 });
}

it('conserves logical CPU/storage port totals, spreads them over all nodes and retains unmodelled rack auxiliaries explicitly',()=>{
 const project=createReferenceProject({pods:1,racksPerRow:3,calibrate:false}).project,analysis=analyzeProject(project),catalog=resolveCatalog(project),rows=cableViewRows(project,analysis);
 for(const rack of project.equipment){const item=catalog.items.get(rack.catalogId)!;if(!['cpu-rack','storage-rack'].includes(item.category))continue;
  const ends=rows.filter(r=>r.state==='active').flatMap(r=>[r.fromEndpoint,r.toEndpoint]).filter(e=>e.equipmentId===rack.id),view=rackCableGroups(project,analysis,rack.hallId,{rackIds:[rack.id],detail:true,limit:65536});
  expect(ends).toHaveLength(item.compute!.frontendPorts+item.compute!.storagePorts+item.compute!.oobPorts!);
  expect(new Set(ends.filter(e=>e.port.startsWith('N')).map(e=>e.port.split(':')[0])).size).toBe(item.compute!.nodesPerRack);
  expect(view.unknownEndpoints).toEqual([{equipmentId:rack.id,port:'MGMT1'},{equipmentId:rack.id,port:'MGMT2'}]);
  expect(view.unknown).toBe(2);expect(view.groups).toHaveLength(ends.length-2);expect(view.omitted).toBe(0);
  expect(new Set(view.groups.map(g=>g.uStart)).size).toBe(item.compute!.nodesPerRack);
 }
});

it('shows bottom-up U positions for automatic storage cables and saved logical port edits', () => {
 const project=createReferenceProject({pods:1,racksPerRow:3,calibrate:false}).project;
 const storage=project.equipment.find(e=>e.catalogId==='storage-rack-afa')!;
 const rows=cableViewRows(project,analyzeProject(project)).filter(r=>r.fromEndpoint.equipmentId===storage.id && r.fabricKey==='storage');
 expect(rows).toHaveLength(16);
 for (const row of rows) {
  const node=Number(/^N(\d+):st[01]$/.exec(row.fromEndpoint.port)?.[1]);
  expect(row.fromU).toBe(2*node-1);
  expect(JSON.parse(row.connectionKey)[2]).toBeNull(); // Existing edits address this node by name.
 }
 const first=rows.find(r=>r.fromEndpoint.port==='N01:st0')!;
 project.network.cableEdits=[cableEditFromRow(first,'storage-edit')];
 expect(cableViewRows(project,analyzeProject(project)).find(r=>r.editId==='storage-edit')).toMatchObject({
  state:'active',fromU:1,fromEndpoint:first.fromEndpoint,connectionKey:first.connectionKey,
 });
});

it('honours an explicit 1U host configuration without overlapping USB, VGA or addressed rear sockets',()=>{
 const item=structuredClone(lookup('cpu-rack-2s-20')!) as CatalogItem;item.formFactor!.nodeHeightUnits=1;
 const map=rackSlotMap(item,[],lookup),device=rackDeviceLayout(item,map,lookup).devices.find(d=>d.slot.nodeIndex===0)!,panel=rackDevicePortPanel(item,device,lookup),openings=[...panel.ports,...compactHostRegions(device).rearIoOpenings];
 expect(device.heightM).toBeCloseTo(.04445,8);expect(panel.chassis).toBe('compact-host/1');
 for(const [i,p]of openings.entries())for(const q of openings.slice(i+1))expect(Math.abs(p.x-q.x)>=(p.widthM+q.widthM)/2+.001||Math.abs(p.z-q.z)>=(p.heightM+q.heightM)/2+.001).toBe(true);
});

it('retains a saved legacy first-node address as a visible conflict instead of rewriting or deleting the manual cable',()=>{
 const project=createReferenceProject({pods:1,racksPerRow:3,calibrate:false}).project,initial=analyzeProject(project),row=cableViewRows(project,initial).find(r=>r.fromEndpoint.equipmentId==='eq-svc-cpu01'&&r.fabricKey==='frontend')!;
 expect(row.speedGbps).toBe(100);
 const edit={id:'legacy-first-node',baseKey:'legacy-first-node-all-ports',from:{equipmentId:'eq-svc-cpu01',port:'N01:fe37'},to:row.toEndpoint,cableTypeId:row.cableTypeId,lengthM:row.lengthM,fabricKey:'frontend' as const,tier:row.tier,speedGbps:row.speedGbps!};
 project.network.cableEdits=[edit];const serialized=JSON.stringify(edit),analysis=analyzeProject(project),saved=cableViewRows(project,analysis).find(r=>r.editId===edit.id)!;
 expect(saved.state).toBe('conflict');expect(saved.problems).toContain('baseline-missing');expect(saved.problems).toContain('port-missing');expect(saved.fromEndpoint).toEqual(edit.from);expect(saved.toEndpoint).toEqual(edit.to);expect(JSON.stringify(project.network.cableEdits?.[0])).toBe(serialized);
});
