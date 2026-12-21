import {expect,it} from 'vitest';
import * as T from 'three';
import {createGpuExampleProject,analyzeProject,resolveCatalog,rackCableGroups,rackSlotMap,withCatalog} from '../../../packages/core/src/index.ts';
import {physicalRackJackets} from '../../web/src/viewer/physicalRackJackets.ts';
import {physicalRackCords} from '../../web/src/viewer/cableGeometry.ts';
import {equipmentMatrix} from '../../web/src/viewer/coords.ts';
import {rackDetailModel} from '../../web/src/viewer/rackDetailModel.ts';
import {rackBundleTies} from '../../web/src/viewer/rackBundleTies.ts';
import {cablePlugGeometry} from '../../web/src/viewer/cablePlugGeometry.ts';
import {auditCableBends,auditCableClearance} from '../../../tools/quality/cable-clearance.ts';
import {auditMountingClearance} from '../../../tools/quality/rack-mounting-clearance.ts';

function fixture(count:number,category:'gpu-rack'|'network-rack'|'cpu-rack'|'storage-rack',rackId?:string,gpu:Parameters<typeof createGpuExampleProject>[0]='mi355x',catalogId?:string){
 const project=createGpuExampleProject(gpu,count),catalog=resolveCatalog(project);
 if(catalogId)for(const e of project.equipment)if(catalog.items.get(e.catalogId)?.category===category)e.catalogId=catalogId;
 const rack=project.equipment.find(e=>catalog.items.get(e.catalogId)?.category===category&&(!rackId||e.id===rackId))!;
 const item=catalog.items.get(rack.catalogId)!;
 const world=equipmentMatrix(rack.position.x,rack.position.y,rack.rotationDeg,rack.elevation??0);
 const analysis=analyzeProject(project);
 const view=rackCableGroups(project,analysis,rack.hallId,{rackIds:[rack.id],detail:true,limit:65536});
 const members=[...physicalRackJackets(project,view.groups).values()];
 // Exclude the service loop at the port. Each metre of backtracking adds
 // two metres to the total travel of the riser along the affected axis.
 const inverse=world.clone().invert();
 const reversal=(axis:number[])=>{
  const travel=axis.slice(1).reduce((sum,p,i)=>sum+Math.abs(p-axis[i]),0);
  return (travel-Math.abs(axis.at(-1)!-axis[0]))/2;
 };
 for(const j of members){
  if(!j.frontRun)continue;
  const path=j.frontRun.segments.slice(2).flat().map(p=>new T.Vector3(p.x,p.z,-p.y).applyMatrix4(inverse));
  const lateralLimit=item.asset?.parametricDetail==='helios-rack'?0:.006;
  expect(reversal(path.map(p=>p.x)),j.key).toBeLessThan(lateralLimit+1e-6);
  expect(reversal(path.map(p=>p.z)),j.key).toBeLessThan(1e-6);
 }
 const traces=[...physicalRackCords(members).values()].map(({key,representative:j,path})=>({
  key,rackId:rack.id,port:j.group.port,radiusM:j.radiusM,path
 }));
 return {members,world,dims:item.dims,traces,item,catalog,analysis,rack};
}

