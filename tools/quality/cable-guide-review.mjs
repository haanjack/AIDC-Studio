// npm run quality:cable-guides -- --gpu mi355x --count 128 --rack eq-du01-a-01
// Use --project path.json for a saved project. This checks visible samples;
// quality:cables separately audits physical rack cords and bend clearances.
import {readFile} from 'node:fs/promises';
import {parseArgs} from 'node:util';
import {analyzeProject,buildHallPrims,cableViewRuns,createGpuExampleProject,rackCableGroups} from '../../packages/core/src/index.ts';
import {trayCableRoutePaths,trayRunCurve} from '../../apps/web/src/viewer/trayCableRouting.ts';
import {buildRackCableGeometry} from '../../apps/web/src/viewer/rackCableGeometry.ts';
import {trayJacketSampleGeometry} from '../../apps/web/src/viewer/assets/industrialGeometry.ts';
import {cableVisualKind} from '../../apps/web/src/viewer/cableAppearance.ts';
import * as T from 'three';
import {CableObstacles} from '../../apps/web/src/viewer/cableObstacles.ts';
import {MeshBVH} from 'three-mesh-bvh';
import {trayParts,mergeParts,disposeParts} from '../../apps/web/src/viewer/geometry/primMeshes.ts';
import {overheadClearance,roofClearance,renderedSupport} from './overhead-clearance.ts';
import {renderedJackets,jacketOverlaps} from './rendered-jackets.ts';

const {values}=parseArgs({options:{
 project:{type:'string'},gpu:{type:'string',default:'mi355x'},count:{type:'string',default:'128'},
 hall:{type:'string'},rack:{type:'string'},'require-clear':{type:'boolean'},'require-supported':{type:'boolean'}
}});
const project=values.project?JSON.parse(await readFile(values.project,'utf8')):createGpuExampleProject(values.gpu,Number(values.count));
const hall=values.hall?project.halls.find(h=>h.id===values.hall):project.halls[0];
if(!hall)throw Error('Unknown hall');
if(values.rack&&!project.equipment.some(e=>e.id===values.rack&&e.hallId===hall.id))throw Error('Unknown rack in hall');
const analysis=analyzeProject(project),scene=buildHallPrims(project,analysis,{hallId:hall.id,detail:'pod'});
const feeds=rackCableGroups(project,analysis,hall.id,{detail:true,portsOnly:true,limit:65536});
const plan=trayCableRoutePaths(hall,project.equipment,cableViewRuns(project,analysis,'all').filter(r=>r.fromId!==r.toId),
 project.trays,{allEquipment:project.equipment,trunkSleeves:analysis.network.penetrations,containments:project.containments},
 scene.pipes,scene.prims,feeds.groups,project.cablePlanning?.diameterMmByType);

const obstacles=new CableObstacles(hall,project.equipment,scene.pipes,scene.prims);
const hardware=[];
function checkHardware(points,radius,run,strand,rack){
 const trace=new T.CurvePath();
 trace.curves=points.slice(1).map((p,i)=>new T.LineCurve3(points[i],p));
 const obstacle=obstacles.hit(trace,radius,rack,-.000005);
 if(obstacle)hardware.push({run,strand,rack,obstacle:obstacle.id});
}
let automaticSupport;
const frame=trayParts(scene.prims,{plan,detailed:true,onSupport:s=>{automaticSupport=s}}),metal=mergeParts(frame);
disposeParts(frame);
const tree=metal&&new MeshBVH(metal),groups=[],frameHits=[];
const tray=[],pending=[],drops=new Map(),heights=new Set();
for(const c of plan.paths){
 if(c.blocked)continue;
 const role=cableVisualKind(c.fabric,c.fabricKey,project.network.scaleOut.fabric);
 const g=trayJacketSampleGeometry(trayRunCurve(c.points,c.registered,c.envelopeM),c.jacketRadiusM,c.count,true,c.sampleCount);
 const firstStrand=tray.length;
 for(const s of renderedJackets(g)){
  tray.push({...s,role,run:c.runId});
  checkHardware(s.points,s.radius,c.runId,tray.length-1);
  for(const [rack,point] of [[c.startId,s.points[0]],[c.endId,s.points.at(-1)]])if(rack){
   pending.push({rack,point,role,run:c.runId});
   heights.add(Math.round(point.y*1e5));
  }
 }
 if(tree){
  groups.push(tray.slice(firstStrand));
  g.boundsTree=new MeshBVH(g);
  if(tree.intersectsGeometry(g,new T.Matrix4()))frameHits.push(c.runId);
 }
 g.dispose();
}
const {review:supportReview,warnings:supportWarnings}=tree?renderedSupport(groups,tree):{review:[],warnings:[]};
metal?.dispose();
const expected=pending.length,extra=[];
const roof=values.rack?obstacles.roofs.get(values.rack):Math.max(...obstacles.roofSkins.values());
const result=buildRackCableGeometry(project,analysis,hall.id,values.rack?[values.rack]:[],undefined,
 {scene,trayPlan:plan,detailed:true,includeContext:true,includePortHardware:false});
