import {expect,it} from 'vitest';
import * as T from 'three';
import {createGpuExampleProject,createReferenceProject,analyzeProject,rackCableGroups,cableViewRows,findCatalogItem} from '../../../packages/core/src/index.ts';
import type {Project,RackCableGroup} from '../../../packages/core/src/index.ts';
import {physicalJacketKey,physicalRackJackets,previewLocalCords,type PhysicalRackJacket} from '../../web/src/viewer/physicalRackJackets.ts';
import {packRackLocalCords} from '../../web/src/viewer/rackLocalCords.ts';
import {physicalJacketPath,physicalRackCords,cableTubeGeometry} from '../../web/src/viewer/cableGeometry.ts';
import {equipmentMatrix} from '../../web/src/viewer/coords.ts';
import {buildRackCableGeometry} from '../../web/src/viewer/rackCableGeometry.ts';
import {auditCableClearance,auditCableBends} from '../../../tools/quality/cable-clearance.ts';
const v=(p:{x:number;y:number;z:number})=>new T.Vector3(p.x,p.z,-p.y);
function sourceJackets(groups:RackCableGroup[]){const map=new Map<string,PhysicalRackJacket>();for(const g of groups){const key=physicalJacketKey(g),prior=map.get(key);if(prior){if(g.port&&!prior.logicalAddresses.includes(g.port))prior.logicalAddresses.push(g.port);if(g.localConnectionKey&&!prior.localConnectionKeys!.includes(g.localConnectionKey))prior.localConnectionKeys!.push(g.localConnectionKey);}else map.set(key,{key,group:g,points:structuredClone(g.points),leadGuides:structuredClone(g.leadGuides),radiusM:g.termination.radiusM,managerFits:g.managerFits!==false,roofFits:true,logicalAddresses:g.port?[g.port]:[],localConnectionKeys:g.localConnectionKey?[g.localConnectionKey]:[]});}return [...map.values()];}
const source=createReferenceProject({pods:1,racksPerRow:3,calibrate:false}).project;
function resolve(project:Project){const analysis=analyzeProject(project),groups=project.halls.flatMap(h=>rackCableGroups(project,analysis,h.id,{detail:true,limit:65536}).groups),jackets=sourceJackets(groups);packRackLocalCords(project,jackets);return{analysis,groups,jackets};}
/** Expected connectivity comes from schedule edges and cage ownership, independently
 * of the curve planner. Catalog populations can change without rewriting golden totals. */
function expectedLocal(project:Project,analysis:ReturnType<typeof analyzeProject>,groups:RackCableGroup[]){
 const rows=cableViewRows(project,analysis).filter(r=>r.state==='active'),address=(id:string,port:string)=>JSON.stringify([id,port]),byAddress=new Map(groups.map(g=>[address(g.rackId,g.port!),g])),uses=new Map<string,Set<string>>();
 for(const row of rows)for(const end of [row.fromEndpoint,row.toEndpoint]){const g=byAddress.get(address(end.equipmentId,end.port));if(g){const key=physicalJacketKey(g),set=uses.get(key)??new Set();set.add(row.connectionKey);uses.set(key,set);}}
 const local=rows.filter(r=>r.fromEndpoint.equipmentId===r.toEndpoint.equipmentId),pairs=local.map(row=>({row,ends:[row.fromEndpoint,row.toEndpoint].map(e=>byAddress.get(address(e.equipmentId,e.port)))}));
 expect(pairs.every(p=>p.ends.every(Boolean))).toBe(true);
 const simple=pairs.filter(p=>{const keys=p.ends.map(g=>physicalJacketKey(g!));return keys[0]!==keys[1]&&keys.every(k=>uses.get(k)!.size===1);}).map(p=>p.row);
 return{local,simple,shared:local.filter(r=>!simple.includes(r))};
}