it.each(['gpu-rack','network-rack'] as const)('gathers %s leads inside both front rails and wraps without piercing jackets',category=>{
 const {members,world,dims,traces}=fixture(512,category);
 const network=category==='network-rack',inverse=world.clone().invert();
 const stems=members.filter(j=>j.group.routing==='overhead'&&(network?j.serviceRoute:j.serviceArcHandleM)).map(j=>{
  const p=j.points[3],v=new T.Vector3(p.x,p.z,-p.y).applyMatrix4(inverse);
  return {x:v.x,depth:-v.z,r:j.radiusM};
 });
 for(const side of [-1,1]){
  const bank=stems.filter(p=>Math.sign(p.x)===side&&(network||p.depth>0));
  expect(bank.length).toBeGreaterThan(40);
  expect(Math.min(...bank.map(p=>p.depth))).toBeGreaterThan(network?0:.33);
  expect(Math.max(...bank.map(p=>Math.abs(p.x)+p.r))).toBeLessThan(dims.w/2-.014);
  if(!network)expect(new Set(bank.map(p=>p.x.toFixed(5))).size).toBe(3);
 }
 const front=members.filter(j=>j.frontRun).map(j=>{
  const {stem,segments}=j.frontRun!;
  const v=new T.Vector3(stem.x,stem.z,-stem.y).applyMatrix4(inverse);
  const socket=j.group.points[0];
  expect(segments[0][0]).toEqual(socket);
  expect(segments[0].at(-1)!.z).toBeLessThan(socket.z-.015);
  expect(segments[2][1].z-stem.z).toBeGreaterThan(.25);
  return {x:v.x,d:-v.z};
 });
 for(const side of [-1,1]){
  const runs=front.filter(p=>p.x*side>0);
  expect(runs.length).toBeGreaterThanOrEqual(40);
  // A front trunk sits in front of the boots and inboard of the uprights.
  // Its section must have thickness in both axes, not a sheet on the wall.
  for(const p of runs){
   expect(p.d).toBeGreaterThan(.5);
   expect(Math.abs(p.x)).toBeLessThan(dims.w/2-.035);
  }
  for(const axis of ['x','d'] as const){
   const coords=runs.map(p=>p[axis]);
   const extent=Math.max(...coords)-Math.min(...coords);
   expect(extent).toBeGreaterThan(.02);
   expect(extent).toBeLessThan(.05);
  }
 }
 expect(auditCableClearance(traces,{curveStepM:.0015,toleranceM:0}).penetratingJacketPairs).toBe(0);
 const ties=rackBundleTies(members,world,dims,network);
 try{
  // Horizontal branch ties alone must not satisfy the riser check.
  const wraps=ties.map(g=>{
   g.computeBoundingBox();
   const box=g.boundingBox!.clone().applyMatrix4(inverse);
   return {center:box.getCenter(new T.Vector3()),size:box.getSize(new T.Vector3())};
  }).filter(t=>t.center.z<-.5&&t.size.y<.017&&t.size.x>.02);
  for(const side of [-1,1])expect(wraps.filter(t=>side*t.center.x>0).length).toBeGreaterThan(2);
  const audit=auditMountingClearance(ties.map(geometry=>({name:'strap',geometry})),traces);
  expect(audit.contacts).toEqual([]);
 }finally{ties.forEach(g=>g.dispose());}
},30000);

it.each([
 ['mi355x',512,'gpu-rack'],['mi355x',512,'network-rack'],
 ['dgx-b300',32,'gpu-rack'],['helios-mi455x',216,'gpu-rack']
] as const)('keeps %s %i %s front bundles clear of hardware through the roof',(gpu,count,category)=>{
 const {members,world,traces,catalog,analysis,rack,item}=fixture(count,category,undefined,gpu);
 const keys=new Set(members.filter(j=>j.frontRun).map(j=>j.key));
 expect(keys.size).toBeGreaterThan(30);
 checkHardware({world,traces:traces.filter(t=>keys.has(t.key)),catalog,analysis,rack,item});
},30000);

function checkHardware({world,traces,catalog,analysis,rack,item}:Omit<ReturnType<typeof fixture>,'members'|'dims'>){
 const load=analysis.network.rackLoads?.find(l=>l.rackId===rack.id);
 const map=rackSlotMap(item,load?.switches,id=>catalog.items.get(id),{ruCapacity:load?.ruCapacity});
 const model=withCatalog(catalog,()=>rackDetailModel(item,map,id=>catalog.items.get(id),true));
 const parts=model.parts.map(p=>({name:p.geometry.userData.component??'',geometry:p.geometry}))
  .filter(p=>item.asset?.parametricDetail==='helios-rack'||/^hpe-xd685-/.test(item.id)||/^(outer-uprights|top-|side-skin|roof|frame|shell|manager|interior-light|body-|server-mount-|mounting-|blanking-)/.test(p.name));
 try{
  const toLocal=world.clone().invert();
  const audit=auditMountingClearance(parts,traces.map(t=>({...t,toLocal})));
  expect(audit.contacts.slice(0,2)).toEqual([]);
 }finally{
  for(const p of model.parts){
   p.geometry.dispose();
   for(const m of Array.isArray(p.material)?p.material:[p.material])m.dispose();
  }
 }
}


it('clears protruding uplinks and all eight local patches on a mixed management switch stack',()=>{
 const {members,traces}=fixture(1024,'network-rack','eq-du01-a-fen02');
 const local=members.filter(j=>j.localCord);
 expect(local).toHaveLength(16);
 expect(local.every(j=>j.localCord?.clearanceFits&&j.localCord.segments)).toBe(true);
 expect(auditCableClearance(traces,{curveStepM:.0015,toleranceM:0}).penetratingJacketPairs).toBe(0);
},30000);