for(const b of result.buckets)if(b.tubes){
 for(const s of renderedJackets(b.tubes)){
  const p=s.points.at(-1);
  if(!heights.has(Math.round(p.y*1e5))){
   if(p.y>roof+.000005)extra.push({role:b.kind,point:p,reason:'open-end-above-rack'});
   continue;
  }
  const i=pending.findIndex(e=>e.role===b.kind&&p.distanceToSquared(e.point)<.000005**2);
  if(i<0){extra.push({role:b.kind,point:p});continue;}
  const [{rack,run}]=pending.splice(i,1);
  if(!drops.has(rack))drops.set(rack,[]);
  const first=s.points.findIndex(q=>q.y>=p.y-.475);
  checkHardware(s.points.slice(Math.max(0,first-1)),s.radius,run,drops.get(rack).length,rack);
  drops.get(rack).push({...s,role:b.kind,run});
 }
 b.tubes.dispose();
}
const plumbing=overheadClearance(scene),covers=await roofClearance(project,scene,drops);
const frontend=new Set(project.equipment.filter(e=>e.networkRole==='frontend').map(e=>e.id));
const branches=Object.fromEntries([...drops].map(([rack,arr])=>[rack,jacketOverlaps(arr,frontend.has(rack))]));
// Rebuild just the selected rack to keep other cabinets' short supplemental
// leads out of the panel check. The port side and the tray side of a
// representative manager are distinct populations, not a breakout map.
let panel;
if(frontend.has(values.rack)){
 const selected=buildRackCableGeometry(project,analysis,hall.id,[values.rack],undefined,
  {scene,trayPlan:plan,detailed:true,includePortHardware:false});
 const leads=[];
 for(const b of selected.buckets)if(b.tubes){
  for(const s of renderedJackets(b.tubes))if(!heights.has(Math.round(s.points.at(-1).y*1e5))){
   leads.push({...s,role:b.kind,run:b.id});
  }
  b.tubes.dispose();
 }
 panel={leads:leads.length,wraps:selected.managerWrapCount,localStops:selected.supports?.localStops.size,
  ...jacketOverlaps(leads,true)};
 selected.supports?.parts.forEach(p=>p.geometry.dispose());
 selected.managerWraps?.dispose();
 selected.dropTies?.dispose();
}
const trunks=jacketOverlaps(tray,true),blocked=plan.paths.filter(c=>c.blocked).map(c=>c.runId);
const branchPairs=Object.values(branches).reduce((n,b)=>n+b.pairs,0);
console.log(JSON.stringify({plumbing,covers,automaticSupport,supportReview,supportWarnings,frameHits,hall:hall.id,selected:values.rack??null,expected,matched:expected-pending.length,
 missing:pending,extra,blocked,unrouted:result.unroutedCollectors,planned:result.plannedPatches,omitted:feeds.omitted,
 supportScope:'Hall coordinates in metres, Z up. Level bundle spans over 375 mm without a direct seat within 3 mm sampled every 10 mm. Stacked runs must trace back to supported jackets.',
 scope:'Rendered jacket pairs, 5 micrometre tolerance. All tray chords, including within a run. Full visible front-end branches, other drops and hardware down to 475 mm below each guide. Panel = visible port-side tubes in the selected front-end rack. No individual splice mapping inside covered managers. Deep = centre distance below half the sum of radii.',
 panel,
 hardware,sectionLimitedRuns:plan.record.sectionLimitedRuns.length,displayed:tray.length,plannedCables:plan.paths.reduce((n,p)=>n+p.count,0),
 branchPairs,trayPairs:trunks.pairs,deepBranches:Object.values(branches).reduce((sum,b)=>sum+b.deep,0),deepTrays:trunks.deep,branches,trunks},null,2));
const failedSupport=!automaticSupport||automaticSupport.remaining.length||supportWarnings.length;
if((values['require-supported']&&failedSupport)||!tree||frameHits.length||plumbing.issues.length||covers.issues.length||!expected||pending.length||extra.length||blocked.length||result.unroutedCollectors||feeds.omitted||
 (values['require-clear']&&(branchPairs||trunks.pairs||hardware.length||panel?.pairs)))process.exitCode=1;