it('joins each actual same-rack connection once while retaining both addressed cage leads',()=>{
 const before=JSON.stringify(source),{analysis,groups,jackets}=resolve(source),local=jackets.filter(j=>j.group.routing==='local'),cords=[...physicalRackCords(local).values()];
 const expected=expectedLocal(source,analysis,groups),rows=expected.simple,complete=cords.filter(c=>c.ends.some(j=>j.localCord));
 expect(complete).toHaveLength(rows.length);expect(new Set(complete.map(c=>c.representative.group.localConnectionKey))).toEqual(new Set(rows.map(r=>r.connectionKey)));
 expect(local.filter(j=>!j.localCord).every(j=>j.localCordFailure==='shared-cage-breakout'&&expected.shared.some(r=>r.connectionKey===j.group.localConnectionKey))).toBe(true);
 for(const cord of complete){
  expect(cord.ends).toHaveLength(2);expect(cord.ends.every(j=>!j.localCordFailure)).toBe(true);
  const ends=[...cord.ends].sort((a,b)=>a.localCord!.end.localeCompare(b.localCord!.end)),[a,b]=ends,pa=physicalJacketPath(a),pb=physicalJacketPath(b);
  expect(pa.getPoint(0).distanceTo(v(a.points[0]))).toBeLessThan(1e-12);expect(pb.getPoint(0).distanceTo(v(b.points[0]))).toBeLessThan(1e-12);
  expect(pa.getPoint(1).distanceTo(pb.getPoint(1))).toBeLessThan(1e-12);expect(pa.getTangent(1).dot(pb.getTangent(1))).toBeLessThan(-.99999);
  expect(cord.path.getPoint(0).distanceTo(v(a.points[0]))).toBeLessThan(1e-12);expect(cord.path.getPoint(1).distanceTo(v(b.points[0]))).toBeLessThan(1e-12);
  expect(cord.path.getTangent(0).dot(v(a.points[1]).sub(v(a.points[0])).normalize())).toBeGreaterThan(.99999);expect(cord.path.getTangent(1).dot(v(b.points[1]).sub(v(b.points[0])).normalize())).toBeLessThan(-.99999);
  const row=rows.find(r=>r.connectionKey===a.group.localConnectionKey)!;expect(new Set([a.group.port,b.group.port])).toEqual(new Set([row.fromEndpoint.port,row.toEndpoint.port]));
  const geometry=cableTubeGeometry(cord.path,a.radiusM),position=geometry.attributes.position;
  try{for(const [ring,end]of [[0,a],[geometry.parameters.tubularSegments,b]] as const){const center=new T.Vector3();for(let k=0;k<8;k++)center.add(new T.Vector3().fromBufferAttribute(position,ring*9+k));center.multiplyScalar(1/8);expect(center.distanceTo(v(end.points[0]))).toBeLessThan(2e-6);for(let k=0;k<8;k++)expect(new T.Vector3().fromBufferAttribute(position,ring*9+k).distanceTo(center)).toBeCloseTo(end.radiusM,5);}}finally{geometry.dispose();}
 }
 const traces=complete.map(c=>({key:c.key,rackId:c.representative.group.rackId,port:c.representative.group.port,radiusM:c.representative.radiusM,path:c.path}));
 expect(auditCableClearance(traces,{curveStepM:.0015,toleranceM:0}).sampledSeparationPass).toBe(true);expect(auditCableBends(traces).continuityPass).toBe(true);
 expect(physicalRackCords(jackets).size).toBe(jackets.length-rows.length);expect(JSON.stringify(source)).toBe(before);
});

it('retains unresolved endpoints when connection identity is absent or service faces disagree',()=>{
 const {jackets}=resolve(source),local=jackets.filter(j=>j.group.routing==='local'),missing=structuredClone(local);for(const j of missing){delete j.group.localConnectionKey;delete j.localConnectionKeys;}
 packRackLocalCords(source,missing);expect(missing.every(j=>!j.localCord&&j.localCordFailure==='missing-connection')).toBe(true);expect(physicalRackCords(missing).size).toBe(missing.length);
 const first=local.find(j=>j.localCord)!,mismatch=structuredClone(local.filter(j=>j.group.localConnectionKey===first.group.localConnectionKey));expect(mismatch).toHaveLength(2);mismatch[0].group.rotationDeg+=180;packRackLocalCords(source,mismatch);expect(mismatch.every(j=>!j.localCord&&j.localCordFailure==='opposite-service-faces')).toBe(true);
 mismatch[0].group.rotationDeg-=180;packRackLocalCords(source,mismatch);expect(mismatch.every(j=>j.localCord&&!j.localCordFailure)).toBe(true);
});

