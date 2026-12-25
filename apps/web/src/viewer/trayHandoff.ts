import {separateSweeps,type Sweep} from './cableSeparation.ts';
import * as T from 'three';
import type {RackCableGroup,Vec3} from '@aidc/core';
import {strandTube,trayEndSlots,trayStrandPoints} from './assets/industrialGeometry.ts';
import {trayForkArm,roofBypass} from './cableCollector.ts';
import {trayRunCurve,type TrayPlan} from './trayCableRouting.ts';
import {rackEntryLayout,trayBundleEnvelope,TRAY_STRAND_LIMIT,entryBundles} from './trayPacking.ts';
import type {CableObstacles} from './cableObstacles.ts';
import type {TrayDrop} from './rackBundleTies.ts';
import type {PhysicalRackJacket} from './physicalRackJackets.ts';
import {roundedPath} from './cableGeometry.ts';

type Point=T.Vector3;
type Slot={point:Point;radius:number;runIds:readonly string[];fabricKey?:string};
export type ManagerEnd={group:Pick<RackCableGroup,'fabricKey'|'rotationDeg'|'runId'>;manager:Point;point:Point;radials:number;tubes:T.BufferGeometry[]};
const world=(p:Vec3)=>new T.Vector3(p.x,p.z,-p.y);
const mean=(pts:Point[])=>pts.reduce((s,p)=>s.add(p),new T.Vector3()).multiplyScalar(1/pts.length);

export function guideSlots(plan:TrayPlan){
 const slots=new Map<string,Slot[]>();
 for(const c of plan.paths){
  if(c.blocked)continue;
  const path=trayRunCurve(c.points,c.registered,c.envelopeM);
  if(path.getLength()<.05)continue;
  const ends=trayEndSlots(path,c.jacketRadiusM,c.sampleCount);
  for(const [i,id] of [c.startId,c.endId].entries())if(id){
   const list=slots.get(id)??[];
   const runIds=c.sourceRunIds??[c.runId];
   for(const point of ends[i])list.push({point,radius:c.jacketRadiusM,runIds,fabricKey:c.fabricKey??''});
   slots.set(id,list);
  }
 }
 return slots;
}

// Exchange a pair only when doing so shortens the sum of squared distances.
// Reduces inversions between the two sections without a cubic assignment.
// This matches representative cross sections only, never port assignments.
function match<T extends {point:Point}>(sources:Point[],choices:T[]){
 const targets=choices.slice();
 for(let pass=0;pass<12;pass++){
  let changed=false;
  for(let i=1;i<sources.length;i++)for(let j=0;j<i;j++){
   const a=sources[i],b=sources[j],u=targets[i].point,v=targets[j].point;
   if((a.x-b.x)*(u.x-v.x)+(a.z-b.z)*(u.z-v.z)>=-1e-12)continue;
   [targets[i],targets[j]]=[targets[j],targets[i]];changed=true;
  }
  if(!changed)break;
 }
 return targets;
}

function join(points:Point[],from:Point){
 const top=points[0],rise=top.y-from.y;
 if(from.distanceToSquared(top)<1e-12)return;
 const blend=Math.min(.16,Math.max(0,rise)),bottom=top.clone().setY(from.y+blend);
 if(rise>blend+.0001)points.unshift(bottom);
 const end=points[0];
 if(blend<.001){points.unshift(from);return;}
 const curve=new T.CubicBezierCurve3(from,from.clone().setY(from.y+blend*.45),end.clone().setY(end.y-blend*.45),end);
 points.unshift(...curve.getPoints(8).slice(0,-1));
}

function tube(points:Point[],radius:number,radials:number){
 const g=strandTube(points,radius,radials);
 g.setAttribute('color',new T.Uint8BufferAttribute(new Uint8Array(g.attributes.position.count*3).fill(255),3,true));
 return g;
}

type Branches={sweeps:Sweep[];finish:(()=>void)[]};
type Arm={ends:ManagerEnd[];slots:Slot[];start:Point;outlets?:Point[]};

