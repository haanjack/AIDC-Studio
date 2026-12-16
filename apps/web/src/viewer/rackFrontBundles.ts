import {resolveCatalog,type Project,type Vec3} from '@aidc/core';
import type {PhysicalRackJacket as Jacket} from './physicalRackJackets.ts';
import {metricCablePath} from './rackRoofRouting.ts';
import {CableReservations} from './cableReservations.ts';

type Local={x:number;d:number;z:number};
type Point=(x:number,depth:number,height:number)=>Vec3;
type Profile='switch'|'wide'|'mixed'|'fiber';
type Run=NonNullable<Jacket['frontRun']>;
const quarter=4/3*Math.tan(Math.PI/8);

// Slots are in metres from the cabinet side and front. Two successive
// intake rows fold into one column, with the upper row facing the aisle.
// Switches take the innermost ports across the other leads first. Overflow
// stays in the reserved side channels, behind this front bundle.
function position(profile:Profile,stack:number,channel:number,row:number,rank:number){
 switch(profile){
  case 'switch':return {inset:.054+stack*.0058,recess:.036-rank*.0056+.0006*((3*row)%4)};
  case 'wide':return {inset:.12-stack*.0064,recess:.04-channel*.007};
  case 'mixed':return {inset:.077-stack*.0068,recess:.079-channel*.008};
  case 'fiber':return {inset:.077-stack*.0054,recess:.079-channel*.0062};
 }
}

// Leave normal to the boot, sag across the face, then turn upwards in
// the plane of the bundle. The final tangent is shared with the riser.
function fan(profile:Profile,point:Point,port:Vec3,src:Local,bx:number,bd:number,rank:number,floor:number,shoulder:number):Run|undefined{
 const span=bx-src.x;
 if(span<.045||bd<src.d+.022)return;
 const slack=profile==='wide' ? .033 : profile==='switch' ? .037 : .052+.003*(rank%4);
 const z=src.z-Math.min(slack,span*.46,src.z-floor-.07);
 const radius=Math.min(span*.38,profile==='wide' ? .045 : profile==='switch' ? .042 : .062);
 const mid=bx-radius,arch=Math.max((mid-src.x)*.43,Math.min(.034,(mid-src.x)*.65));
 const tangent=point(mid,bd,z),stem=point(bx,bd,z+radius);
 if(stem.z+.025>shoulder)return;
 return {stem,segments:[
  [port,point(src.x,src.d+(bd-src.d)*.84,src.z),point(mid-arch,bd,z),tangent],
  [tangent,point(mid+radius*quarter,bd,z),point(bx,bd,z+radius*(1-quarter)),stem],
  [stem,point(bx,bd,shoulder)]
 ]};
}

// All changes of section have vertical end tangents. First make space
// between adjacent layers, then turn the bundle into the roof slot. Using
// a single diagonal from the compact bundle would cross neighbouring leads.
function intake(run:Run,profile:Profile,point:Point,top:number,w:number,d:number,end:Local,level:number,col:number,stack:number,channel:number){
 const move=(to:Vec3,out:number,into:number)=>{
  const from=run.segments.at(-1)!.at(-1)!;
  run.segments.push([from,{...from,z:top-out},{...to,z:top-into},to]);
 };
 const finish=point(end.x,end.d,top-.055);
 if(profile==='switch'){
  // Recede behind the inspection light before moving out to the roof.
  move(point(end.x-.034,end.d+.015,top-.161),.221,.191);
  move(finish,.127,.091);
 }else if(profile==='wide'){
  move(point(w-.168+stack*.013+col*.003,d-.098+channel*.011,top-.396),.464,.43);
  move(point(w-.047+col*.012,end.d,top-.134),.309,.221);
  move(finish,.108,.081);
 }else{
  const mixed=profile==='mixed';
  const x=mixed?w-.108+stack*.0125+col*.002:w-.093+stack*.010+col*.003;
  const depth=mixed?d-.085+channel*.012:d-.096+channel*.010;
  move(point(x,depth,top-.425),.474,.449);
  const lane=w-.048+col*(mixed ? .021 : .015)+level*(mixed ? .0006 : .00004);
  move(point(lane,d-(mixed ? .074 : .087)-level*.014,top-.185),.337,.248);
  move(finish,.142,.098);
 }
 return finish;
}

function switchRow(leads:Jacket[]){
 const rows=new Map<number,Jacket[]>();
 for(const j of leads){
  const z=j.points[0].z,row=rows.get(z)??[];
  row.push(j);rows.set(z,row);
 }
 return [...rows.values()].sort((a,b)=>b.length-a.length||a[0].points[0].z-b[0].points[0].z)[0].slice(-6);
}

