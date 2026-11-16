import * as T from 'three';
import {resolveCatalog,type Project,type Vec3} from '@aidc/core';
import type {PhysicalRackJacket} from './physicalRackJackets.ts';
import {physicalJacketLead,physicalJacketPath} from './cableGeometry.ts';
import type {CableReservationSegment as Segment} from './cableReservations.ts';
import {FanSampleCache,FanReservationSpace} from './fanSampleCache.ts';
const flatten=(c:T.Curve<T.Vector3>):T.Curve<T.Vector3>[]=>c instanceof T.CurvePath?c.curves.flatMap(flatten):[c];
const v=(p:Vec3)=>new T.Vector3(p.x,p.z,-p.y);
function bendFits(curves:readonly T.Curve<T.Vector3>[],radius:number){
 const e=1e-4;for(const c of curves){if(c instanceof T.LineCurve3)continue;for(let k=1;k<24;k++){const t=k/24,a=c.getPoint(t-e),b=c.getPoint(t),d=c.getPoint(t+e),first=d.clone().sub(a).multiplyScalar(.5/e),second=d.clone().add(a).addScaledVector(b,-2).multiplyScalar(1/e**2),cross=first.clone().cross(second).length();if(cross>1e-10&&first.length()**3/cross<radius*5.2)return false;}}return true;
}
type FanPlan={key:string;out:Vec3;guide:Vec3;fits:boolean;waypoints?:Vec3[]};
type FanCandidate={out:Vec3;guide:Vec3;samples:Segment[];waypoints?:Vec3[]};
export interface ServiceFanSearch {modes:readonly (0|1|2|3|4)[];smallSteps:number;largeSteps:number;sampleCache?:{decodedLimit:number;compactAfterSegments:number}}
const DEFAULT_SERVICE_FAN_SEARCH:ServiceFanSearch={modes:[3,2,0,1,4],smallSteps:300,largeSteps:600};
const cache=new Map<string,FanPlan[]>();
/** Reserve planar service fans against real jacket capsules. The socket,
 * diameter, inner return and outer riser are fixed. Failed fans remain visible
 * and are included in the whole-jacket audit; this does not certify supports. */
