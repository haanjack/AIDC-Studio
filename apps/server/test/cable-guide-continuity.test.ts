import {overheadCases} from '../../../tools/quality/overhead-cases.ts';
import {overheadClearance,roofClearance,unsupportedSpans} from '../../../tools/quality/overhead-clearance.ts';
import {entryBundles,rackEntryLayout} from '../../web/src/viewer/trayPacking.ts';
import {trayBearings} from '../../web/src/viewer/geometry/trayBearings.ts';
import {MeshBVH} from 'three-mesh-bvh';
import {disposeParts,mergeParts,trayParts} from '../../web/src/viewer/geometry/primMeshes.ts';
import {trayStations} from '../../web/src/viewer/assets/industrialGeometry.ts';
import {expect,it} from 'vitest';
import * as T from 'three';
import {findCableType,cableJacketProfile,analyzeProject,buildHallPrims,cableViewRuns,createGpuExampleProject,rackCableGroups} from '../../../packages/core/src/index.ts';
import {buildRackCableGeometry} from '../../web/src/viewer/rackCableGeometry.ts';
import {buildRackPortHardware,disposePortHardware} from '../../web/src/viewer/rackPortHardware.ts';
import {trayCableRoutePaths,trayRunCurve} from '../../web/src/viewer/trayCableRouting.ts';
import {trayJacketSampleGeometry} from '../../web/src/viewer/assets/industrialGeometry.ts';
import {cableVisualKind} from '../../web/src/viewer/cableAppearance.ts';
import {CableObstacles} from '../../web/src/viewer/cableObstacles.ts';
import {separateSweeps} from '../../web/src/viewer/cableSeparation.ts';
import {renderedJackets,jacketOverlaps} from '../../../tools/quality/rendered-jackets.ts';

it('ties both sides of a split rung to its neighbours without closing the drop',()=>{
 const grid=new Map([[0,[{a:new T.Vector3(0,.08,0),b:new T.Vector3(0,-.1,0),r:.025}]]]);
 for(const axis of ['x','y'] as const){
  const edges:number[][]=[];
  trayBearings(grid,axis,0,0,0,{width:.4,height:.1,length:.5,rungOpenings:[[-.06,.06]],throats:[[0,.03]]},
   (lo,hi,l,r)=>{if(hi-lo>.05)edges.push([lo,hi,l,r]);});
  expect(edges).toHaveLength(4);
  for(const side of [-1,1]){
   const pair=edges.filter(([, ,l,r])=>Math.min(l*side,r*side)>=.03);
   expect(pair).toHaveLength(2);
   expect(pair[0][1]).toBeCloseTo(-.0125);
   expect(pair[1][0]).toBeCloseTo(.0125);
  }
 }
});

it('spaces intermediate supports evenly between structural tray rungs',()=>{
 for(const length of [.6,2,3.42,8.1]){
  const stations=trayStations(length),pitch=stations[1].x-stations[0].x;
  expect(pitch).toBeLessThanOrEqual(.125);
  stations.slice(1).forEach((p,i)=>expect(p.x-stations[i].x).toBeCloseTo(pitch,8));
 }
});

it('uses the optical planning diameter independently of fabric and retains copper and overrides',()=>{
 for(const id of ['aoc-400','mmf-400-sr4','smf-800-dr8']){
  const cable=findCableType(id);
  expect(cableJacketProfile(cable).radiusM).toBe(.0015);
  expect(cableJacketProfile(cable,4).radiusM).toBe(.002);
 }
 expect(cableJacketProfile(findCableType('cat6a-1g')).radiusM).toBe(.003);
 expect(cableJacketProfile(findCableType('dac-400')).radiusM).toBe(.0045);
});

it('separates crossing jackets on one run while retaining all four guide ends',()=>{
 const strands=[0,1].map(i=>({radius:.0015,run:'shared',role:'roce',
  points:[-.02,0,.02].map(x=>new T.Vector3(i?0:x,0,i?x:0))}));
 const ends=()=>strands.map(s=>[s.points[0].toArray(),s.points[2].toArray()]);
 const before=ends();
 expect(jacketOverlaps(strands,true).pairs).toBe(1);
 separateSweeps(strands,'jacket');
 expect(ends()).toEqual(before);
 expect(jacketOverlaps(strands,true).pairs).toBe(0);
});

