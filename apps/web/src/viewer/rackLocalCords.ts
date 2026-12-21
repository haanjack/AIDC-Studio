import * as T from 'three';
import {hasHeliosRackLayout,resolveCatalog,type EquipmentInstance,type Project,type Vec3} from '@aidc/core';
import type {PhysicalRackJacket} from './physicalRackJackets.ts';
import {CableReservations} from './cableReservations.ts';
import {filletedLead,physicalJacketLead} from './cableGeometry.ts';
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
// The shelf and socket are fixed. Vary the arch depth, within the door
// clearance computed by packRackServicePassages, to clear the reserved
// jumpers and neighbouring fans. Fit the longest spans first to avoid blocking the outer lanes.
function fitServiceArcs(jackets:PhysicalRackJacket[],spaces:Map<string,CableReservations>,racks:Map<string,EquipmentInstance>){
 const managed=new Set(jackets.filter(j=>j.localCord?.segments).map(j=>j.group.rackId));
 const span=(j:PhysicalRackJacket)=>Math.round(v(j.points[0]).distanceToSquared(v(j.leadGuides![0]))*1e8);
 const leads=jackets.filter(j=>j.serviceArcHandleM&&j.leadGuides);
 leads.sort((a,b)=>span(b)-span(a)||a.key.localeCompare(b.key));
 for(const j of leads){
  const space=spaces.get(j.group.rackId)!,max=j.serviceArcHandleM!;
  // Keep the front fan close to the NICs. Unbound management leads use
  // the remaining depth for a wider sweep along the access-switch row.
  const start=managed.has(j.group.rackId)&&j.group.routing!=='unrouted'?Math.min(.091,max):max;
  const floor=racks.get(j.group.rackId)?.elevation??0;
  const pitch=j.group.routing==='unrouted'?.002:.006;
  let found=false;
  const guides=j.leadGuides!,heights=guides.map(g=>g.z);
  const setHeight=(shift:number)=>{
   for(let i=0;i<3;i++)guides[i].z=heights[i]+shift;
  };
  // Tight exits can require a different approach height as well as depth.
  // Keep both the socket and its vertical manager entry fixed.
  search:for(const shift of [0,.005,-.005,.009,-.009,.012,-.012,.018,-.018,.025,-.025,.038,-.038,.045,.05,-.05,.056,-.062]){
   if(shift&&heights[0]+shift<floor+.065)continue;
   setHeight(shift);
   for(let k=0;k<=Math.ceil(2*max/pitch);k++){
    const h=start+Math.ceil(k/2)*(k%2?-pitch:pitch);
    if(h>max||h<.024)continue;
    j.serviceArcHandleM=h;
    const curves=(physicalJacketLead(j) as T.CurvePath<T.Vector3>).curves;
    const samples=space.sample(curves,j.key,j.radiusM,true);
    if(!samples)continue;
    const arch=curves.find(curve=>curve instanceof T.CubicBezierCurve3);
    if(!arch||!bendFits(arch,j.radiusM))continue;
    space.add(samples);
    found=true;
    break search;
   }
  }
  if(!found){
   setHeight(0);
   j.serviceArcHandleM=start;
   space.add(space.sample((physicalJacketLead(j) as T.CurvePath<T.Vector3>).curves,j.key,j.radiusM)!);
   j.serviceFits=false;
  }
 }
}

export function bendFits(c:T.CubicBezierCurve3,r:number){for(let k=1;k<100;k++){const t=k/100,first=c.v1.clone().sub(c.v0).multiplyScalar(3*(1-t)**2).addScaledVector(c.v2.clone().sub(c.v1),6*t*(1-t)).addScaledVector(c.v3.clone().sub(c.v2),3*t*t),second=c.v2.clone().add(c.v0).addScaledVector(c.v1,-2).multiplyScalar(6*(1-t)).addScaledVector(c.v3.clone().add(c.v1).addScaledVector(c.v2,-2),6*t),cross=first.clone().cross(second).length();if(cross>1e-12&&first.length()**3/cross<r*5.2)return false;}return true;}