function planLocalFans(project:Project,jackets:Iterable<PhysicalRackJacket>,categories:readonly string[],search:ServiceFanSearch){
 const summaries:{rackId:string;variables:number;zeroDomains:number;minimumCandidates:number;maximumCandidates:number;failed:number;strategies:{mode:number;score:number;failed:number;milliseconds:number}[];pairedRepairs:number;searchSteps:number}[]=[],byRack=new Map<string,PhysicalRackJacket[]>(),catalog=resolveCatalog(project),racks=new Map(project.equipment.map(r=>[r.id,r]));
 for(const j of jackets){const rack=racks.get(j.group.rackId);if(!rack||!categories.includes(catalog.items.get(rack.catalogId)?.category??''))continue;const list=byRack.get(j.group.rackId)??[];list.push(j);byRack.set(j.group.rackId,list);}
 for(const [id,all]of byRack){
  const rack=racks.get(id)!,item=catalog.items.get(rack.catalogId)!,members=all.filter(j=>j.group.routing!=='local'&&!j.serviceArcHandleM&&j.leadGuides?.length===4);if(!members.length)continue;
  const key=JSON.stringify([item.category,search,item.dims,all.map(j=>[j.key,j.radiusM,j.group.routing,j.group.rotationDeg,j.group.routing==='local'?j.points:j.points.slice(0,4),j.leadGuides,j.managerFits,j.serviceFits,j.localCord])]),hit=cache.get(key);
  const apply=(records:FanPlan[])=>{const map=new Map(all.map(j=>[j.key,j]));for(const r of structuredClone(records)){const j=map.get(r.key)!;j.points[1]=r.out;j.leadGuides![0]=r.guide;j.fanWaypoints=r.waypoints;j.fanFits=r.fits;}};
  if(hit){cache.delete(key);cache.set(key,hit);apply(hit);continue;}
  if(members.every(j=>!j.managerFits||j.serviceFits===false)){
   for(const j of members)j.fanFits=false;
   summaries.push({rackId:id,variables:members.length,zeroDomains:members.length,minimumCandidates:0,maximumCandidates:0,failed:members.length,strategies:[],pairedRepairs:0,searchSteps:0});continue;
  }
  const angle=rack.rotationDeg*Math.PI/180,c=Math.cos(angle),s=Math.sin(angle),local=(p:Vec3)=>({x:c*(p.x-rack.position.x)+s*(p.y-rack.position.y),d:-s*(p.x-rack.position.x)+c*(p.y-rack.position.y),z:p.z}),world=(p:{x:number;d:number;z:number}):Vec3=>({x:rack.position.x+c*p.x-s*p.d,y:rack.position.y+s*p.x+c*p.d,z:p.z});
  const sampleCache=new FanSampleCache(search.sampleCache?.decodedLimit,search.sampleCache?.compactAfterSegments),base=new Map(members.map(j=>[j.key,{out:{...j.points[1]},guide:{...j.leadGuides![0]}}])),fixed=new FanReservationSpace(sampleCache);
  for(const j of all){
   const origin=v(j.points[0]),axis=v(j.points[1]).sub(origin).normalize();fixed.add(fixed.sample([new T.LineCurve3(origin,origin.clone().addScaledVector(axis,.007))],j.key,j.radiusM)!);
   if(j.group.routing==='local')fixed.add(fixed.sample(flatten(physicalJacketPath(j)),j.localCord?.id??j.key,j.radiusM)!);
   else{const curves=flatten(physicalJacketLead(j)),top=Math.max(j.points[3].z,(rack.elevation??0)+item.dims.h+.05);fixed.add(fixed.sample([...curves.slice(-2),new T.LineCurve3(v(j.points[3]),v({...j.points[3],z:top}))],j.key,j.radiusM)!);}
  }
  const candidates=new Map<string,FanCandidate[]>();
  for(const j of members){
   const port=local(j.points[0]),guide=local(j.leadGuides![0]),approach=local(j.leadGuides![1]),face=Math.cos((j.group.rotationDeg-rack.rotationDeg)*Math.PI/180)>=0?1:-1,min=Math.max(port.d*face+.035,approach.d*face+.035),max=item.dims.d/2-j.radiusM-.002,pitch=2*j.radiusM+.00075,choices:FanCandidate[]=[];
   const shapes=[undefined,{x:guide.x,z:port.z},{x:port.x,z:guide.z},...(Math.abs(port.x)>.09?[{x:port.x-Math.sign(port.x)*.065,z:(port.z+guide.z)/2-.025}]:[])];
   if(j.serviceFits!==false&&j.managerFits)for(let depth=min;depth<=max+1e-9;depth+=pitch)for(const shape of shapes){
    j.points[1]=world({...port,d:depth*face});j.leadGuides![0]=world({...guide,d:depth*face});j.fanWaypoints=shape?[world({...shape,d:depth*face})]:undefined;const curves=flatten(physicalJacketLead(j)).slice(0,-2),samples=fixed.sample(curves,j.key,j.radiusM,true);if(samples&&bendFits(curves,j.radiusM))choices.push(sampleCache.wrap({out:{...j.points[1]},guide:{...j.leadGuides![0]},waypoints:structuredClone(j.fanWaypoints)},samples));
   }
   candidates.set(j.key,choices);const original=base.get(j.key)!;j.points[1]={...original.out};j.leadGuides![0]={...original.guide};delete j.fanWaypoints;
  }
  const solve=(mode:number)=>{
   apply(members.map(j=>({key:j.key,...base.get(j.key)!,fits:false})));const space=fixed.fork(),placed=new Map<string,Segment[]>(),selected=new Map<string,FanCandidate>();
   const outer=(a:PhysicalRackJacket,b:PhysicalRackJacket)=>Math.abs(local(b.points[0]).x)-Math.abs(local(a.points[0]).x)||b.points[0].z-a.points[0].z;
   const order=[...members].sort((a,b)=>mode===3?a.points[0].z-b.points[0].z||outer(a,b):mode===4?Math.abs(local(a.points[0]).x)-Math.abs(local(b.points[0]).x)||a.points[0].z-b.points[0].z:mode===2?candidates.get(a.key)!.length-candidates.get(b.key)!.length||outer(a,b):mode===1?outer(a,b):b.points[0].z-a.points[0].z||outer(a,b));
   const choose=(j:PhysicalRackJacket,initial=selected.get(j.key))=>{let best=initial,cost=initial?space.conflicts(initial.samples).size:Infinity;for(const choice of candidates.get(j.key)!){if(!cost)break;const next=space.conflicts(choice.samples,cost).size;if(next<cost){cost=next;best=choice;}}return best;};
   const setChoice=(j:PhysicalRackJacket,choice:NonNullable<ReturnType<typeof choose>>)=>{j.points[1]={...choice.out};j.leadGuides![0]={...choice.guide};j.fanWaypoints=structuredClone(choice.waypoints);selected.set(j.key,choice);placed.set(j.key,choice.samples);space.add(choice.samples);};
   for(const j of order){
    const choice=choose(j);if(choice)setChoice(j,choice);else{const b=base.get(j.key)!;j.points[1]={...b.out};j.leadGuides![0]={...b.guide};const samples=space.sample(flatten(physicalJacketLead(j)).slice(0,-2),j.key,j.radiusM)!;placed.set(j.key,samples);space.add(samples);}
   }
   for(let pass=0;pass<4;pass++){let changed=0;const degree=new Map(order.map(j=>[j.key,space.conflicts(placed.get(j.key)!).size])),repair=[...order].sort((a,b)=>degree.get(b.key)!-degree.get(a.key)!);for(const j of repair){const old=selected.get(j.key);if(!old||space.clearList(old.samples))continue;space.remove(old.samples);const next=choose(j,old)!;setChoice(j,next);if(next!==old)changed++;}if(!changed)break;}
   const collect=()=>{const records=members.map(j=>({key:j.key,out:{...j.points[1]},guide:{...j.leadGuides![0]},waypoints:structuredClone(j.fanWaypoints),fits:!!selected.get(j.key)&&j.managerFits&&j.serviceFits!==false&&space.clearList(placed.get(j.key)!)}));return{records,failed:records.filter(r=>!r.fits).length,score:members.reduce((sum,j)=>sum+space.conflicts(placed.get(j.key)!).size,0)};};
   return{...collect(),space,placed,selected,order,setChoice,collect};
  };
  const strategies:{mode:number;score:number;failed:number;milliseconds:number}[]=[];
  const trial=(mode:number)=>{const start=performance.now(),result=solve(mode);strategies.push({mode,score:result.score,failed:result.failed,milliseconds:performance.now()-start});return result;};
  let best=trial(search.modes[0]);for(const mode of search.modes.slice(1))if(best.failed){const alternative=trial(mode);if(alternative.score<best.score||alternative.score===best.score&&alternative.failed<best.failed){best.space.dispose();best=alternative;}else alternative.space.dispose();}
  apply(best.records);
  // A single move can be trapped by another fan occupying its only free
  // plane. Move that one blocker as well, accepting only two clear prefixes.
  // Every accepted pair strictly removes contacts; failed alternatives restore
  // both original reservations and leave their visible geometry unchanged.
  const membersByKey=new Map(members.map(j=>[j.key,j]));let pairedRepairs=0;
  for(let pass=0;pass<2;pass++){
   let changed=0;
   for(const j of best.order){
    const old=best.selected.get(j.key);if(!old||best.space.clearList(old.samples))continue;
    best.space.remove(old.samples);let repaired=false;
    for(const next of candidates.get(j.key)!){
     const blockers=best.space.conflicts(next.samples,2);
     if(!blockers.size){best.setChoice(j,next);repaired=true;break;}
     if(blockers.size!==1)continue;
     const otherKey=blockers.values().next().value!,other=membersByKey.get(otherKey),otherOld=best.selected.get(otherKey);if(!other||!otherOld)continue;
     best.space.remove(otherOld.samples);best.space.add(next.samples);
     const replacement=candidates.get(otherKey)!.find(choice=>best.space.clearList(choice.samples));
     best.space.remove(next.samples);
     if(replacement){best.setChoice(j,next);best.setChoice(other,replacement);repaired=true;pairedRepairs++;break;}
     best.space.add(otherOld.samples);
    }
    if(repaired)changed++;else best.space.add(old.samples);
   }
   if(!changed)break;
  }
  // Deterministic weighted min-conflicts can escape a plateau requiring more
  // than two simultaneous moves. Retain the best actual contact score and
  // restore it afterwards, so exploration never makes the visible result worse.
  let retained=new Map(best.selected),retainedScore=best.collect().score,currentScore=retainedScore,seed=0x53a9;
  const weights=new Map<string,number>(),pairKey=(a:string,b:string)=>a<b?JSON.stringify([a,b]):JSON.stringify([b,a]),random=()=>{seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;return(seed>>>0)/4294967296;},conflicts=new Map(members.map(j=>[j.key,best.space.conflicts(best.placed.get(j.key)!)]));let searchSteps=0;
  for(let step=0;step<(members.length<100?search.smallSteps:search.largeSteps)&&retainedScore;step++){
   const active=members.filter(j=>best.selected.has(j.key)&&conflicts.get(j.key)!.size);
   if(!active.length)break;searchSteps++;const j=active[Math.floor(random()*active.length)],old=best.selected.get(j.key)!,oldOthers=conflicts.get(j.key)!,oldCount=oldOthers.size;
   if(step%20===19)for(const[a,others]of conflicts)for(const b of others)if(a<b){const key=pairKey(a,b);weights.set(key,(weights.get(key)??1)+1);}
   best.space.remove(old.samples);let chosen=old,chosenOwners=new Set<string>(),cost=Infinity,ties=0;
   for(const choice of candidates.get(j.key)!){const owners=best.space.conflicts(choice.samples),next=[...owners].reduce((sum,other)=>sum+(weights.get(pairKey(j.key,other))??1),0);if(next<cost){cost=next;ties=1;chosen=choice;chosenOwners=owners;}else if(next===cost&&random()<1/++ties){chosen=choice;chosenOwners=owners;}}
   best.setChoice(j,chosen);currentScore+=2*(chosenOwners.size-oldCount);
   for(const other of oldOthers)conflicts.get(other)?.delete(j.key);conflicts.set(j.key,chosenOwners);for(const other of chosenOwners)conflicts.get(other)?.add(j.key);
   if(currentScore<retainedScore){retainedScore=currentScore;retained=new Map(best.selected);}
  }
  for(const choice of best.selected.values())best.space.remove(choice.samples);
  for(const j of members){const choice=retained.get(j.key);if(choice)best.setChoice(j,choice);}
  Object.assign(best,best.collect());
  const sizes=[...candidates.values()].map(c=>c.length);summaries.push({rackId:id,variables:members.length,zeroDomains:sizes.filter(n=>!n).length,minimumCandidates:Math.min(...sizes),maximumCandidates:Math.max(...sizes),failed:best.failed,strategies,pairedRepairs,searchSteps});
  apply(best.records);cache.set(key,structuredClone(best.records));if(cache.size>48)cache.delete(cache.keys().next().value!);
  best.space.dispose();fixed.dispose();sampleCache.clear();
 }
 return summaries;
}

