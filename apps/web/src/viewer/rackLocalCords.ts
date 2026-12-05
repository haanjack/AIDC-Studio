import * as T from 'three';
import {hasHeliosRackLayout,resolveCatalog,type EquipmentInstance,type Project,type Vec3} from '@aidc/core';
import type {PhysicalRackJacket} from './physicalRackJackets.ts';
import {CableReservations} from './cableReservations.ts';
import {roundedPath} from './cableGeometry.ts';
import {equipmentMatrix} from './coords.ts';
const v=(p:Vec3)=>new T.Vector3(p.x,p.z,-p.y);
const plain=(p:T.Vector3):Vec3=>({x:p.x,y:-p.z,z:p.y});
/** Classify addressed pairs before geometry packing, so an unresolved branch
 * cannot be mistaken for a joined cord or a shared physical destination. */
export function classifyRackLocalCords(jackets:Iterable<PhysicalRackJacket>){
 const all=[...jackets],pairs=new Map<string,PhysicalRackJacket[]>();
 for(const j of all){delete j.localCord;delete j.localCordFailure;const keys=j.localConnectionKeys??(j.group.localConnectionKey?[j.group.localConnectionKey]:[]);if(j.group.routing==='local'&&!keys.length)j.localCordFailure='missing-connection';for(const key of keys){const id=JSON.stringify([j.group.rackId,key]),pair=pairs.get(id)??[];pair.push(j);pairs.set(id,pair);}}
 for(const source of pairs.values()){
  const pair=[...source].sort((a,b)=>(a.group.port??a.key).localeCompare(b.group.port??b.key,undefined,{numeric:true})),failure=pair.some(j=>(j.localConnectionKeys?.length??1)>1||j.group.routing!=='local')?'shared-cage-breakout':pair.length!==2?'endpoint-count':Math.abs(pair[0].radiusM-pair[1].radiusM)>1e-9?'jacket-mismatch':Math.cos((pair[0].group.rotationDeg-pair[1].group.rotationDeg)*Math.PI/180)<.9999?'opposite-service-faces':'';
  if(failure)for(const j of pair)j.localCordFailure=failure;
 }
 return pairs;
}
function bendFits(c:T.CubicBezierCurve3,r:number){for(let k=1;k<100;k++){const t=k/100,first=c.v1.clone().sub(c.v0).multiplyScalar(3*(1-t)**2).addScaledVector(c.v2.clone().sub(c.v1),6*t*(1-t)).addScaledVector(c.v3.clone().sub(c.v2),3*t*t),second=c.v2.clone().add(c.v0).addScaledVector(c.v1,-2).multiplyScalar(6*(1-t)).addScaledVector(c.v3.clone().add(c.v1).addScaledVector(c.v2,-2),6*t),cross=first.clone().cross(second).length();if(cross>1e-12&&first.length()**3/cross<r*5.2)return false;}return true;}

function heliosManagementCurves(rack: EquipmentInstance, a: PhysicalRackJacket, b: PhysicalRackJacket, order: number, count: number, bundleX: number) {
 const world=equipmentMatrix(rack.position.x,rack.position.y,rack.rotationDeg,rack.elevation), inverse=world.clone().invert();
 const reversed=!a.group.port?.endsWith(':bmc');
 const start=reversed?b:a, end=reversed?a:b;
 const p=v(start.points[0]).applyMatrix4(inverse),q=v(end.points[0]).applyMatrix4(inverse);
 const pitch=2*a.radiusM+.0004;
 const lane=Math.min(p.z,q.z)-.045-(count-1-order)*pitch;
 const approach=q.y+.075+order*.0045;
 const trunk=Math.sign(p.x)*bundleX;
 const waypoints=[p,new T.Vector3(p.x,p.y,lane),new T.Vector3(trunk,p.y,lane),new T.Vector3(trunk,approach,lane),
  new T.Vector3(q.x,approach,lane),new T.Vector3(q.x,q.y,lane),q].map(point=>point.applyMatrix4(world));
 if(reversed)waypoints.reverse();
 return roundedPath(waypoints,.030).curves.map(curve=>{
  if(curve instanceof T.LineCurve3){
   const {v1:start,v2:end}=curve;
   return new T.CubicBezierCurve3(start,start.clone().lerp(end,1/3),start.clone().lerp(end,2/3),end);
  }
  const {v0:start,v1:corner,v2:end}=curve as T.QuadraticBezierCurve3;
  return new T.CubicBezierCurve3(start,start.clone().lerp(corner,2/3),end.clone().lerp(corner,2/3),end);
 });
}

/** A same-face local patch is one physical cord joining two addressed cages.
 * Unsupported or overfull pairs retain their old visible paths and a failure;
 * an identity is never guessed from coincident geometry. */