// A shared cage and a sampled tray can have very different populations. In
// a switch's reserved vertical manager, carry each physical jacket to one
// side of a covered transition and each displayed strand to the other.
// No pairwise mapping, splice or added connector is inferred inside it.
export function managerTransitions(jackets:Iterable<PhysicalRackJacket>,slots:Map<string,Slot[]>,obstacles:CableObstacles){
 const banks=new Map<string,PhysicalRackJacket[]>(),levels=new Map<string,number>();
 for(const j of jackets){
  if(j.group.routing!=='overhead'||j.localCord)continue;
  const id=j.group.rackId,bank=banks.get(id)??[];
  bank.push(j);banks.set(id,bank);
 }
 for(const [id,bank] of banks){
  const samples=slots.get(id),roof=obstacles.roofSkins.get(id);
  if(roof===undefined||!samples?.length||bank.length===samples.length)continue;
  if(!bank.every(j=>j.serviceRoute&&!j.frontRun&&j.serviceFits!==false))continue;
  const highest=Math.max(...bank.map(j=>j.points[3].z));
  const y=Math.max(highest+.024,roof-.165);
  if(y+.075<roof)levels.set(id,y);
 }
 return levels;
}

function transitionWrap(bottom:Point[],top:Point[]){
 const box=new T.BoxGeometry(),g=box.toNonIndexed(),pos=g.attributes.position;
 box.dispose();
 const sections=[bottom,top].map(points=>new T.Box3().setFromPoints(points).expandByScalar(.006));
 for(let i=0;i<pos.count;i++){
  const upper=pos.getY(i)>0,{min,max}=sections[upper?1:0];
  pos.setXYZ(i,pos.getX(i)>0?max.x:min.x,upper?top[0].y:bottom[0].y,pos.getZ(i)>0?max.z:min.z);
 }
 g.computeVertexNormals();
 return g;
}
function routeArm(rackId:string,arm:Arm,obstacles:CableObstacles,drops:TrayDrop[],branches:Branches){
 const {slots,ends,start}=arm;
 if(!slots.length)return false;
 const count=slots.length,radius=Math.max(...slots.map(s=>s.radius)),envelope=trayBundleEnvelope(radius,count);
 const axis=obstacles.roofSlots.get(rackId)!.axis;
 const target=mean(slots.map(s=>s.point));
 const halfDepth=rackEntryLayout(radius,count).halfDepth;
 const roof=obstacles.roofSkins.get(rackId)!;
 start.y=Math.min(start.y,roof-halfDepth-.024);
 // The guide can overhang a tap-off. Approach it from the data side,
 // allowing the strands to settle back into the loop above the tap.
 const clearance=Math.min(.016,envelope);
 const fork=(end:Point)=>trayForkArm(start,end,rackId,envelope,obstacles,halfDepth,clearance);
 const path=fork(target)??fork(target.clone().addScaledVector(axis,.052))
   ??roofBypass(start,target,rackId,clearance,obstacles);
 if(!path)return false;
 const strands=trayStrandPoints(path,radius,count,{rotationDeg:ends[0].group.rotationDeg,heights:[start.y]},true);
 const starts=strands.map(s=>s[0]);
 const landing=match(strands.map(s=>s.at(-1)!),slots);
 // Spread into the allocated guide slots during the lift. Finish with a
 // straight section through the loop, tangent to the tray intake.
 const byRole=new Map<string,number[]>();
 const pieces:TrayDrop[]=[];
 // Keep all rings inside the brush opening until their lowest jackets
 // have cleared the roof. A common height correction preserves spacing.
 const width=new T.Vector3(axis.z,0,-axis.x);
 const inset=width.dot(start.clone().sub(obstacles.roofSlots.get(rackId)!.center));
 const correction=strands[0].map((_,j)=>{
  let rise=0;
  for(const points of strands){
   const p=points[j];
   // Keep room for a taller cabinet next door until the branch has cleared the roof.
   const offset=width.dot(p)-width.dot(start);
   if(Math.abs(offset)+radius>.022&&Math.sign(inset)===Math.sign(offset))p.addScaledVector(width,Math.sign(offset)*(.022-radius)-offset);
   if(Math.abs(width.dot(p)-width.dot(start))+radius>.0147)rise=Math.max(rise,roof+.014-p.y);
  }
  return rise;
 });
 for(let j=1;j<correction.length-1;j++){
  const bias=Math.max(0,...correction.slice(Math.max(0,j-4),j+5).map((r,i)=>r-.004*Math.abs(i-Math.min(4,j))));
  if(bias)for(const points of strands)points[j].y+=bias;
 }
 const lift=strands[0].map((_,i)=>strands.reduce((sum,s)=>sum+s[i].y,0)/count);
 for(const [i,points] of strands.entries()){
  const slot=landing[i],shift=slot.point.clone().sub(points.at(-1)!);
  for(const [j,p] of points.entries())p.addScaledVector(shift,T.MathUtils.smoothstep(lift[j],roof+envelope+.015,target.y-.12));
  const role=slot.fabricKey??'';
  const indices=byRole.get(role)??[];indices.push(i);byRole.set(role,indices);
  const trace=new T.CurvePath<Point>();
  for(let j=1;j<points.length;j++)trace.add(new T.LineCurve3(points[j-1],points[j]));
  pieces.push({rackId,path:trace,radius:slot.radius,count:1});
 }
 // Start with the compact section at the slot. If an outer strand meets a
 // power tap, shift the whole lift towards the data side, then recheck it.
 let previous=0,clear=false;
 for(const move of [0,.03,.06,.095,.13,-.035]){
  if(move!==previous)for(const points of strands)for(const [j,p] of points.entries()){
   const y=lift[j];
   const weight=T.MathUtils.smoothstep(y,roof+.014,roof+.091)*(1-T.MathUtils.smoothstep(y,target.y-.148,target.y-.022));
   p.addScaledVector(axis,(move-previous)*weight);
  }
  previous=move;
  clear=pieces.every(piece=>!obstacles.hit(piece.path,piece.radius,rackId));
  if(clear)break;
 }
 if(!clear)return false;
 // A loose lead settles below the straight chord. Pin the brush bend
 // and straight guide entry, and lower only the free span. Retain the
 // original route if the added slack would touch adjacent hardware.
 if(count<=8){
  const original=strands.map(line=>line.map(p=>p.y));
  const span=Math.hypot(start.x-target.x,start.z-target.z);
  const slack=Math.min(.042,span*.14,Math.max(0,target.y-roof-.16)*.12);
  for(const scale of [1,.5,0]){
   for(const [i,line] of strands.entries())for(const [j,p] of line.entries()){
    const y=original[i][j];
    const t=T.MathUtils.clamp((y-roof-.025)/(target.y-roof-.145),0,1);
    p.y=y-scale*slack*16*t*t*(1-t)*(1-t);
   }
   if(pieces.every(piece=>!obstacles.hit(piece.path,piece.radius,rackId)))break;
  }
 }
 // Nominate strap stations on the smooth centreline; take the actual
 // sections of individual strands when wrapping those stations.
 pieces[0].stations=path;
 drops.push(...pieces);
 for(const [role,indices] of byRole){
  const pool=ends.filter(e=>e.group.fabricKey===role);
  if(!pool.length)continue;
  const n=Math.max(pool.length,indices.length);
  const choices=Array.from({length:n},(_,k)=>pool[k%pool.length]);
  const assignments=n>TRAY_STRAND_LIMIT*2?choices:
    match(Array.from({length:n},(_,k)=>starts[indices[k%indices.length]]),choices);
  for(let k=0;k<n;k++){
   const i=indices[k%indices.length],lead=assignments[k];
   // Shared cages and capped samples have different populations. Branch
   // once at the manager, never duplicate a trunk or leave a lead hanging.
   const points=k<indices.length?strands[i]:[starts[i]];
   const radius=landing[i].radius;
   // Include the approach inside the brush in the solve. A high OOB
   // port may still be turning across the last few rows of the bundle.
   // Leave the common manager and the guide slot pinned.
   if(arm.outlets&&k>=indices.length)continue;
   const lower=points[0].y-.10;
   const approach=[points[0]];
   join(approach,lead.point);
   const prefix=approach.slice(0,-1);
   if(k<indices.length&&prefix.length&&prefix[0].y<lower){
    const cut=approach.findIndex(p=>p.y>=lower);
    const a=approach[cut-1],b=approach[cut];
    const start=a.clone().lerp(b,(lower-a.y)/(b.y-a.y));
    const inside=prefix.splice(cut);
    if(!inside.length)for(let n=1;n<5;n++)inside.push(start.clone().lerp(b,n/5));
    points.unshift(start,...inside);
   }
   // Additional leads share the entry ring. Build them only after that
   // ring has settled so no branch ends at its former position.
   branches.finish.push(()=>{
    if(arm.outlets)arm.outlets.push(points[0]);
    else points.unshift(...prefix);
    if(points.length>1)lead.tubes.push(tube(points,radius,lead.radials));
   });
   if(k>=indices.length)continue;
   const limits=points.map(p=>{
    const box=new T.Box3().setFromCenterAndSize(p,new T.Vector3(.12,.12,.12));
    if(p.y>roof+radius+.003)box.min.y=roof+radius+.002;
    else{
     const dim=Math.abs(width.x)>.5?'x':'z';
     box.min[dim]=start[dim]-.0146+radius;box.max[dim]=start[dim]+.0146-radius;
    }
    return box;
   });
   obstacles.constrain(points,limits,radius,rackId);
   branches.sweeps.push({points,radius,limits});
  }
 }
 return true;
}