export function dressFrontBundles(project:Project,jackets:Iterable<Jacket>){
 const catalog=resolveCatalog(project),racks=new Map(project.equipment.map(e=>[e.id,e]));
 const groups=new Map<string,Jacket[]>();
 for(const j of jackets){
  const list=groups.get(j.group.rackId)??[];
  list.push(j);groups.set(j.group.rackId,list);
 }
 for(const [id,all] of groups){
  const rack=racks.get(id);
  if(!rack)continue;
  const item=catalog.items.get(rack.catalogId);
  if(!item||item.dims.w<.59||item.dims.d<1.16)continue;
  const net=item.category==='network-rack',wide=!net&&item.dims.w>1;
  if(!net&&item.category!=='gpu-rack')continue;
  const w=item.dims.w/2,d=item.dims.d/2,floor=rack.elevation??0,top=floor+item.dims.h;
  const angle=rack.rotationDeg*Math.PI/180,c=Math.cos(angle),s=Math.sin(angle);
  for(const side of [-1,1]){
   const point:Point=(x,d,z)=>({x:rack.position.x+c*side*x-s*d,y:rack.position.y+s*side*x+c*d,z});
   const local=(p:Vec3):Local=>{
    const x=p.x-rack.position.x,y=p.y-rack.position.y;
    return {x:side*(c*x+s*y),d:-s*x+c*y,z:p.z};
   };
   // Management patches already occupy their own front bank. Preserve
   // the paired sockets and do not divert traffic into that same space.
   if(wide?all.some(j=>j.localCord&&j.points[0].z<top-.34&&local(j.points[0]).x>0)
          :all.some(j=>j.localCord||j.localCordFailure||j.unresolvedLocalCollector))continue;
   const ports=all.filter(j=>{
    if(j.group.routing!=='overhead'||!(net?j.serviceRoute:j.serviceArcHandleM))return false;
    const src=local(j.points[0]);
    return src.d>0&&src.z<top-.34&&local(j.points[3]).x>0&&(!wide||src.x<.24)&&j.radiusM<=(net ? .00225 : .003);
   });
   if(!ports.length)continue;
   const profile:Profile=net?'switch':wide?'wide':ports.some(j=>j.radiusM>.00225)?'mixed':'fiber';
   const devices=[...new Set(ports.map(j=>j.group.uStart))].sort((a,b)=>b-a);
   const levels=ports.map(j=>local(j.points[3]).d).sort((a,b)=>b-a).filter((d,i,ds)=>!i||ds[i-1]-d>.0001);
   if(!net&&levels.length>(wide?18:16))continue;
   const assigned=new Map<Jacket,Run>();
   for(const [row,u] of devices.entries()){
    const below=devices.length-1-row;
    if(net&&below>=8)continue;
    const leads=ports.filter(j=>j.group.uStart===u).sort((a,b)=>b.points[0].z-a.points[0].z||local(b.points[0]).x-local(a.points[0]).x);
    for(const [rank,j] of (net?switchRow(leads):leads).entries()){
     const src=local(j.points[0]),end=local(j.points[3]);
     const level=net?0:levels.findIndex(d=>Math.abs(d-end.d)<.0001);
     const col=profile==='fiber'?Math.round((end.x-w+.0268)/.0049):Number(end.x>w-.026);
     const stack=net?below:Math.floor(level/2),channel=col*2+1-level%2;
     const {inset,recess}=position(profile,stack,channel,row,rank);
     const bx=w-inset,bd=d-recess;
     const run=fan(profile,point,j.points[0],src,bx,bd,rank,floor,top-(net ? .251 : .498));
     if(!run)continue;
     if(net){end.x=bx+.034;end.d=bd-.05;}
     intake(run,profile,point,top,w,d,end,level,col,stack,channel);
     assigned.set(j,run);
    }
   }
   if(!assigned.size)continue;
   const space=new CableReservations();
   let fits=true;
   for(const [j,run] of assigned){
    const samples=space.sample(metricCablePath(run.segments).curves,j.key,j.radiusM,true);
    if(!samples){fits=false;break;}
    space.add(samples);
   }
   if(!fits)continue;
   for(const [j,run] of assigned){
    j.frontRun=run;
    if(j.serviceRoute)j.serviceRoute={...j.serviceRoute,segments:run.segments,roles:['service-fan','manager-transition','vertical-manager','manager-transition','manager-transition']};
    const end=run.segments.at(-1)!.at(-1)!;
    j.points[3]=end;
    j.points[4]={...end,z:j.points[4].z};
   }
  }
 }
}