// Keep the device row accessible. The leads run in a shallow bank outside
// the NIC fans, rise beside the rails and comb back in at the switch row.
// Within a bank, a lower socket takes the outer lane. At the switch, the
// socket nearest the rail needs the shallowest turn to clear the other boots.
type Guide={side:number;row:number;layer:number;rank:number};
function managementGuides(pairs:ReturnType<typeof classifyRackLocalCords>,racks:Map<string,EquipmentInstance>){
 const banks=new Map<string,{id:string;u:number;x:number;side:number}[]>();
 for(const [id,pair] of pairs){
  if(pair.some(j=>j.localCordFailure))continue;
  const source=pair.find(j=>j.group.fabricKey==='oob'&&/:(bmc|oob[01])$/.test(j.group.port??''));
  if(!source)continue;
  const target=pair.find(j=>j!==source)!;
  if(target.group.uStart-source.group.uStart<5)continue;
  const rack=racks.get(source.group.rackId)!;
  const inverse=equipmentMatrix(rack.position.x,rack.position.y,rack.rotationDeg,rack.elevation).invert();
  const x=v(target.points[0]).applyMatrix4(inverse).x;
  const side=source.group.port?.endsWith(':bmc')?Math.sign(v(source.points[0]).applyMatrix4(inverse).x)||1:
   source.group.port?.endsWith(':oob0')?-1:1;
  const key=JSON.stringify([rack.id,target.group.uStart,side]);
  const bank=banks.get(key)??[];
  bank.push({id,u:source.group.uStart,x,side});banks.set(key,bank);
 }
 const guides=new Map<string,Guide>();
 for(const bank of banks.values()){
  const sockets=[...bank].sort((a,b)=>a.side*(b.x-a.x)||a.id.localeCompare(b.id));
  const columns=3,lastLayer=Math.floor((bank.length-1)/columns);
  bank.sort((a,b)=>a.u-b.u||a.id.localeCompare(b.id)).forEach((entry,index)=>{
   const row=index%columns,bankLayer=Math.floor(index/columns);
   const layer=entry.side>0?lastLayer-bankLayer:bankLayer;
   guides.set(entry.id,{side:entry.side,row,layer,rank:sockets.indexOf(entry)});
  });
 }
 return guides;
}

function managementCurves(rack:EquipmentInstance,a:PhysicalRackJacket,b:PhysicalRackJacket,guide:Guide,railX:number,depth:number){
 const world=equipmentMatrix(rack.position.x,rack.position.y,rack.rotationDeg,rack.elevation),inverse=world.clone().invert();
 const reversed=a.group.uStart>b.group.uStart;
 const p=v((reversed?b:a).points[0]).applyMatrix4(inverse),q=v((reversed?a:b).points[0]).applyMatrix4(inverse);
 const {side,row,layer,rank}=guide;
 const pitch=2*a.radiusM+.001;
 const trunk=side*(railX-row*pitch);
 const face=Math.sign(p.z);
 const lane=face*(depth/2-.0065-layer*(pitch+.0006));
 const exit=q.z+face*(.033+rank*(pitch-.0003));
 const lift=Math.abs(trunk-p.x)<.043?.043:0;
 const cross=q.y-(side>0?.036:0);
 // Pass under the outboard uplink cages before rising to the access ports.
 // On a single management switch there is no lower uplink row to bypass.
 const pairedAccess=[a,b].some(j=>/:oob[01]$/.test(j.group.port??''));
 const dogleg=pairedAccess&&side>0&&trunk-q.x>.16;
 const rise=trunk-.121,approach=dogleg?cross-.065:cross,turn=approach-.041;

 if(turn-.10<=p.y+lift)return [];
 const at=(x:number,y:number,z:number)=>new T.Vector3(x,y,z).applyMatrix4(world);
 const points=[at(p.x,p.y,p.z),at(p.x,p.y,lane),at(trunk,p.y+lift,lane),at(trunk,turn-.10,lane),
  at(trunk,turn,exit),at(trunk,approach,exit),
  ...(dogleg?[at(rise,approach,exit),at(rise,cross,exit)]:[]),...(side>0?[at(q.x,cross,exit)]:[]),at(q.x,q.y,exit),at(q.x,q.y,q.z)];
 if(reversed)points.reverse();
 return filletedLead(points,.018,false).curves.map(curve=>{
  if(curve instanceof T.CubicBezierCurve3)return curve;
  const {v1:start,v2:end}=curve as T.LineCurve3;
  return new T.CubicBezierCurve3(start,start.clone().lerp(end,1/3),start.clone().lerp(end,2/3),end);
 });
}