it('rotates and elevates complete local cords with their cabinets',()=>{
 const baseline=new Map<string,number[][]>();for(const rotation of [0,90,180,270] as const){
  const project=structuredClone(source);for(const rack of project.equipment){rack.rotationDeg=rotation;rack.elevation=.3;}
  const {jackets}=resolve(project),racks=new Map(project.equipment.map(r=>[r.id,r]));
  for(const cord of physicalRackCords(jackets.filter(j=>j.localCord)).values()){
   const rack=racks.get(cord.representative.group.rackId)!,inverse=equipmentMatrix(rack.position.x,rack.position.y,rotation,.3).invert(),points=cord.path.getPoints(24).map(p=>p.applyMatrix4(inverse).toArray()),key=cord.representative.group.localConnectionKey!;
   if(!baseline.has(key))baseline.set(key,points);else for(const[i,p]of points.entries())for(let k=0;k<3;k++)expect(p[k]).toBeCloseTo(baseline.get(key)![i][k],7);
  }
 }
 const original=resolve(source);expect(baseline.size).toBe(expectedLocal(source,original.analysis,original.groups).simple.length);
});

it('dresses all Helios BMC cords through the side channel in both aisle orientations',()=>{
 const project=createGpuExampleProject('helios-mi455x',1008),analysis=analyzeProject(project);
 const racks=project.equipment.filter(e=>e.catalogId==='amd-helios-mi455x-2nic');
 for (const rotation of [0,180]) {
  const rack=racks.find(e=>e.rotationDeg===rotation)!;
  const {groups}=rackCableGroups(project,analysis,rack.hallId,{detail:true,rackIds:[rack.id],limit:65536});
  const jackets=sourceJackets(groups);packRackLocalCords(project,jackets);
  const cords=[...physicalRackCords(jackets).values()].filter(c=>c.ends.some(j=>j.group.port?.endsWith(':bmc')));
  expect(cords).toHaveLength(18);
  for(const cord of cords){
   expect(cord.ends).toHaveLength(2);
   const [a,b]=[...cord.ends].sort((a,b)=>a.localCord!.end.localeCompare(b.localCord!.end));
   expect(a.localCord?.clearanceFits).toBe(true);
   expect(a.localCord?.segments?.length).toBeGreaterThan(1);
   expect(cord.path.getPoint(0).distanceTo(v(a.points[0]))).toBeLessThan(1e-9);
   expect(cord.path.getPoint(1).distanceTo(v(b.points[0]))).toBeLessThan(1e-9);
  }
 }
});

it('draws one complete local cord when its addressed connection is selected',()=>{
 const {analysis,jackets}=resolve(source),local=jackets.find(j=>j.localCord)!,connection=local.group.localConnectionKey!;
 const view=buildRackCableGeometry(source,analysis,source.halls[0].id,[],connection,{includePortHardware:false});
 const cord=[...physicalRackCords(view.jackets!.values()).values()].find(c=>c.representative.group.localConnectionKey===connection)!;
 const expected=cableTubeGeometry(cord.path,cord.representative.radiusM);
 try{expect(view.omitted).toBe(0);expect(view.groups).toHaveLength(2);expect(cord.ends).toHaveLength(2);expect(view.buckets.reduce((sum,b)=>sum+(b.tubes?.index?.count??0),0)).toBe(expected.index!.count);}
 finally{expected.dispose();for(const b of view.buckets){b.tubes?.dispose();b.boots?.dispose();}}
});

