import * as T from 'three';
import {resolveCatalog,type Project,type Vec3} from '@aidc/core';
import type {PhysicalRackJacket} from './physicalRackJackets.ts';
import {CableReservations} from './cableReservations.ts';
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
/** A same-face local patch is one physical cord joining two addressed cages.
 * Unsupported or overfull pairs retain their old visible paths and a failure;
 * an identity is never guessed from coincident geometry. */
export function packRackLocalCords(project:Project,jackets:Iterable<PhysicalRackJacket>){
 const all=[...jackets],catalog=resolveCatalog(project),racks=new Map(project.equipment.map(r=>[r.id,r])),pairs=classifyRackLocalCords(all),spaces=new Map<string,CableReservations>();
 for(const j of all){const space=spaces.get(j.group.rackId)??new CableReservations(),start=v(j.points[0]),axis=v(j.points[1]).sub(start).normalize(),owner=j.group.localConnectionKey?JSON.stringify([j.group.rackId,j.group.localConnectionKey]):j.key;space.add(space.sample([new T.LineCurve3(start,start.clone().addScaledVector(axis,.007))],owner,j.radiusM)!);spaces.set(j.group.rackId,space);}
 for(const [id,source]of [...pairs].sort(([a],[b])=>a.localeCompare(b))){
  const pair=[...source].sort((a,b)=>(a.group.port??a.key).localeCompare(b.group.port??b.key,undefined,{numeric:true})),rack=racks.get(pair[0].group.rackId)!,item=catalog.items.get(rack.catalogId)!;
  if(pair.some(j=>j.localCordFailure))continue;
  const [a,b]=pair,p=v(a.points[0]),q=v(b.points[0]),na=v(a.points[1]).sub(p).normalize(),nb=v(b.points[1]).sub(q).normalize(),angle=rack.rotationDeg*Math.PI/180,c=Math.cos(angle),s=Math.sin(angle),depth=(point:Vec3)=>Math.abs(-s*(point.x-rack.position.x)+c*(point.y-rack.position.y)),room=item.dims.d/2-Math.max(depth(a.points[0]),depth(b.points[0]))-a.radiusM-.002,max=room*4/3,span=p.clone().sub(q).addScaledVector(na,-p.clone().sub(q).dot(na)).length(),preferred=Math.min(max,Math.max(.035,span*2/3)),space=spaces.get(rack.id)!;
  if(max<.035){for(const j of pair)j.localCordFailure='service-volume';continue;}
  const handles=[preferred];for(let h=.035;h<=max;h+=.00675)handles.push(h);handles.sort((a,b)=>Math.abs(a-preferred)-Math.abs(b-preferred));let found=false;
  for(const handle of handles){const curve=new T.CubicBezierCurve3(p,p.clone().addScaledVector(na,handle),q.clone().addScaledVector(nb,handle),q),samples=space.sample([curve],id,a.radiusM,true);if(!samples||!bendFits(curve,a.radiusM))continue;const controls=[curve.v0,curve.v1,curve.v2,curve.v3].map(plain);a.localCord={id,controls:structuredClone(controls),end:'a'};b.localCord={id,controls:structuredClone(controls),end:'b'};space.add(samples);found=true;break;}
  if(!found)for(const j of pair)j.localCordFailure='service-volume';
 }
}