/** A same-face local patch is one physical cord joining two addressed cages.
 * Unsupported or overfull pairs retain their old visible paths and a failure;
 * an identity is never guessed from coincident geometry. */
export function packRackLocalCords(project:Project,jackets:Iterable<PhysicalRackJacket>){
 const all=[...jackets],catalog=resolveCatalog(project),racks=new Map(project.equipment.map(r=>[r.id,r])),pairs=classifyRackLocalCords(all),spaces=new Map<string,CableReservations>();
 for(const j of all){const space=spaces.get(j.group.rackId)??new CableReservations(),start=v(j.points[0]),axis=v(j.points[1]).sub(start).normalize(),owner=j.group.routing==='local'&&j.group.localConnectionKey?JSON.stringify([j.group.rackId,j.group.localConnectionKey]):j.key;space.add(space.sample([new T.LineCurve3(start,start.clone().addScaledVector(axis,.007))],owner,j.radiusM)!);spaces.set(j.group.rackId,space);}
 const priority=managementGuides(pairs,racks);
 for(const [id,source]of [...pairs].sort(([a],[b])=>Number(priority.has(b))-Number(priority.has(a))||a.localeCompare(b))){
  const pair=[...source].sort((a,b)=>(a.group.port??a.key).localeCompare(b.group.port??b.key,undefined,{numeric:true})),rack=racks.get(pair[0].group.rackId)!,item=catalog.items.get(rack.catalogId)!;
  if(pair.some(j=>j.localCordFailure))continue;
  const [a,b]=pair,p=v(a.points[0]),q=v(b.points[0]),na=v(a.points[1]).sub(p).normalize(),nb=v(b.points[1]).sub(q).normalize(),angle=rack.rotationDeg*Math.PI/180,c=Math.cos(angle),s=Math.sin(angle),depth=(point:Vec3)=>Math.abs(-s*(point.x-rack.position.x)+c*(point.y-rack.position.y)),room=item.dims.d/2-Math.max(depth(a.points[0]),depth(b.points[0]))-a.radiusM-.002,max=room*4/3,span=p.clone().sub(q).addScaledVector(na,-p.clone().sub(q).dot(na)).length(),preferred=Math.min(max,Math.max(.035,span*2/3)),space=spaces.get(rack.id)!;
  const guide=priority.get(id);
  if(guide){
   // Leave the upright and its recessed fixture clear.
   const railX=item.dims.w/2-(hasHeliosRackLayout(item)?.071:.048);
   const curves=managementCurves(rack,a,b,guide,railX,item.dims.d);
   const samples=space.sample(curves,id,a.radiusM,true);
   const floor=rack.elevation??0;
   const inside=curves.every(curve=>[curve.v0,curve.v1,curve.v2,curve.v3].every(point=>
    depth(plain(point))+a.radiusM<item.dims.d/2&&point.y-a.radiusM>floor&&point.y+a.radiusM<floor+item.dims.h));
   if(curves.length&&samples&&inside&&curves.every(curve=>bendFits(curve,a.radiusM))){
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
 // Reserve the fixed lateral leads before choosing the adjustable arches.
 for(const j of all)if(j.group.termination.sideExitM&&j.leadGuides){
  const space=spaces.get(j.group.rackId)!;
  const {curves}=physicalJacketLead(j) as T.CurvePath<T.Vector3>;
  const samples=space.sample(curves,j.key,j.radiusM,true);
  if(!samples||curves.some(c=>c instanceof T.CubicBezierCurve3&&!bendFits(c,j.radiusM)))j.serviceFits=false;
  space.add(samples??space.sample(curves,j.key,j.radiusM)!);
 }
 fitServiceArcs(all,spaces,racks);
}