it('removes a folded ring at a tight bend without moving its neighbours',()=>{
 const points=[0,.008,.007,.02].map(x=>new T.Vector3(x,0,0));
 separateSweeps([{points,radius:.0015}],'jacket');
 expect(points[0].x).toBe(0);
 expect(points[3].x).toBe(.02);
 expect(points[1].x).toBeLessThan(points[2].x);
});

it('mates every visible MI355X guide strand by position and fabric before and after rack selection',()=>{
 const project=createGpuExampleProject('mi355x',128),hall=project.halls[0],analysis=analyzeProject(project);
 const scene=buildHallPrims(project,analysis,{hallId:hall.id,detail:'pod'});
 const runs=cableViewRuns(project,analysis,'all').filter(r=>r.fromId!==r.toId);
 const feeds=rackCableGroups(project,analysis,hall.id,{detail:true,portsOnly:true}).groups;
 const plan=trayCableRoutePaths(hall,project.equipment,runs,project.trays,
  {allEquipment:project.equipment,trunkSleeves:analysis.network.penetrations,containments:project.containments},scene.pipes,scene.prims,feeds);
 expect(plan.record.crowdedGuides).toEqual([]);
 expect(plan.record.failures).toEqual([]);
 const expected:{rack:string;role:string;point:T.Vector3}[]=[];
 const frame=trayParts(scene.prims,{plan,detailed:true});
 const metal=mergeParts(frame)!;
 disposeParts(frame);
 const supports=new MeshBVH(metal);
 const tray=[],obstacles=new CableObstacles(hall,project.equipment,scene.pipes,scene.prims);
 for(const c of plan.paths){
  const geometry=trayJacketSampleGeometry(trayRunCurve(c.points,c.registered,c.envelopeM),c.jacketRadiusM,c.count,true,c.sampleCount);
  const role=cableVisualKind(c.fabric,c.fabricKey,project.network.scaleOut.fabric);
  geometry.boundsTree=new MeshBVH(geometry);
  expect(supports.intersectsGeometry(geometry,new T.Matrix4()),c.runId).toBe(false);
  for(const strand of renderedJackets(geometry)){
   const {points,radius}=strand;
   tray.push({...strand,role,run:c.runId});
   const path=new T.CurvePath<T.Vector3>();
   path.curves=points.slice(1).map((p,i)=>new T.LineCurve3(points[i],p));
   expect(obstacles.hit(path,radius,undefined,-.000005)?.id,c.runId).toBeUndefined();
   if(c.startId)expected.push({rack:c.startId,role,point:points[0]});
   if(c.endId)expected.push({rack:c.endId,role,point:points.at(-1)!});
  }
  geometry.dispose();
 }
 metal.dispose();
 expect(jacketOverlaps(tray,true).pairs).toBe(0);
 // Four ends meet the lower guide at 2.4 m. Don't assume a uniform tray height.
 expect(expected.length).toBe(962);
 const heights=new Set(expected.map(e=>Math.round(e.point.y*1e5)));
 for(const rackIds of [[],['eq-du01-a-01'],['eq-du01-a-net1'],['eq-du01-a-fen02']]){
  const result=buildRackCableGeometry(project,analysis,hall.id,rackIds,undefined,
   {scene,trayPlan:plan,includeContext:true,includePortHardware:false,detailed:true});
  try{
   expect(result.unroutedCollectors).toBe(0);
   const frontend='eq-du01-a-fen02';
   if(rackIds[0]===frontend)expect(result.supports?.localStops.size).toBe(5);
   const remaining=expected.slice(),branches=[],front=[],ports=[];
   for(const b of result.buckets)if(b.tubes)for(const strand of renderedJackets(b.tubes)){
    const point=strand.points.at(-1)!;
    if(!heights.has(Math.round(point.y*1e5))){
     expect(point.y).toBeLessThanOrEqual(2.30001);
     if(rackIds[0]===frontend)ports.push({...strand,role:b.kind,run:b.id});
     continue;
    }
    const i=remaining.findIndex(e=>e.role===b.kind&&e.point.distanceTo(point)<.000005);
    if(i<0)throw Error('Unmatched or duplicated '+b.kind+' strand at '+point.toArray());
    const [end]=remaining.splice(i,1);
    if(end.rack===frontend)front.push({...strand,role:b.kind,run:b.id});
    branches.push({...strand,role:b.kind,run:b.id});
   }
   expect(remaining).toHaveLength(0);
   expect(jacketOverlaps(branches,false).pairs).toBe(0);
   expect(front).toHaveLength(200);
   expect(result.managerWrapCount).toBeGreaterThanOrEqual(2);
   // Include the complete runs below the brush, where many logical links
   // used to be extruded from the very same physical port.
   expect(jacketOverlaps(front,true).pairs).toBe(0);
   if(rackIds[0]===frontend){
    expect(ports.length).toBeGreaterThan(90);
    expect(jacketOverlaps(ports,true).pairs).toBe(0);
   }
  }finally{
   for(const b of result.buckets)b.tubes?.dispose();
   result.dropTies?.dispose();
   result.managerWraps?.dispose();
   result.supports?.parts.forEach(p=>p.geometry.dispose());
  }
 }
},90000);

