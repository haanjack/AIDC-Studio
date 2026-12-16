import * as T from 'three';
import {resolveCatalog,type CatalogItem,type Project,type Vec3} from '@aidc/core';
import type {PhysicalRackJacket} from './physicalRackJackets.ts';
import {physicalRackCords} from './cableGeometry.ts';
import {CableReservations,type CableReservationSegment} from './cableReservations.ts';

const PROFILE='capsule-reserved-composite/1' as const;
type Cubic=T.CubicBezierCurve3;
type Pair={id:string;a:PhysicalRackJacket;b:PhysicalRackJacket};
type Candidate={curves:Cubic[];samples:CableReservationSegment[];points:T.Vector3[];length:number};
type Plan=Pair&{candidates:Candidate[]};
type Record={id:string;a:string;b:string;segments:Vec3[][]};
type Cached={records:Record[];complete:boolean;branches:number;probes:number};
const cache=new Map<string,Cached>(),v=(p:Vec3)=>new T.Vector3(p.x,p.z,-p.y),plain=(p:T.Vector3):Vec3=>({x:p.x,y:-p.z,z:p.y});
const flatten=(c:T.Curve<T.Vector3>):T.Curve<T.Vector3>[]=>c instanceof T.CurvePath?c.curves.flatMap(flatten):[c];

/** Generic planning radius, not a manufacturer cable rating. Include curve ends
 * and avoid allocating temporary vectors at every curvature sample. */
function bendFits(curves:Cubic[],radius:number){
 const minimum2=(radius*5.3)**2;
 for(const c of curves){
  const a=c.v3.clone().addScaledVector(c.v2,-3).addScaledVector(c.v1,3).sub(c.v0).multiplyScalar(3),b=c.v0.clone().addScaledVector(c.v1,-2).add(c.v2).multiplyScalar(6),d=c.v1.clone().sub(c.v0).multiplyScalar(3);
  for(let i=0;i<=100;i++){
   const t=i/100,x=(a.x*t+b.x)*t+d.x,y=(a.y*t+b.y)*t+d.y,z=(a.z*t+b.z)*t+d.z,xx=2*a.x*t+b.x,yy=2*a.y*t+b.y,zz=2*a.z*t+b.z,speed2=x*x+y*y+z*z,cross2=(y*zz-z*yy)**2+(z*xx-x*zz)**2+(x*yy-y*xx)**2;
   if(speed2<1e-18||speed2**3<minimum2*cross2)return false;
  }
 }
 return true;
}