export function packRackLocalCords(project:Project,jackets:Iterable<PhysicalRackJacket>){
 const all=[...jackets],catalog=resolveCatalog(project),racks=new Map(project.equipment.map(r=>[r.id,r])),pairs=classifyRackLocalCords(all),spaces=new Map<string,CableReservations>();
 for(const j of all){const space=spaces.get(j.group.rackId)??new CableReservations(),start=v(j.points[0]),axis=v(j.points[1]).sub(start).normalize(),owner=j.group.localConnectionKey?JSON.stringify([j.group.rackId,j.group.localConnectionKey]):j.key;space.add(space.sample([new T.LineCurve3(start,start.clone().addScaledVector(axis,.007))],owner,j.radiusM)!);spaces.set(j.group.rackId,space);}
 const management=new Map<string,{id:string;u:number}[]>();
 for(const [id,pair] of pairs){
  const bmc=pair.find(j=>j.group.fabricKey==='oob'&&j.group.port?.endsWith(':bmc'));
  if(!bmc||pair.some(j=>j.localCordFailure))continue;
  const rack=racks.get(bmc.group.rackId)!;
  if(!hasHeliosRackLayout(catalog.items.get(rack.catalogId)!))continue;
  const group=management.get(rack.id)??[];
  group.push({id,u:bmc.group.uStart});management.set(rack.id,group);
 }
 const priority=new Map<string,{order:number;count:number}>();
 for(const group of management.values())group.sort((a,b)=>a.u-b.u||a.id.localeCompare(b.id))
  .forEach(({id},order)=>priority.set(id,{order,count:group.length}));
 const last=Number.MAX_SAFE_INTEGER;
 const ordered=[...pairs].sort(([a],[b])=>(priority.get(a)?.order??last)-(priority.get(b)?.order??last)||a.localeCompare(b));
 for(const [id,source]of ordered){
  const pair=[...source].sort((a,b)=>(a.group.port??a.key).localeCompare(b.group.port??b.key,undefined,{numeric:true})),rack=racks.get(pair[0].group.rackId)!,item=catalog.items.get(rack.catalogId)!;
  if(pair.some(j=>j.localCordFailure))continue;
  const [a,b]=pair,p=v(a.points[0]),q=v(b.points[0]),na=v(a.points[1]).sub(p).normalize(),nb=v(b.points[1]).sub(q).normalize(),angle=rack.rotationDeg*Math.PI/180,c=Math.cos(angle),s=Math.sin(angle),depth=(point:Vec3)=>Math.abs(-s*(point.x-rack.position.x)+c*(point.y-rack.position.y)),room=item.dims.d/2-Math.max(depth(a.points[0]),depth(b.points[0]))-a.radiusM-.002,max=room*4/3,span=p.clone().sub(q).addScaledVector(na,-p.clone().sub(q).dot(na)).length(),preferred=Math.min(max,Math.max(.035,span*2/3)),space=spaces.get(rack.id)!;
  const guide=priority.get(id);
  if(guide){
   const curves=heliosManagementCurves(rack,a,b,guide.order,guide.count,item.dims.w/2-.107);
   const samples=space.sample(curves,id,a.radiusM,true);
   const floor=rack.elevation??0;
   const inside=curves.every(curve=>[curve.v0,curve.v1,curve.v2,curve.v3].every(point=>
    depth(plain(point))+a.radiusM<item.dims.d/2&&point.y-a.radiusM>floor&&point.y+a.radiusM<floor+item.dims.h));
   if(samples&&inside&&curves.every(curve=>bendFits(curve,a.radiusM))){
    const segments=curves.map(curve=>[curve.v0,curve.v1,curve.v2,curve.v3].map(plain));
    const routed={id,controls:segments[0],segments,routingProfile:'capsule-reserved-composite/1' as const,clearanceFits:true};
    a.localCord={...structuredClone(routed),end:'a'};b.localCord={...structuredClone(routed),end:'b'};
    space.add(samples);continue;
   }
  }
  if(max<.035){for(const j of pair)j.localCordFailure='service-volume';continue;}
  const handles=[preferred];for(let h=.035;h<=max;h+=.00675)handles.push(h);handles.sort((a,b)=>Math.abs(a-preferred)-Math.abs(b-preferred));let found=false;
  for(const handle of handles){const curve=new T.CubicBezierCurve3(p,p.clone().addScaledVector(na,handle),q.clone().addScaledVector(nb,handle),q),samples=space.sample([curve],id,a.radiusM,true);if(!samples||!bendFits(curve,a.radiusM))continue;const controls=[curve.v0,curve.v1,curve.v2,curve.v3].map(plain);a.localCord={id,controls:structuredClone(controls),end:'a'};b.localCord={id,controls:structuredClone(controls),end:'b'};space.add(samples);found=true;break;}
  if(!found)for(const j of pair)j.localCordFailure='service-volume';
 }
}