/** Partition a guide by cabinet face and side. Keep source run identities
 * when partitioning, even when several logical runs share a tray sweep. */
export function dressGuide(rackId:string,ends:ManagerEnd[],slots:Slot[],obstacles:CableObstacles,drops:TrayDrop[],transition?:{level:number;wraps:T.BufferGeometry[]}){
 const opening=obstacles.roofSlots.get(rackId),roof=obstacles.roofSkins.get(rackId);
 if(!opening||roof===undefined)return slots.length;
 const branches:Branches={sweeps:[],finish:[]};
 const arms=new Map<string,Arm>(),byRun=new Map<string,Arm[]>();
 for(const lead of ends){
  const p=lead.manager.clone(),d=p.clone().sub(opening.center);
  const key=[Math.sign(d.dot(opening.axis)),Math.sign(d.x*opening.axis.z-d.z*opening.axis.x)].join('/');
  const arm=arms.get(key)??{ends:[],slots:[],start:p.setY(roof-.055)};
  arm.ends.push(lead);arms.set(key,arm);
  const id=lead.group.runId!;
  const list=byRun.get(id)??[];list.push(arm);byRun.set(id,list);
 }
 const splits=new Map<string,{slots:Slot[];choices:{arm:Arm;point:Point}[]}>();
 const runs=new Map<readonly string[],Slot[]>();
 for(const slot of slots){const list=runs.get(slot.runIds)??[];list.push(slot);runs.set(slot.runIds,list);}
 let failures=0;
 for(const [ids,list] of runs){
  let candidates=ids.flatMap(id=>byRun.get(id)??[]);
  if(!candidates.length)candidates=Array.from(arms.values()).filter(a=>a.ends.some(e=>e.group.fabricKey===list[0].fabricKey));
  if(!candidates.length){failures+=list.length;continue;}
  // A capped run may otherwise select only one bank when its source
  // rows alternate sides at exactly the sampling interval.
  const banks=[...new Set(candidates)];
  const choices=Array.from({length:list.length},(_,i)=>{
   const arm=list.length<candidates.length&&i<banks.length?banks[i]:candidates[Math.floor(i*candidates.length/list.length)];
   return {arm,point:arm.start};
  });
  // A run that uses both banks can leave from either one. Sort its
  // samples with other runs that share exactly those banks, so the
  // two arms meet side by side instead of weaving across one another.
  const key=[list[0].fabricKey,...banks.map(b=>b.start.toArray().join(',')).sort()].join('/');
  const group=splits.get(key)??{slots:[],choices:[]};
  group.slots.push(...list);group.choices.push(...choices);
  splits.set(key,group);
 }
 for(const {slots:list,choices} of splits.values()){
  match(list.map(s=>s.point),choices).forEach(({arm},i)=>arm.slots.push(list[i]));
 }
 for(const arm of arms.values()){
  const {ends,slots}=arm;
  if(!slots.length){failures++;continue;}
  const outlets:Point[]|undefined=transition?[]:undefined;
  const direction=arm.start.clone().sub(opening.center).dot(opening.axis)>0?-1:1;
  const along=opening.axis.clone().multiplyScalar(direction);
  slots.sort((a,b)=>along.dot(a.point)-along.dot(b.point));
  const bundles=entryBundles(slots);
  const chunks=bundles.length;
  const allocations=new Map<string,number[]>(),next=new Map<string,number>();
  bundles.forEach(({members},j)=>members.forEach(slot=>{
   const role=slot.fabricKey??'',valid=allocations.get(role)??[];
   valid.push(j);
   allocations.set(role,valid);
  }));
  const membersByChunk=Array.from({length:chunks},():ManagerEnd[]=>[]);
  for(const e of ends){
   const role=e.group.fabricKey,valid=allocations.get(role);
   if(!valid){failures++;continue;}
   const i=next.get(role)??0;
   membersByChunk[valid[i%valid.length]].push(e);
   next.set(role,i+1);
  }
  for(let j=0;j<chunks;j++){
   const {members:subset,distance}=bundles[j];
   const start=arm.start.clone().addScaledVector(along,distance);
   const members=membersByChunk[j];
   for(const role of new Set(subset.map(s=>s.fabricKey)))if(!members.some(e=>e.group.fabricKey===role)){
    const lead=ends.find(e=>e.group.fabricKey===role);
    if(lead)members.push(lead);
   }
   const placed=[0,-.04,.06,-.105].some(offset=>routeArm(rackId,{
    start:start.clone().addScaledVector(along,offset),slots:subset,ends:members.length?members:ends,outlets
   },obstacles,drops,branches));
   if(!placed)failures+=subset.length;
  }
  if(outlets&&transition)branches.finish.push(()=>{
   if(outlets.length)transition.wraps.push(transitionWrap(ends.map(e=>e.point.clone().setY(transition.level)),outlets));
  });
 }
 separateSweeps(branches.sweeps,'jacket');
 if(transition){
  // Sample the vertical order at the top of the manager. Repack the
  // exposed ends in that plane; cutting a curved bundle can otherwise
  // leave neighbouring rings touching even when the lift is clear.
  const y=roof-.026,exits:Sweep[]=[];
  for(const {points,radius,limits} of branches.sweeps){
   const cut=points.findIndex(p=>p.y>y);
   if(cut<=0||!limits)continue;
   const a=points[cut-1],b=points[cut];
   points.splice(0,cut,a.clone().lerp(b,(y-a.y)/(b.y-a.y)));
   const boxes=limits.slice(cut-1,cut+24).map(box=>box.clone());
   boxes[0].min.y=boxes[0].max.y=y;
   for(const box of boxes.slice(1))box.min.y=Math.max(box.min.y,y+.0005);
   exits.push({points:points.slice(0,boxes.length),radius,limits:boxes,slidingStart:true});
  }
  separateSweeps(exits,'jacket');
 }
 for(const finish of branches.finish)finish();
 return failures;
}