function candidates(pair:Pair,item:CatalogItem,space:CableReservations){
 const p=v(pair.a.points[0]),q=v(pair.b.points[0]),n=v(pair.a.points[1]).sub(p).normalize(),nq=v(pair.b.points[1]).sub(q).normalize(),radius=pair.a.radiusM,face=Math.sign(-p.z)||1,minD=Math.min(-p.z*face,-q.z*face),limit=item.dims.d/2-radius-.002,room=limit-Math.max(-p.z*face,-q.z*face),delta=q.clone().sub(p),axis=delta.clone().addScaledVector(n,-delta.dot(n)).normalize(),out:Candidate[]=[],shapes=new Set<string>();let probes=0;
 const inside=(curves:Cubic[])=>curves.every(c=>[c.v0,c.v1,c.v2,c.v3].every(p=>Math.abs(p.x)+radius<item.dims.w/2-.015&&-p.z*face<=limit&&-p.z*face>=minD-1e-9&&p.y>radius&&p.y<item.dims.h-radius));
 if(room<.015||axis.lengthSq()<.5)return{candidates:out,probes};
 const add=(curves:Cubic[])=>{
  probes++;const shape=curves.length>1?curves.slice(0,-1).map(c=>{const tangent=c.v3.clone().sub(c.v2).normalize();return[...c.v3.toArray().map(v=>Math.round(v/.008)),...tangent.toArray().map(v=>Math.round(v/.25))].join(',');}).join('|'):undefined;
  if(shape&&shapes.has(shape)||!inside(curves))return;
  if(!bendFits(curves,radius))return;
  const samples=space.sample(curves,pair.id,radius,true);if(!samples)return;
  const path=new T.CurvePath<T.Vector3>();curves.forEach(c=>path.add(c));const points=path.getPoints(12);
  if(out.some(c=>c.points.every((p,i)=>p.distanceTo(points[i])<.003)))return;
  out.push({curves,samples,points,length:path.getLength()});if(shape)shapes.add(shape);
 };
 if(pair.a.localCord)add([new T.CubicBezierCurve3(...pair.a.localCord.controls.map(v) as [T.Vector3,T.Vector3,T.Vector3,T.Vector3])]);
 const handles=[.035,.05,.07,.09,.12,.145].filter(h=>h<room);
 for(const ha of handles)for(const hb of handles)add([new T.CubicBezierCurve3(p,p.clone().addScaledVector(n,ha),q.clone().addScaledVector(nq,hb),q)]);
 const compact=()=>{
  fallback:for(const t of [.75,.5,.25])for(const dz of [0,.015,-.015,.03,-.03,.06,-.06])for(const depth of [.04,.06,.08,.1,.12,.14].filter(d=>d<room))for(const dx of [0,.025,-.025])for(const ha of handles)for(const hb of handles)for(const hm of [.025,.04,.06,.085]){
   if(probes>180000)break fallback;
   const mid=p.clone().lerp(q,t).addScaledVector(n,depth);mid.x+=dx;mid.y+=dz;
   add([new T.CubicBezierCurve3(p,p.clone().addScaledVector(n,ha),mid.clone().addScaledVector(axis,-hm),mid),new T.CubicBezierCurve3(mid,mid.clone().addScaledVector(axis,hm),q.clone().addScaledVector(nq,hb),q)]);
   if(out.length>=4)break fallback;
  }
 };
 // Short, mostly vertical patches can fit a compact elbow while separate
 // axial escapes consume their available height. Try that family first.
 if(!out.length&&delta.length()<.13&&Math.abs(delta.y)>delta.length()*.85){compact();if(out.length)return{candidates:out.sort((a,b)=>a.length-b.length),probes};}
 const escapes=(start:T.Vector3,normal:T.Vector3,sign:number)=>{
  const choices:{curve:Cubic;end:T.Vector3;cost:number}[]=[];
  for(const length of [.025,.035,.045,.055,.07,.09])for(const dz of [0,.008,-.008,.016,-.016,.024,-.024,.032,-.032])for(const dx of [0,.012,-.012]){
   const end=start.clone().addScaledVector(normal,length);end.x+=dx;end.y+=dz;if(end.clone().sub(start).dot(axis)*sign<-.0001)continue;
   const curve=new T.CubicBezierCurve3(start,start.clone().addScaledVector(normal,length/3),end.clone().addScaledVector(normal,-length/3),end);
   if(inside([curve])&&bendFits([curve],radius)&&space.sample([curve],pair.id,radius,true))choices.push({curve,end,cost:length+Math.abs(dx)+Math.abs(dz)});
  }
  return choices.sort((a,b)=>a.cost-b.cost);
 },escapeA=escapes(p,n,1),escapeB=escapes(q,nq,-1);
 const half=(escape:typeof escapeA[number],mid:T.Vector3,tangent:T.Vector3,normal:T.Vector3,reverse:boolean)=>{
  const start=reverse?mid:escape.end,end=reverse?escape.end:mid,first=reverse?tangent:normal,last=reverse?normal.clone().negate():tangent;
  if(end.clone().sub(start).dot(axis)<.002)return;
  for(const ha of [.015,.025,.04,.06,.085])for(const hb of [.015,.025,.04,.06,.085]){
   if(++probes>120000)return;
   const curve=new T.CubicBezierCurve3(start,start.clone().addScaledVector(first,ha),end.clone().addScaledVector(last,-hb),end);
   if(!inside([curve]))continue;const projection=[curve.v0,curve.v1,curve.v2,curve.v3].map(p=>p.dot(axis));
   if(projection.some((p,i)=>i>0&&p<projection[i-1]-1e-8))continue;
   if(bendFits([curve],radius)&&space.sample([curve],pair.id,radius,true))return curve;
  }
 };
 const initial=out.length,heights=Math.abs(delta.y)>.2?[.75,.5,.25]:[.5,.25,.75];
 escaped:for(const tilt of [1,0,.5,2])for(const tz of heights)for(const tx of [.5,.25,.75,0,1])for(const depth of [.1,.13,.07,.15]){
  if(probes>120000)break escaped;
  const mid=p.clone().lerp(q,tx).addScaledVector(n,depth);mid.y=p.y+(q.y-p.y)*tz;
  if(!space.sample([new T.LineCurve3(mid,mid)],pair.id,radius,true))continue;
  const tangent=axis.clone();tangent.x*=tilt;tangent.z*=tilt;if(tangent.lengthSq()<1e-9)continue;tangent.normalize();
  const left:Cubic[][]=[],right:Cubic[][]=[];
  for(const e of escapeA){const c=half(e,mid,tangent,n,false);if(c){left.push([e.curve,c]);if(left.length>=3)break;}}
  if(!left.length)continue;
  for(const e of escapeB){const c=half(e,mid,tangent,nq,true);if(c){right.push([c,new T.CubicBezierCurve3(e.curve.v3,e.curve.v2,e.curve.v1,e.curve.v0)]);if(right.length>=3)break;}}
  // Each midpoint and tangent gets one feasible pair of escapes. Sampling
  // many near-identical elbows can exhaust the budget on a single path.
  const count=out.length;
  spread:for(const a of left)for(const b of right){add([...a,...b]);if(out.length>count)break spread;}
  if(out.length>=initial+64)break escaped;
 }
 // A compact two-part elbow can fit where separate axial escapes cannot.
 if(!out.length)compact();
 return{candidates:out.sort((a,b)=>a.length-b.length),probes};
}

