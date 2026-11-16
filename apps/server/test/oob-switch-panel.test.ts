import {expect,it} from 'vitest';
import * as T from 'three';
import {findCatalogItem,rackSlotMap,rackDeviceLayout,rackDevicePortPanel,createReferenceProject,analyzeProject,rackCableGroups,cableViewRows,type CatalogItem} from '../../../packages/core/src/index.ts';
import {rackDetailModel} from '../../web/src/viewer/rackDetailModel.ts';

function fixture(catalogId:string,override?:CatalogItem){
 const item=findCatalogItem('network-rack-48u')!,lookup=(id:string)=>override?.id===id?override:findCatalogItem(id);
 const map=rackSlotMap(item,[{catalogId,role:'leaf',fabric:'OOB',fabricKey:'oob',count:1}],lookup),device=rackDeviceLayout(item,map,lookup).devices.find(d=>d.kind==='network')!;
 return{item,map,device,lookup,panel:rackDevicePortPanel(item,device,lookup)};
}
it.each([['switch-oob-1g-48','sfp',10],['nvidia-sn2201','qsfp',100]] as const)('%s keeps access, dedicated uplinks and management in separate physical cages', (id,form,speed)=>{
 const f=fixture(id),ports=f.panel.ports;
 expect(findCatalogItem(id)!.switch!.uplinkPortGbps).toBe(speed);
 expect(ports.filter(p=>/^P\d+$/.test(p.name))).toHaveLength(48);
 expect(ports.filter(p=>/^UP\d+$/.test(p.name)).map(p=>p.form)).toEqual(Array(4).fill(form));
 expect(ports.filter(p=>p.name==='mgmt0')).toHaveLength(1);expect(ports).toHaveLength(53);
 expect(new Set(ports.map(p=>p.cage)).size).toBe(53);
 for(const p of ports){
  expect(Math.abs(p.x)+p.widthM/2).toBeLessThan(f.device.widthM/2-.0019);
  expect(Math.abs(p.z)+p.heightM/2).toBeLessThan(f.device.heightM/2-.003);
  expect(p.logicalLanes).toBe(1);expect(p.basis).toBe('generic');
 }
 for(let i=0;i<ports.length;i++)for(const q of ports.slice(i+1)){
  const p=ports[i],dx=Math.abs(p.x-q.x)-(p.widthM+q.widthM)/2,dz=Math.abs(p.z-q.z)-(p.heightM+q.heightM)/2;
  expect(Math.max(dx,dz),`${p.name}/${q.name}`).toBeGreaterThan(.0007);
 }
});
it('does not infer a missing uplink speed or invent an undeclared uplink bank',()=>{
 const original=findCatalogItem('switch-oob-1g-48')!,legacy=structuredClone(original);delete legacy.switch!.uplinkPortGbps;
 expect(fixture(legacy.id,legacy).panel.ports.filter(p=>p.name.startsWith('UP')).map(p=>p.form)).toEqual(Array(4).fill('pluggable'));
 delete legacy.switch!.uplinkPorts;
 const ports=fixture(legacy.id,legacy).panel.ports;expect(ports.some(p=>p.name.startsWith('UP'))).toBe(false);expect(ports).toHaveLength(49);
 expect(original.switch!.uplinkPorts).toBe(4);
});
it.each([false,true])('cuts actual front-panel openings for all 53 independent cages (detail %s)',detailed=>{
 const f=fixture('switch-oob-1g-48'),model=rackDetailModel(f.item,f.map,f.lookup,detailed),mat=new T.MeshBasicMaterial({side:T.DoubleSide}),bodies=model.parts.filter(p=>p.geometry.userData.component==='body-network').map(p=>{const m=new T.Mesh(p.geometry,mat);m.updateMatrixWorld();return m;}),ray=new T.Raycaster();
 for(const p of f.panel.ports)for(const dx of [-.25,0,.25])for(const dz of [-.25,0,.25]){
  ray.set(new T.Vector3(p.x+dx*p.widthM,f.device.centerM+p.z+dz*p.heightM,-f.device.frontM-.04),new T.Vector3(0,0,1));ray.far=.05;
  expect(ray.intersectObjects(bodies),p.name).toHaveLength(0);
 }
 const [a,b]=f.panel.ports.filter(p=>p.name==='P1'||p.name==='P2');ray.set(new T.Vector3((a.x+b.x)/2,f.device.centerM+a.z,-f.device.frontM-.04),new T.Vector3(0,0,1));ray.far=.05;expect(ray.intersectObjects(bodies).length).toBeGreaterThan(0);
 for(const p of model.parts){p.geometry.dispose();for(const m of Array.isArray(p.material)?p.material:[p.material])m.dispose();}mat.dispose();
});
it('locates both original endpoint addresses of the same-rack reference links and retains declared speeds',()=>{
 const project=createReferenceProject({pods:1,racksPerRow:3,calibrate:false}).project,before=JSON.stringify(project),analysis=analyzeProject(project),rows=cableViewRows(project,analysis).filter(r=>r.state==='active'&&r.fromEndpoint.equipmentId===r.toEndpoint.equipmentId);
 const groups=project.halls.flatMap(h=>rackCableGroups(project,analysis,h.id,{detail:true,portsOnly:true,limit:65536}).groups).filter(g=>g.routing==='local');
 expect(rows.length).toBeGreaterThan(0);expect(groups).toHaveLength(rows.length*2);
 for(const row of rows){const ends=groups.filter(g=>g.localConnectionKey===row.connectionKey);expect(ends).toHaveLength(2);expect(new Set(ends.map(g=>g.port))).toEqual(new Set([row.fromEndpoint.port,row.toEndpoint.port]));expect(ends.every(g=>g.termination.attachment!=='unknown')).toBe(true);}
 expect(groups.some(g=>g.port?.includes(':UP')&&g.portGbps===10&&g.linkGbps===100)).toBe(true);
 expect(JSON.stringify(project)).toBe(before);
});