it('does not truncate the selected switch before shared cages are deduplicated',()=>{
 const p=createGpuExampleProject('mi355x',512),a=analyzeProject(p),id=p.halls[0].id,rackIds=['eq-du01-a-net1'];
 const all=rackCableGroups(p,a,id,{rackIds,detail:true,portsOnly:true,limit:Infinity});
 expect(all.groups.length).toBeGreaterThan(1024);
 const hardware=buildRackPortHardware(p,a,id,{rackIds});
 try{
  expect(hardware.omitted).toBe(0);
  expect(hardware.endpoints).toBe(new Set(all.groups.map(g=>JSON.stringify([g.socketPoint,g.termination.form]))).size);
 }finally{disposePortHardware(hardware.batches);}
});

it('draws Helios controller patches while retaining their planning status',()=>{
 const p=createGpuExampleProject('helios-mi455x',216),a=analyzeProject(p),id=p.halls[0].id;
 const result=buildRackCableGeometry(p,a,id,[],undefined,{includePortHardware:false});
 expect(result.groups.filter(g=>g.plannedPeer?.status==='management-planning')).toHaveLength(24);
 expect(result.plannedPatches).toBe(24);
 expect(result.markers.filter(m=>m.status==='management-planning').length).toBeGreaterThanOrEqual(24);
});

it('leaves the frame flat under neighbouring bundles at different heights',()=>{
 const grid=new Map([[0,[.03,.05].map((y,i)=>({
  a:new T.Vector3(-.05,y,-(.005+i*.012)),b:new T.Vector3(.05,y,-(.005+i*.012)),r:.002
 }))]]);
 const tops:number[]=[];
 trayBearings(grid,'x',0,0,0,{width:.3,height:.096,length:.5},(lo,hi,l,r,b,t)=>{
  tops.push(t);
 });
 expect(tops.length).toBeGreaterThan(0);
 expect(new Set(tops)).toEqual(new Set([.012]));
});

it.each(overheadCases)('pairs rendered %s × %d tray ends with rack drops in the inspection view',async(gpu,count)=>{
 const project=createGpuExampleProject(gpu,count),hall=project.halls[0],analysis=analyzeProject(project);
 const scene=buildHallPrims(project,analysis,{hallId:hall.id,detail:'pod'});
 const runs=cableViewRuns(project,analysis,'all').filter(r=>r.fromId!==r.toId);
 const feeds=rackCableGroups(project,analysis,hall.id,{detail:true,portsOnly:true}).groups;
 const plan=trayCableRoutePaths(hall,project.equipment,runs,project.trays,
  {allEquipment:project.equipment,trunkSleeves:analysis.network.penetrations,containments:project.containments},scene.pipes,scene.prims,feeds);
 const remaining:{rack:string;role:string;point:T.Vector3}[]=[];
 for(const c of plan.paths){
  const geometry=trayJacketSampleGeometry(trayRunCurve(c.points,c.registered,c.envelopeM),c.jacketRadiusM,c.count,true,c.sampleCount);
  const role=cableVisualKind(c.fabric,c.fabricKey,project.network.scaleOut.fabric);
  for(const {points} of renderedJackets(geometry)){
   if(c.startId)remaining.push({rack:c.startId,role,point:points[0]});
   if(c.endId)remaining.push({rack:c.endId,role,point:points.at(-1)!});
  }
  geometry.dispose();
 }
 const result=buildRackCableGeometry(project,analysis,hall.id,['eq-du01-a-fen02'],undefined,
  {scene,trayPlan:plan,includeContext:true,includePortHardware:false,detailed:true});
 try{
  expect(overheadClearance(scene).issues).toEqual([]);
  const drops=new Map<string,{points:T.Vector3[];radius:number;run:string}[]>();
  const total=remaining.length;
  expect(total).toBeGreaterThan(0);
  for(const b of result.buckets)if(b.tubes)for(const {points,radius} of renderedJackets(b.tubes)){
   const point=points.at(-1)!;
   const i=remaining.findIndex(e=>e.role===b.kind&&e.point.distanceToSquared(point)<.000005**2);
   if(i>=0){
    const [{rack}]=remaining.splice(i,1);
    const list=drops.get(rack)??[];
    list.push({points,radius,run:b.id});
    drops.set(rack,list);
   }
  }
  if(gpu==='gb300-nvl72'){
   const audit=await roofClearance(project,scene,drops);
   expect(audit.inspected).toBeGreaterThan(0);
   expect(audit.issues.slice(0,5)).toEqual([]);
  }
  expect(remaining[0]).toBeUndefined();
  expect(result.unroutedCollectors).toBe(0);
 }finally{
  for(const b of result.buckets)b.tubes?.dispose();
  result.dropTies?.dispose();
  result.managerWraps?.dispose();
  result.supports?.parts.forEach(p=>p.geometry.dispose());
 }
},180000);