// Each candidate already clears the fixed jackets. Check each pair of
// candidates at most once and discard choices that leave a neighbour
// with no exit before branching on a dense patch panel.
function select(plans:Plan[]){
 const assigned=new Map<string,Candidate>(),compatibility=new Map<Candidate,Map<Candidate,boolean>>();
 let branches=0;
 function clears(a:Candidate,b:Candidate){
  const hit=compatibility.get(a)?.get(b)??compatibility.get(b)?.get(a);
  if(hit!==undefined)return hit;
  const space=new CableReservations();
  space.add(a.samples);
  const clear=space.clearList(b.samples),row=compatibility.get(a)??new Map<Candidate,boolean>();
  row.set(b,clear);compatibility.set(a,row);
  return clear;
 }
 function visit(remaining:Plan[]):boolean{
  if(!remaining.length)return true;
  if(++branches>1000)return false;
  let changed=true;
  while(changed){
   changed=false;
   for(const plan of remaining){
    const before=plan.candidates;
    plan.candidates=before.filter(a=>remaining.every(other=>other===plan||other.candidates.some(b=>clears(a,b))));
    if(!plan.candidates.length)return false;
    changed ||= plan.candidates.length<before.length;
   }
  }
  const [next,...rest]=remaining.sort((a,b)=>a.candidates.length-b.candidates.length);
  for(const choice of next.candidates){
   assigned.set(next.id,choice);
   if(visit(rest.map(p=>({...p,candidates:p.candidates.filter(b=>clears(choice,b))}))))return true;
   assigned.delete(next.id);
  }
  return false;
 }
 return{complete:visit(plans),assigned,branches};
}

/** Join known same-face pairs against complete neighbouring jackets. Missing or
 * shared-cage identities remain unresolved. Cabinet coordinates and a bounded
 * exact-input cache let rotations and repeated exports reuse the same plan. */