/** Solve in cabinet coordinates. A one-nanometre planning grid removes matrix
 * roundoff from discrete candidate choices and lets identical rack geometry
 * reuse its plan. Source sockets, source points and physical identities are
 * never replaced by these planning coordinates. */
export function packRackServiceFans(project:Project,jackets:Iterable<PhysicalRackJacket>,categories:readonly string[],search:ServiceFanSearch=DEFAULT_SERVICE_FAN_SEARCH){
 if(!search.modes.length||![search.smallSteps,search.largeSteps].every(n=>Number.isInteger(n)&&n>=0))throw new RangeError('Invalid service-fan search');
 const catalog=resolveCatalog(project),racks=new Map(project.equipment.map(r=>[r.id,r])),byRack=new Map<string,PhysicalRackJacket[]>(),summaries:ReturnType<typeof planLocalFans>=[];
 for(const j of jackets){const rack=racks.get(j.group.rackId);if(!rack||!categories.includes(catalog.items.get(rack.catalogId)?.category??''))continue;const all=byRack.get(rack.id)??[];all.push(j);byRack.set(rack.id,all);}
 for(const[id,all]of byRack){
  const rack=racks.get(id)!,angle=rack.rotationDeg*Math.PI/180,c=Math.cos(angle),s=Math.sin(angle),elevation=rack.elevation??0,snap=(n:number)=>Math.round(n*1e9)/1e9;
  const local=(p:Vec3):Vec3=>({x:snap(c*(p.x-rack.position.x)+s*(p.y-rack.position.y)),y:snap(-s*(p.x-rack.position.x)+c*(p.y-rack.position.y)),z:snap(p.z-elevation)}),world=(p:Vec3):Vec3=>({x:rack.position.x+c*p.x-s*p.y,y:rack.position.y+s*p.x+c*p.y,z:p.z+elevation});
  const planning=all.map((j,i):PhysicalRackJacket=>({...j,key:JSON.stringify([i,local(j.group.socketPoint),j.group.termination.form]),group:{...j.group,rotationDeg:(j.group.rotationDeg-rack.rotationDeg+360)%360},points:j.points.map(local),leadGuides:j.leadGuides?.map(local),localCord:j.localCord?{...j.localCord,controls:j.localCord.controls.map(local)}:undefined}));
  const localProject:Project={...project,equipment:[{...rack,position:{x:0,y:0},rotationDeg:0,elevation:0}]};
  summaries.push(...planLocalFans(localProject,planning,categories,search));
  for(const[i,plan]of planning.entries())if(plan.fanFits!==undefined){const j=all[i];j.points[1]=world(plan.points[1]);j.leadGuides![0]=world(plan.leadGuides![0]);j.fanWaypoints=plan.fanWaypoints?.map(world);j.fanFits=plan.fanFits;}
 }
 return summaries;
}
