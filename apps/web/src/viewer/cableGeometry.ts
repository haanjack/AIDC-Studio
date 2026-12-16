import * as THREE from 'three';
import {cableJacketUV} from './cableSurfaceUV.ts';
import type {PhysicalRackJacket} from './physicalRackJackets.ts';
import {rackRoofPath,metricCablePath,type RackRoofRoute} from './rackRoofRouting.ts';
import type {Vec3} from '@aidc/core';
/** Small visual service slack with zero endpoint slope, retaining the adjoining
 * fillets' tangents. This is a geometric hanging shape, not a tension solver. */
export class RelaxedLead extends THREE.Curve<THREE.Vector3>{
 constructor(private start:THREE.Vector3,private end:THREE.Vector3,private sag:number){super();}
 override getPoint(t:number,target=new THREE.Vector3()){
  target.lerpVectors(this.start,this.end,t);target.y-=16*t*t*(1-t)*(1-t)*this.sag;return target;
 }
 override getTangent(t:number,target=new THREE.Vector3()){
  target.subVectors(this.end,this.start);target.y-=32*t*(1-t)*(1-2*t)*this.sag;return target.normalize();
 }
 capsuleSegments(deviation:number,chord:number){const maximumSpeed=this.start.distanceTo(this.end)+16*Math.sqrt(3)/9*Math.abs(this.sag);return Math.max(1,Math.ceil(maximumSpeed/chord),Math.ceil(Math.sqrt(4*Math.abs(this.sag)/deviation)));}
}
/** Conservative centreline chords for reservation only. Bezier curves stay in
 * their control hull. For the quartic slack curve, ||p''|| <= 32*sag, hence the
 * linear-interpolation error is <= 4*sag*(delta t)^2. Renderer tessellation and
 * the independent dense clearance audit are unchanged. */
export function cableCapsulePoints(curve:THREE.Curve<THREE.Vector3>,deviation=.00005,maxChord=.025){
 if(!Number.isFinite(deviation)||deviation<=0||!Number.isFinite(maxChord)||maxChord<=0)throw new RangeError('Invalid reservation chord bounds');
 if(curve instanceof RelaxedLead)return curve.getPoints(curve.capsuleSegments(deviation,maxChord));
 if(curve instanceof THREE.CubicBezierCurve3||curve instanceof THREE.QuadraticBezierCurve3){
  const controls=curve instanceof THREE.CubicBezierCurve3?[curve.v0,curve.v1,curve.v2,curve.v3]:[curve.v0,curve.v1,curve.v2],points=[controls[0].clone()],target=new THREE.Vector3();
  const split=(p:THREE.Vector3[],depth:number)=>{
   const line=new THREE.Line3(p[0],p.at(-1)!),flat=p.slice(1,-1).every(q=>line.closestPointToPoint(q,true,target).distanceTo(q)<=deviation);
   if(flat&&p[0].distanceTo(p.at(-1)!)<=maxChord){points.push(p.at(-1)!.clone());return;}
   if(depth>=24)throw new RangeError('Reservation chord subdivision did not converge');
   const left=[p[0]],right=[p.at(-1)!];let level=p;
   while(level.length>1){level=level.slice(1).map((q,i)=>q.clone().add(level[i]).multiplyScalar(.5));left.push(level[0]);right.unshift(level.at(-1)!);}
   split(left,depth+1);split(right,depth+1);
  };split(controls,0);return points;
 }
 return curve.getPoints(Math.max(1,Math.ceil(curve.getLength()/(curve instanceof THREE.LineCurve3?maxChord:.003))));
}
/** A patch cord leaves the connector axially, then returns through a side opening into the rack.
 * Guides keep the lead clear of the chassis and corner post; legacy callers retain a relaxed cubic.
 * This is visual routing, not a bend-radius compliance solver.
 */