export function packNetworkLocalCords(project:Project,jackets:Iterable<PhysicalRackJacket>){
 const catalog=resolveCatalog(project),racks=new Map(project.equipment.map(r=>[r.id,r])),byRack=new Map<string,PhysicalRackJacket[]>(),summaries:{rackId:string;cords:number;planned:number;cacheHit:boolean;branches:number;probes:number}[]=[];
 for(const j of jackets){const rack=racks.get(j.group.rackId);if(!rack||catalog.items.get(rack.catalogId)?.category!=='network-rack')continue;const list=byRack.get(rack.id)??[];list.push(j);byRack.set(rack.id,list);}
 for(const[id,original]of byRack){
  if(!original.some(j=>j.serviceRoute)||!original.some(j=>j.localCord))continue;
  const rack=racks.get(id)!,item=catalog.items.get(rack.catalogId)!,angle=rack.rotationDeg*Math.PI/180,c=Math.cos(angle),s=Math.sin(angle),elevation=rack.elevation??0,snap=(n:number)=>Math.round(n*1e9)/1e9,local=(p:Vec3):Vec3=>({x:snap(c*(p.x-rack.position.x)+s*(p.y-rack.position.y)),y:snap(-s*(p.x-rack.position.x)+c*(p.y-rack.position.y)),z:snap(p.z-elevation)}),world=(p:Vec3):Vec3=>({x:rack.position.x+c*p.x-s*p.y,y:rack.position.y+s*p.x+c*p.y,z:p.z+elevation});
  const all=original.map((j,i):PhysicalRackJacket=>({...j,key:String(i),group:{...j.group,rotationDeg:(j.group.rotationDeg-rack.rotationDeg+360)%360},points:j.points.map(local),leadGuides:j.leadGuides?.map(local),fanWaypoints:j.fanWaypoints?.map(local),serviceRoute:j.serviceRoute?{...j.serviceRoute,segments:j.serviceRoute.segments.map(s=>s.map(local))}:undefined,roofRoute:j.roofRoute?{...j.roofRoute,segments:j.roofRoute.segments.map(s=>s.map(local))}:undefined,localCord:j.localCord?{id:j.localCord.id,end:j.localCord.end,controls:j.localCord.controls.map(local)}:undefined}));
  const paired=new Map<string,PhysicalRackJacket[]>();for(const j of all)if(j.localCord){const list=paired.get(j.localCord.id)??[];list.push(j);paired.set(j.localCord.id,list);}
  const pairs:Pair[]=[...paired].filter(([,ends])=>ends.length===2).map(([id,ends])=>{const [a,b]=ends.sort((a,b)=>a.localCord!.end.localeCompare(b.localCord!.end));return{id,a,b};});if(!pairs.length)continue;
  const key=JSON.stringify([PROFILE,item.dims,all.map(j=>[j.key,j.radiusM,j.points,j.leadGuides,j.serviceArcHandleM,j.fanWaypoints,j.serviceRoute?.segments,j.roofRoute?.segments,j.localCord,j.localCordFailure])]),hit=cache.get(key);
  let result=hit;
  if(!result){
   const fixed=new CableReservations(),ids=new Set(pairs.map(p=>p.id));
   for(const cord of physicalRackCords(all).values())if(cord.representative.localCord&&ids.has(cord.representative.localCord.id))for(const j of cord.ends){const start=v(j.points[0]),axis=v(j.points[1]).sub(start).normalize();fixed.add(fixed.sample([new T.LineCurve3(start,start.clone().addScaledVector(axis,.007))],j.localCord!.id,j.radiusM)!);}else fixed.add(fixed.sample(flatten(cord.path),cord.key,cord.representative.radiusM)!);
   let probes=0;const plans:Plan[]=pairs.map(p=>{const built=candidates(p,item,fixed);probes+=built.probes;return{...p,candidates:built.candidates};}),selected=select(plans),records:Record[]=[];
   if(selected.complete)for(const p of pairs)records.push({id:p.id,a:p.a.key,b:p.b.key,segments:selected.assigned.get(p.id)!.curves.map(c=>[c.v0,c.v1,c.v2,c.v3].map(plain))});
   result={records,complete:selected.complete,branches:selected.branches,probes};cache.set(key,result);if(cache.size>24)cache.delete(cache.keys().next().value!);
  }else{cache.delete(key);cache.set(key,result);}
  const records=new Map(result.records.map(r=>[r.id,r]));
  for(const p of pairs){const record=records.get(p.id);for(const [j,end]of [[p.a,'a'],[p.b,'b']] as const){const target=original[Number(j.key)],cord=target.localCord!;cord.routingProfile=PROFILE;cord.clearanceFits=result.complete;if(record){const segments=record.segments.map(s=>s.map(world));segments[0][0]={...original[Number(p.a.key)].points[0]};segments.at(-1)![3]={...original[Number(p.b.key)].points[0]};cord.segments=segments;cord.end=end;}else delete cord.segments;}}
  summaries.push({rackId:id,cords:pairs.length,planned:result.records.length,cacheHit:!!hit,branches:result.branches,probes:result.probes});
 }
 return summaries;
}