it.each(['amd-helios-mi455x','amd-helios-mi455x-2nic'])('brings every %s data cable forward without displacing management jumpers',id=>{
 const sample=fixture(216,'gpu-rack',undefined,'helios-mi455x',id);
 const {members,world,dims,traces}=sample;
 checkHardware(sample);
 const inverse=world.clone().invert();
 const data=members.filter(j=>j.group.fabricKey==='scale-out'||j.group.fabricKey==='frontend');
 expect(data).toHaveLength(162);
 const sides=data.map(j=>{
  const {stem,segments}=j.frontRun!;
  expect(segments[0][0]).toEqual(j.group.points[0]);
  const v=new T.Vector3(stem.x,stem.z,-stem.y).applyMatrix4(inverse);
  expect(-v.z).toBeGreaterThan(.528);
  expect(dims.w/2-Math.abs(v.x)).toBeGreaterThan(.048);
  return j.group.fabricKey==='scale-out'?Math.sign(v.x):0;
 });
 for(const side of [-1,1])expect(sides.filter(s=>s===side)).toHaveLength(72);
 expect(members.filter(j=>j.localCord)).toHaveLength(36);
 expect(auditCableClearance(traces,{curveStepM:.002,toleranceM:0}).penetratingJacketPairs).toBe(0);
},30000);

it.each(['cpu-rack','storage-rack'] as const)('wraps %s leads on their port face at the rear',category=>{
 const {members,traces,world,dims}=fixture(128,category);
 expect(members.length).toBeGreaterThan(0);
 expect(members.every(j=>!j.frontRun&&j.rearBank!==undefined)).toBe(true);
 const ties=rackBundleTies(members,world,dims,false);
 try{
  expect(ties.length).toBeGreaterThan(0);
  expect(auditMountingClearance(ties.map(geometry=>({name:'strap',geometry})),traces).contacts).toEqual([]);
 }finally{ties.forEach(g=>g.dispose());}
});

it.each([
 ['mi355x',128,'hpe-xd685-mi355x-8x',96],
 ['mi355x',128,'ubb8-oam-dlc-hpr-5x',60],
 ['mi355x',128,'ubb8-oam-air-orv3-4x',48],
 ['mi355x',128,'nvidia-dgx-b300-4x',56],
 ['gb200-nvl72',144,'lenovo-vr-nvl72',39],
 ['gb200-nvl72',144,'rackscale-liquid-72',23],
] as const)('fits front bundles around other leads on %s %i %s (%i leads)',(gpu,count,id,minimum)=>{
 const sample=fixture(count,'gpu-rack',undefined,gpu,id);
 const {members,traces}=sample;
 checkHardware(sample);
 expect(members.filter(j=>j.frontRun).length).toBeGreaterThanOrEqual(minimum);
 expect(members.every(j=>j.roofFits)).toBe(true);
 expect(auditCableClearance(traces,{curveStepM:.002,toleranceM:0}).penetratingJacketPairs).toBe(0);
},30000);


it.each(['hpe-xd685-mi355x-8x','hpe-xd685-b200-8x','hpe-xd685-b300-8x'])('routes %s rear management leads below the drawer pulls without shifting front ports',id=>{
 const sample=fixture(128,'gpu-rack',undefined,'mi355x',id);
 const {members,traces,world,dims}=sample;
 const rear=members.filter(j=>j.group.port?.endsWith(':bmc'));
 expect(rear).toHaveLength(8);
 expect(members.filter(j=>j.frontRun)).toHaveLength(96);
 expect(members.every(j=>j.managerFits&&j.serviceFits&&j.roofFits)).toBe(true);
 const inv=world.clone().invert();
 for(const j of rear){
  const path=traces.find(t=>t.key===j.key)!.path;
  const start=path.getPoint(0),axis=path.getTangent(0);
  expect(axis.y).toBeCloseTo(-Math.SQRT1_2);
  expect(j.group.termination.sideExitM).toBeDefined();
  const parts=cablePlugGeometry(j.group);
  try{
   const pos=parts.boot[0].attributes.position;
   const ring=Array.from({length:pos.count},(_,i)=>new T.Vector3().fromBufferAttribute(pos,i))
    .filter(p=>Math.abs(p.clone().sub(start).dot(axis))<.00001);
   expect(ring.length).toBeGreaterThan(10);
   for(const p of ring)expect(p.distanceTo(start)).toBeCloseTo(j.radiusM,5);
  }finally{Object.values(parts).flat().forEach(g=>g.dispose());}
  for(const p of path.getPoints(180)){
   p.applyMatrix4(inv);
   if(p.y<dims.h)expect(Math.abs(p.z)+j.radiusM).toBeLessThan(dims.d/2);
  }
 }
 const audit=auditCableBends(traces.filter(t=>t.port?.endsWith(':bmc')));
 expect(audit.continuityPass).toBe(true);
 expect(audit.minimum!.insideRadiusM).toBeGreaterThan(.03);
 expect(auditCableClearance(traces,{curveStepM:.002,toleranceM:0}).penetratingJacketPairs).toBe(0);
 checkHardware(sample);
},30000);