/** A controller with a planning coordinate has no modelled socket.
 * Carry the planned patch around the side channel to its marker. */
export function managementPath(start:Point,group:RackCableGroup,obstacles:CableObstacles){
 const opening=obstacles.roofSlots.get(group.rackId),peer=group.plannedPeer;
 if(!opening||!peer)return;
 const target=world(peer.position),axis=opening.axis;
 const rear=target.clone().addScaledVector(axis,-.045);
 const side=start.clone().addScaledVector(axis,rear.clone().sub(start).dot(axis));
 const offset=target.clone().sub(opening.center).cross(axis).y;
 side.y=start.y-.06-offset*.32;
 const corner=side.clone().setY(target.y+.045+Math.abs(offset)*.4);
 const path=roundedPath([start,side,corner,rear,target],.036);
 if(!obstacles.hit(path,group.termination.radiusM,group.rackId))return path;
}

// Standalone management coordinates are planning markers. Route to the rear
// of the cabinet without adding a fictitious socket or a BOM termination.
export function markerLead(target:Vec3,rotation:number,width:number,depth:number,center:{x:number;y:number},
  rackId:string,slot:Slot,obstacles:CableObstacles,deck?:number){
 const a=rotation*Math.PI/180,front=new T.Vector3(-Math.sin(a),0,-Math.cos(a));
 const right=new T.Vector3(Math.cos(a),0,-Math.sin(a));
 const end=world(target),origin=new T.Vector3(center.x,end.y,-center.y);
 const offset=end.clone().sub(origin).dot(right);
 const rear=end.clone().addScaledVector(front,-.036);
 if(obstacles.roofSlots.has(rackId)){
  const side=Math.sign(offset)||1;
  const manager=origin.clone().addScaledVector(right,side*(width/2-.0295)).addScaledVector(front,-depth/2+.18);
  manager.y+=.075;
  const corner=manager.clone().addScaledVector(front,-.216);
  const lead=roundedPath([end,rear,corner,manager],.028);
  if(!obstacles.hit(lead,slot.radius,rackId))return {lead,manager};
 }else{
  // Existing plant routes stop at the top surface. Run the management
  // lead along the top and down the rear face, clear of the water ports.
  // A vendor cabinet can have a service envelope above the actual
  // lid. Approach the tray lead from below, resting on the flange deck.
  const height=deck!==undefined&&slot.point.y-deck>.075?deck+slot.radius+.001:slot.point.y+.018;
  for(const shift of [0,.14,-.14,.25,-.25]){
   const above=rear.clone().setY(height).addScaledVector(right,shift);
   const top=slot.point.clone().addScaledVector(right,shift).setY(above.y);
   const lead=roundedPath([end,rear,above,top,slot.point],.032);
   if(!obstacles.hit(lead,slot.radius,rackId))return {lead};
  }
 }
}