export function rackPatchLead(points:THREE.Vector3[],guides?:THREE.Vector3[],serviceArcHandleM?:number,fanWaypoints:THREE.Vector3[]=[]):THREE.Curve<THREE.Vector3>{
 if(guides&&guides.length>=4){
  const [outside,approach,inner,manager]=guides,vertical=new THREE.Vector3(0,1,0),direction=inner.clone().sub(approach).setY(0).normalize();
  const radius=inner.y-approach.y,handle=radius*4/3*Math.tan(Math.PI/8),path=serviceArcHandleM?new THREE.CurvePath<THREE.Vector3>():filletedLead([points[0],points[1],...fanWaypoints,outside,approach],.035);
  if(serviceArcHandleM){
   // Complete the arch outside the device face before returning in depth at
   // the inner side passage. A direct cubic to approach cut through the body.
   const axis=points[1].clone().sub(points[0]).normalize(),entry=outside.clone().addScaledVector(axis,Math.max(axis.dot(points[0].clone().sub(outside)),axis.dot(approach.clone().sub(outside))+.003));
   // The first shelf can lie in front of a recessed switch socket. Extend
   // the straight part of the boot before bending, avoiding a tight return.
   const setback=points[0].distanceTo(entry)<.09?Math.max(0,axis.dot(entry.clone().sub(points[0]))):0;
   const start=points[0].clone().addScaledVector(axis,setback);
   if(setback>1e-7)path.add(new THREE.LineCurve3(points[0],start));
   path.add(new THREE.CubicBezierCurve3(start,start.clone().addScaledVector(axis,serviceArcHandleM),entry.clone().addScaledVector(axis,serviceArcHandleM),entry));
   path.add(new THREE.LineCurve3(entry,approach));
  }
  path.add(new THREE.CubicBezierCurve3(approach,approach.clone().addScaledVector(direction,handle),inner.clone().addScaledVector(vertical,-handle),inner));
  const rise=(manager.y-inner.y)/2;
  path.add(new THREE.CubicBezierCurve3(inner,inner.clone().addScaledVector(vertical,rise),manager.clone().addScaledVector(vertical,-rise),manager));
  return path;
 }
 if(guides?.length){
  const side=points[3],outside=guides[0].clone(),rising=points[4].y>=side.y;
  // The old last guide was only 9.5 mm beside the manager. Dipping below it and
  // doubling back to a vertical tangent pinched the jacket into a near hairpin.
  // A level approach and a quarter-circle turn use the service-depth gap.
  const direction=side.clone().sub(outside).setY(0).normalize(),vertical=new THREE.Vector3(0,rising?1:-1,0);
  const radius=Math.min(.045,Math.hypot(side.x-outside.x,side.z-outside.z)*.45),handle=radius*4/3*Math.tan(Math.PI/8);
  outside.y=side.y-vertical.y*radius;
  const entry=side.clone().addScaledVector(direction,-radius).addScaledVector(vertical,-radius);
  const path=filletedLead([points[0],points[1],outside,entry],.035);
  path.add(new THREE.CubicBezierCurve3(entry,entry.clone().addScaledVector(direction,handle),side.clone().addScaledVector(vertical,-handle),side.clone()));
  return path;
 }
 const [port,out,,side,next]=points,rising=next.y>=side.y;
 const exit=out.clone().sub(port),c1=port.clone().addScaledVector(exit,1.25);
 const c2=side.clone().add(new THREE.Vector3(0,rising?-.12:.10,0));
 return new THREE.CubicBezierCurve3(port.clone(),c1,c2,side.clone());
}
/** Retain curve boundaries and sample bends by angle instead of spreading a few
 * rings uniformly over a long cord. Each circular fillet gets at least 9 rings/90°.
 * Straight segments remain cheap; bundles can request intermediate straight rings. */