it('reports unresolved logical connections even when their visible endpoints share another cage',()=>{
 const {analysis,groups}=resolve(source),expected=expectedLocal(source,analysis,groups),cages=new Set(groups.map(physicalJacketKey)),computeIds=new Set(source.equipment.filter(e=>['cpu-rack','storage-rack','mgmt-rack'].includes(findCatalogItem(e.catalogId)?.category??'')).map(e=>e.id)),computeCages=new Set(groups.filter(g=>computeIds.has(g.rackId)&&g.routing!=='local').map(physicalJacketKey)),view=buildRackCableGeometry(source,analysis,source.halls[0].id,[],undefined,{physicalOverview:true,includePortHardware:false});
 try{expect(view.buckets.reduce((sum,b)=>sum+b.physical!.unresolvedLocalConnectionCount,0)).toBe(expected.shared.length);expect(view.buckets.reduce((sum,b)=>sum+b.physical!.localCordCount,0)).toBe(expected.simple.length);expect(view.buckets.reduce((sum,b)=>sum+b.physical!.jacketCount,0)).toBe(cages.size);expect(view.buckets.reduce((sum,b)=>sum+b.physical!.cordCount,0)).toBe(cages.size-expected.simple.length);expect(view.buckets.reduce((sum,b)=>sum+b.physical!.plannedFanCount,0)).toBe(computeCages.size);expect(view.buckets.reduce((sum,b)=>sum+b.physical!.fanReservationFailures,0)).toBe(0);expect(view.buckets.flatMap(b=>b.physical!.portSpeedIssues).every(p=>p.linkGbps>p.portGbps)).toBe(true);}
 finally{for(const b of view.buckets){b.tubes?.dispose();b.boots?.dispose();}}
});

it.each([
 ['helios-mi455x',216,18,0],['helios-mi455x',216,18,1],['gb300-nvl72',144,32,0],['gb200-nvl72',576,32,0],
 ['vr-nvl72',576,32,0],['dgx-b300',32,0,0],['mi355x',512,0,0],
] as const)('dresses %s (%i GPUs, %i local cords, rack %i) without crossing the other jackets', (gpu,count,expected,index)=>{
 const project=createGpuExampleProject(gpu,count),analysis=analyzeProject(project);
 const rack=project.equipment.filter(e=>findCatalogItem(e.catalogId)?.category==='gpu-rack')[index];
 const {groups}=rackCableGroups(project,analysis,rack.hallId,{detail:true,rackIds:[rack.id],limit:65536});
 const jackets=physicalRackJackets(project,groups),preview=previewLocalCords(project,groups);
 const cords=[...physicalRackCords(jackets.values()).values()];
 const pairs=cords.filter(c=>c.representative.localCord);
 expect(pairs).toHaveLength(expected);
 expect([...jackets.values()].filter(j=>j.serviceFits===false).map(j=>j.group.port)).toEqual([]);
 const inverse=equipmentMatrix(rack.position.x,rack.position.y,rack.rotationDeg,rack.elevation).invert();
 const dims=findCatalogItem(rack.catalogId)!.dims;
 for(const {ends,path} of pairs){
  expect(ends).toHaveLength(2);
  const [a,b]=[...ends].sort((a,b)=>a.localCord!.end.localeCompare(b.localCord!.end));
  expect(preview!.get(a.key)!.localCord?.segments).toEqual(a.localCord!.segments);
  expect(path.getPoint(0).distanceTo(v(a.points[0]))).toBeLessThan(1e-8);
  expect(path.getPoint(1).distanceTo(v(b.points[0]))).toBeLessThan(1e-8);
  expect(path.getTangent(0).dot(v(a.points[1]).sub(v(a.points[0])).normalize())).toBeGreaterThan(.99999);
  expect(path.getTangent(1).dot(v(b.points[1]).sub(v(b.points[0])).normalize())).toBeLessThan(-.99999);
  expect(path.curves.some(c=>{
   const start=c.getPoint(0).applyMatrix4(inverse),end=c.getPoint(1).applyMatrix4(inverse);
   return Math.abs(start.x)>dims.w/2-.095&&Math.abs(end.x-start.x)<1e-6&&Math.abs(end.y-start.y)>.08;
  })).toBe(true);
  for(const p of path.getPoints(4).map(p=>p.applyMatrix4(inverse))){
   expect(Math.abs(p.z)+a.radiusM).toBeLessThan(dims.d/2);
   expect(Math.abs(p.x)+a.radiusM).toBeLessThan(dims.w/2);
  }
 }
 const traces=cords.map(({key,path,representative:j})=>({key,path,rackId:rack.id,port:j.group.port,radiusM:j.radiusM}));
 const clearance=auditCableClearance(traces,{curveStepM:.0015,toleranceM:0});
 expect(clearance.penetratingJacketPairs,JSON.stringify(clearance.witnesses.slice(0,2))).toBe(0);
 const bends=auditCableBends(traces);
 expect(bends.continuityPass).toBe(true);
 expect(bends.minimum!.insideRadiusToDiameter).toBeGreaterThan(2);
});
