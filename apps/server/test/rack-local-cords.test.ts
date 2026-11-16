import {expect,it} from 'vitest';
import * as T from 'three';
import {createReferenceProject,analyzeProject,rackCableGroups,cableViewRows} from '../../../packages/core/src/index.ts';
import type {Project,RackCableGroup} from '../../../packages/core/src/index.ts';
import {physicalJacketKey,type PhysicalRackJacket} from '../../web/src/viewer/physicalRackJackets.ts';
import {packRackLocalCords} from '../../web/src/viewer/rackLocalCords.ts';
import {physicalJacketPath,physicalRackCords,cableTubeGeometry} from '../../web/src/viewer/cableGeometry.ts';
import {equipmentMatrix} from '../../web/src/viewer/coords.ts';
import {buildRackCableGeometry} from '../../web/src/viewer/rackCableGeometry.ts';
import {auditCableClearance,auditCableBends} from '../../../tools/quality/cable-clearance.ts';
const v=(p:{x:number;y:number;z:number})=>new T.Vector3(p.x,p.z,-p.y);
function sourceJackets(groups:RackCableGroup[]){const map=new Map<string,PhysicalRackJacket>();for(const g of groups){const key=physicalJacketKey(g);if(!map.has(key))map.set(key,{key,group:g,points:structuredClone(g.points),leadGuides:structuredClone(g.leadGuides),radiusM:g.termination.radiusM,managerFits:g.managerFits!==false,roofFits:true,logicalAddresses:g.port?[g.port]:[]});}return [...map.values()];}
const source=createReferenceProject({pods:1,racksPerRow:3,calibrate:false}).project;
function resolve(project:Project){const analysis=analyzeProject(project),groups=project.halls.flatMap(h=>rackCableGroups(project,analysis,h.id,{detail:true,limit:65536}).groups),jackets=sourceJackets(groups);packRackLocalCords(project,jackets);return{analysis,groups,jackets};}

it('joins each actual same-rack connection once while retaining both addressed cage leads',()=>{
 const before=JSON.stringify(source),{analysis,groups,jackets}=resolve(source),local=jackets.filter(j=>j.group.routing==='local'),cords=[...physicalRackCords(local).values()];
 const sameRack=cableViewRows(source,analysis).filter(r=>r.state==='active'&&r.fromEndpoint.equipmentId===r.toEndpoint.equipmentId);
 // The reference also has eight existing rows whose peer port has no model.
 // Those unresolved endpoints must not be guessed into a different cage.
 const rows=sameRack.filter(r=>local.some(j=>j.group.localConnectionKey===r.connectionKey));expect(sameRack.length-rows.length).toBe(8);
 expect(local).toHaveLength(10);expect(cords).toHaveLength(5);expect(new Set(local.map(j=>j.group.localConnectionKey))).toEqual(new Set(rows.map(r=>r.connectionKey)));
 for(const cord of cords){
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
 const traces=cords.map(c=>({key:c.key,rackId:c.representative.group.rackId,port:c.representative.group.port,radiusM:c.representative.radiusM,path:c.path}));
 expect(auditCableClearance(traces,{curveStepM:.0015,toleranceM:0}).sampledSeparationPass).toBe(true);expect(auditCableBends(traces).continuityPass).toBe(true);
 expect(physicalRackCords(jackets).size).toBe(jackets.length-5);expect(groups.filter(g=>g.routing==='local')).toHaveLength(10);expect(JSON.stringify(source)).toBe(before);
});

it('retains unresolved endpoints when connection identity is absent or service faces disagree',()=>{
 const {jackets}=resolve(source),local=jackets.filter(j=>j.group.routing==='local'),missing=structuredClone(local);for(const j of missing)delete j.group.localConnectionKey;
 packRackLocalCords(source,missing);expect(missing.every(j=>!j.localCord&&j.localCordFailure==='missing-connection')).toBe(true);expect(physicalRackCords(missing).size).toBe(10);
 const mismatch=structuredClone(local.filter(j=>j.group.localConnectionKey===local[0].group.localConnectionKey));expect(mismatch).toHaveLength(2);mismatch[0].group.rotationDeg+=180;packRackLocalCords(source,mismatch);expect(mismatch.every(j=>!j.localCord&&j.localCordFailure==='opposite-service-faces')).toBe(true);
 mismatch[0].group.rotationDeg-=180;packRackLocalCords(source,mismatch);expect(mismatch.every(j=>j.localCord&&!j.localCordFailure)).toBe(true);
});

it('rotates and elevates complete local cords with their cabinets',()=>{
 const baseline=new Map<string,number[][]>();for(const rotation of [0,90,180,270] as const){
  const project=structuredClone(source);for(const rack of project.equipment){rack.rotationDeg=rotation;rack.elevation=.3;}
  const {jackets}=resolve(project),racks=new Map(project.equipment.map(r=>[r.id,r]));
  for(const cord of physicalRackCords(jackets.filter(j=>j.group.routing==='local')).values()){
   const rack=racks.get(cord.representative.group.rackId)!,inverse=equipmentMatrix(rack.position.x,rack.position.y,rotation,.3).invert(),points=cord.path.getPoints(24).map(p=>p.applyMatrix4(inverse).toArray()),key=cord.representative.group.localConnectionKey!;
   if(!baseline.has(key))baseline.set(key,points);else for(const[i,p]of points.entries())for(let k=0;k<3;k++)expect(p[k]).toBeCloseTo(baseline.get(key)![i][k],7);
  }
 }
 expect(baseline.size).toBe(5);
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
 const {analysis}=resolve(source),view=buildRackCableGeometry(source,analysis,source.halls[0].id,[],undefined,{physicalOverview:true,includePortHardware:false});
 try{expect(view.buckets.reduce((sum,b)=>sum+b.physical!.unresolvedLocalConnectionCount,0)).toBe(8);expect(view.buckets.reduce((sum,b)=>sum+b.physical!.localCordCount,0)).toBe(5);expect(view.buckets.reduce((sum,b)=>sum+b.physical!.jacketCount,0)).toBe(2197);expect(view.buckets.reduce((sum,b)=>sum+b.physical!.cordCount,0)).toBe(2192);expect(view.buckets.reduce((sum,b)=>sum+b.physical!.plannedFanCount,0)).toBe(520);expect(view.buckets.reduce((sum,b)=>sum+b.physical!.fanReservationFailures,0)).toBe(0);}
 finally{for(const b of view.buckets){b.tubes?.dispose();b.boots?.dispose();}}
});