export function cableSweep(path:THREE.Curve<THREE.Vector3>,straightStep=Infinity){
 const flatten=(c:THREE.Curve<THREE.Vector3>):THREE.Curve<THREE.Vector3>[]=>c instanceof THREE.CurvePath?c.curves.flatMap(flatten):[c];
 const ranges:{curve:THREE.Curve<THREE.Vector3>;start:number;count:number}[]=[];let segments=0;
 for(const curve of flatten(path)){
  const length=curve.getLength();if(length<1e-9)continue;
  let angle=0,previous=curve.getTangent(0);
  for(let j=1;j<=16;j++){const tangent=curve.getTangent(j/16);angle+=Math.acos(THREE.MathUtils.clamp(previous.dot(tangent),-1,1));previous=tangent;}
  const count=Math.max(1,Math.ceil(length/(curve instanceof THREE.LineCurve3?straightStep:.016)),Math.ceil(angle/(Math.PI/18)));
  ranges.push({curve,start:segments,count});segments+=count;
 }
 class Sweep extends THREE.Curve<THREE.Vector3>{
  constructor(){super();}
  private at(t:number){
   const position=THREE.MathUtils.clamp(t,0,1)*segments,range=ranges.find(r=>position<=r.start+r.count)??ranges.at(-1)!;
   return {curve:range.curve,t:THREE.MathUtils.clamp((position-range.start)/range.count,0,1)};
  }
  override getPoint(t:number,target=new THREE.Vector3()){const p=this.at(t);return p.curve.getPoint(p.t,target);}
  override getPointAt(t:number,target=new THREE.Vector3()){return this.getPoint(t,target);}
  override getTangent(t:number,target=new THREE.Vector3()){const p=this.at(t);return p.curve.getTangent(p.t,target);}
  override getTangentAt(t:number,target=new THREE.Vector3()){return this.getTangent(t,target);}
 }
 if(!segments)throw new RangeError('Cable sweep needs a nonzero path');
 return {curve:new Sweep(),segments};
}
/** Nested cross sections: detail halves the angular step without changing the
 * centreline/radius. Native snapshots keep this base; Godot selects coarser LODs
 * by screen error for ordinary/distant views instead of needing another export. */
export function cableRadialSegments(detailed:boolean){return detailed?16:8;}
export function cableTubeGeometry(path:THREE.Curve<THREE.Vector3>,radius:number,radialSegments=8){
 const sweep=cableSweep(path),geometry=new THREE.TubeGeometry(sweep.curve,sweep.segments,radius,radialSegments,false);
 return cableJacketUV(geometry,sweep.curve,sweep.segments,radialSegments,radius);
}
/** Circular fillets with tangent continuity. Endpoint legs have only one corner,
 * so they can use more of their length than an edge shared by two corners. */