it('keeps a dense optical entry compact when management leads share its guide',()=>{
 const slots=Array.from({length:498},(_,i)=>({radius:i<15?.003:.0015}));
 const bundles=entryBundles(slots);
 expect(new Set(bundles.flatMap(b=>b.members)).size).toBe(slots.length);
 let edge=-Infinity;
 for(const {members,distance} of bundles){
  const radius=Math.max(...members.map(m=>m.radius));
  const half=rackEntryLayout(radius,members.length).halfDepth+radius;
  expect(2*half).toBeLessThanOrEqual(.112);
  expect(distance-half-edge).toBeGreaterThanOrEqual(.03999);
  edge=distance+half;
 }
});

it('detects a displaced return, a missing seat and an optical lead through the actual cover',async()=>{
 const p=createGpuExampleProject('gb300-nvl72',144);
 const scene=buildHallPrims(p,analyzeProject(p),{hallId:p.halls[0].id,detail:'pod'});
 const socket=scene.prims.find(q=>q.meta?.kind==='rack-socket'&&q.system==='cdu-return')!;
 const {x,y,z}=socket.b;
 const drops=new Map([[socket.refId!,[{run:'test strand',radius:.0015,points:[
  new T.Vector3(x,z-.012,-y),new T.Vector3(x,z+.04,-y)
 ]}]]]);
 socket.b={...socket.b,z:z+.02};
 const fit=await roofClearance(p,scene,drops);
 expect(fit.issues.map(i=>i.kind)).toEqual(expect.arrayContaining(['socket-seat','jacket-through-cover']));
 socket.a={...socket.a,x:x+.035};
 expect(overheadClearance(scene).issues).toContainEqual(expect.objectContaining({kind:'mismatched-branch',other:socket.id}));
 scene.prims=scene.prims.filter(q=>q!==socket);
 const riser=scene.prims.find(q=>q.system==='cdu-return'&&q.meta?.kind==='riser')!;
 const supply=scene.prims.find(q=>q.meta?.kind==='rack-socket'&&q.refId===socket.refId&&q.system==='cdu-supply')!;
 riser.a={...supply.b,z:z-.04};
 riser.b={...supply.b,z:z+.18};
 const audit=overheadClearance(scene);
 expect(audit.issues.map(i=>i.kind)).toEqual(expect.arrayContaining(['riser-in-rack','open-branch','supply-return-overlap']));
});

it('reports a missing support under a horizontal cable and clears it when seated',()=>{
 const cable=[{points:[new T.Vector3(0,.01,0),new T.Vector3(1,.01,0)],radius:.002,run:'witness'}];
 const deck=new T.BoxGeometry(1,.016,.02).translate(.5,0,0);
 expect(unsupportedSpans(cable,new MeshBVH(deck))).toEqual([]);
 deck.translate(0,-.03,0);
 expect(unsupportedSpans(cable,new MeshBVH(deck))).toMatchObject([{part:'witness',mm:1000}]);
 deck.dispose();
});