export function filletedLead(points:THREE.Vector3[],radius:number,slack=true):THREE.CurvePath<THREE.Vector3>{
 const path=new THREE.CurvePath<THREE.Vector3>();let current=points[0].clone();
 for(let i=1;i<points.length-1;i++){
  const corner=points[i],incoming=corner.clone().sub(points[i-1]),outgoing=points[i+1].clone().sub(corner),inLength=incoming.length(),outLength=outgoing.length();
  incoming.normalize();outgoing.normalize();const angle=Math.acos(THREE.MathUtils.clamp(incoming.dot(outgoing),-1,1));
  if(angle<1e-6)continue;
  const trim=Math.min(radius*Math.tan(angle/2),inLength*(i===1?.8:.45),outLength*(i===points.length-2?.8:.45));
  const effective=trim/Math.tan(angle/2),handle=4/3*effective*Math.tan(angle/4);
  const start=corner.clone().addScaledVector(incoming,-trim),end=corner.clone().addScaledVector(outgoing,trim);
  if(current.distanceToSquared(start)>1e-12){
   const length=current.distanceTo(start);
   path.add(slack&&i===2&&length>.06?new RelaxedLead(current,start,Math.min(.02,length*.035)):new THREE.LineCurve3(current,start));
  }
  path.add(new THREE.CubicBezierCurve3(start,start.clone().addScaledVector(incoming,handle),end.clone().addScaledVector(outgoing,-handle),end));current=end;
 }
 path.add(new THREE.LineCurve3(current,points.at(-1)!.clone()));return path;
}
function localCordPath(jacket:PhysicalRackJacket,half:boolean){
 const v=(p:{x:number;y:number;z:number})=>new THREE.Vector3(p.x,p.z,-p.y),cord=jacket.localCord!,segments=(cord.segments??[cord.controls]).map(p=>p.map(v)),path=new THREE.CurvePath<THREE.Vector3>(),add=(p:THREE.Vector3[])=>path.add(new THREE.CubicBezierCurve3(p[0],p[1],p[2],p[3]));
 if(!half){segments.forEach(add);return path;}
 const count=segments.length,middle=Math.floor(count/2),selected=cord.end==='a'?segments.slice(0,middle):segments.slice(middle+(count%2));
 if(count%2){const p=segments[middle],a=p[0].clone().add(p[1]).multiplyScalar(.5),b=p[1].clone().add(p[2]).multiplyScalar(.5),c=p[2].clone().add(p[3]).multiplyScalar(.5),d=a.clone().add(b).multiplyScalar(.5),e=b.clone().add(c).multiplyScalar(.5),mid=d.clone().add(e).multiplyScalar(.5);if(cord.end==='a')selected.push([p[0],a,d,mid]);else selected.unshift([mid,e,c,p[3]]);}
 if(cord.end==='b')selected.reverse().forEach(p=>add([...p].reverse()));else selected.forEach(add);return path;
}
export const physicalCordKey=(jacket:PhysicalRackJacket)=>jacket.localCord?'local-cord:'+jacket.localCord.id:jacket.key;
export function physicalCordPath(jacket:PhysicalRackJacket){return jacket.localCord?localCordPath(jacket,false):physicalJacketPath(jacket);}
export function physicalRackCords(jackets:Iterable<PhysicalRackJacket>){const cords=new Map<string,{key:string;representative:PhysicalRackJacket;ends:PhysicalRackJacket[];path:THREE.CurvePath<THREE.Vector3>}>();for(const j of jackets){const key=physicalCordKey(j),prior=cords.get(key);if(prior)prior.ends.push(j);else cords.set(key,{key,representative:j,ends:[j],path:physicalCordPath(j)});}return cords;}
export function physicalJacketLead(jacket:PhysicalRackJacket){if(jacket.localCord)return localCordPath(jacket,true);if(jacket.frontRun)return metricCablePath(jacket.frontRun.segments);if(jacket.serviceRoute)return metricCablePath(jacket.serviceRoute.segments);const v=(p:{x:number;y:number;z:number})=>new THREE.Vector3(p.x,p.z,-p.y);return rackPatchLead(jacket.points.map(v),jacket.leadGuides?.map(v),jacket.serviceArcHandleM,jacket.fanWaypoints?.map(v));}
export function physicalJacketPath(jacket:PhysicalRackJacket){if(jacket.localCord)return localCordPath(jacket,true);const v=(p:{x:number;y:number;z:number})=>new THREE.Vector3(p.x,p.z,-p.y);return rackPatchPath(jacket.points.map(v),jacket.leadGuides?.map(v),jacket.roofRoute,jacket.serviceArcHandleM,jacket.fanWaypoints?.map(v),jacket.frontRun?.segments??jacket.serviceRoute?.segments);}
export function rackPatchPath(points:THREE.Vector3[],guides?:THREE.Vector3[],roof?:RackRoofRoute,serviceArcHandleM?:number,fanWaypoints?:THREE.Vector3[],serviceSegments?:readonly Vec3[][]):THREE.CurvePath<THREE.Vector3>{
 if(points.length<5)return roundedPath(points,.12);
 const path=new THREE.CurvePath<THREE.Vector3>();path.add(serviceSegments?metricCablePath(serviceSegments):rackPatchLead(points,guides,serviceArcHandleM,fanWaypoints));
 const rest=roof?rackRoofPath(roof):roundedPath(points.slice(3),.14);
 rest.curves.forEach(curve=>path.add(curve));
 return path;
}
export function roundedPath(points: THREE.Vector3[], radius = 0.14): THREE.CurvePath<THREE.Vector3> {
  const path = new THREE.CurvePath<THREE.Vector3>();
  const pts = points.filter((p, i) => i === 0 || p.distanceToSquared(points[i - 1]) > 1e-6);
  if (pts.length < 2) return path;
  let cur = pts[0].clone();
  for (let i = 1; i < pts.length; i++) {
    const p = pts[i];
    if (i === pts.length - 1) {
      path.add(new THREE.LineCurve3(cur, p.clone()));
      break;
    }
    const next = pts[i + 1];
    const dIn = p.clone().sub(cur);
    const dOut = next.clone().sub(p);
    const r = Math.min(radius, dIn.length() / 2, dOut.length() / 2);
    const p1 = p.clone().add(dIn.normalize().multiplyScalar(-r));
    const p2 = p.clone().add(dOut.normalize().multiplyScalar(r));
    if (p1.distanceToSquared(cur) > 1e-8) path.add(new THREE.LineCurve3(cur, p1));
    path.add(new THREE.QuadraticBezierCurve3(p1, p.clone(), p2));
    cur = p2;
  }
  return path;
}
