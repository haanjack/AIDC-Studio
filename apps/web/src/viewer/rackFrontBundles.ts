import {CubicBezierCurve3,CurvePath} from 'three';
import {bendFits} from './rackLocalCords.ts';
import {resolveCatalog,type Project,type Vec3} from '@aidc/core';
import type {PhysicalRackJacket as Jacket} from './physicalRackJackets.ts';
import {metricCablePath} from './rackRoofRouting.ts';
import {physicalJacketLead} from './cableGeometry.ts';
import {CableReservations} from './cableReservations.ts';

type Local={x:number;d:number;z:number};
type Point=(x:number,depth:number,height:number)=>Vec3;
type Profile='switch'|'wide'|'mixed'|'fiber';
type Run=NonNullable<Jacket['frontRun']>;
function leadCurves(j:Jacket){
 const lead=physicalJacketLead(j);
 return lead instanceof CurvePath?lead.curves:[lead];
}
const quarter=4/3*Math.tan(Math.PI/8);

// Slots are in metres from the cabinet side and front. Two successive
// intake rows fold into one column, with the upper row facing the aisle.
// Switches take the innermost ports across the other leads first. Overflow
// stays in the reserved side channels, behind this front bundle.
function position(profile:Profile,stack:number,channel:number,row:number,rank:number){
 switch(profile){
  case 'switch':return {inset:.054+stack*.0058,recess:.036-rank*.0056+.0006*((3*row)%4)};
  case 'wide':return {inset:.132-stack*.0048,recess:.08-channel*.0068};
  case 'mixed':return {inset:.077-stack*.0068,recess:.079-channel*.008};
  case 'fiber':return {inset:.077-stack*.0054,recess:.079-channel*.0062};
 }
}

// Leave normal to the boot, sag across the face, then turn upwards in
// the plane of the bundle. The final tangent is shared with the riser.
function fan(profile:Profile,point:Point,port:Vec3,src:Local,bx:number,bd:number,rank:number,floor:number,shoulder:number,dense=false):Run|undefined{
 const span=bx-src.x;
 if(span<.045||bd<src.d+.019)return;
 // On a seven-lead tray the auxiliary port passes below the first pair.
 let slack=profile==='switch' ? .037 : .052+.003*(rank%4);
 if(profile==='wide'){
  slack=dense ? (rank===6 ? .031 : rank===1 ? .046 : .04) : (rank===4 ? .034 : .04);
 }
 const z=src.z-Math.min(slack,span*.46,src.z-floor-.07);
 const radius=Math.min(span*.38,profile==='wide' ? .045 : profile==='switch' ? .042 : .062);
 const mid=bx-radius,arch=Math.max((mid-src.x)*.43,Math.min(.034,(mid-src.x)*.65));
 const tangent=point(mid,bd,z),stem=point(bx,bd,z+radius);
 if(stem.z+.008>shoulder)return;
 return {stem,segments:[
  [port,point(src.x,src.d+(bd-src.d)*.84,src.z),point(mid-arch,bd,z),tangent],
  [tangent,point(mid+radius*quarter,bd,z),point(bx,bd,z+radius*(1-quarter)),stem],
  [stem,point(bx,bd,shoulder)]
 ]};
}

// All changes of section have vertical end tangents. First make space
// between adjacent layers, then turn the bundle into the roof slot. Using
// a single diagonal from the compact bundle would cross neighbouring leads.
function intake(run:Run,profile:Profile,point:Point,top:number,w:number,d:number,end:Local,level:number,col:number,stack:number,channel:number,flush:boolean,dense:boolean){
 const move=(to:Vec3,out:number,into:number)=>{
  const from=run.segments.at(-1)!.at(-1)!;
  run.segments.push([from,{...from,z:top-out},{...to,z:top-into},to]);
 };
 if(profile==='wide'){
  // Keep the lateral order all the way to the roof. Stagger each trio
  // in depth so the bundle clears the power bank without doubling back.
  end.x=w-.0465+channel*(dense ? .00485 : .006);
  end.d=d-.245-stack*(dense ? .0162 : .012)+Math.floor(channel/3)*(dense ? .0054 : .006);
 }
 const finish=point(end.x,end.d,top-.055-(profile==='fiber'&&d<.58?col*.001:0));
 if(profile==='switch'){
  // Recede behind the inspection light before moving out to the roof.
  move(point(end.x-.034,end.d+.015,top-.161),.221,.191);
  move(finish,.127,.091);
 }else if(profile==='wide'){
  move(point(w-.132+stack*.0048+channel*.0049,d-.130-stack*.0054+channel*.007,top-.35),.492,.421);
  move(finish,.25,.15);
 }else{
  const mixed=profile==='mixed';
  // Spread adjacent layers in depth before turning into the roof slots.
  // Flush faceplates need a longer first bend to separate the jackets.
  // Shallow cabinets need the turn to start farther out to clear the PSU.
  const shallow=d<.58;
  const x=w-(shallow ? .063 : .077)+stack*(mixed ? .0068 : .0056)+channel*.0024;
  const laneDepth=Math.max(end.d,d-(mixed ? .088+level*.008 : .098+level*.010));
  const depth=Math.max(laneDepth,d-(shallow ? .083 : .096)+channel*.007-stack*.004);
  if(flush)move(point(w-.077+stack*.0054,d-.056+channel*.0075,top-.489),.54,.517);
  move(point(x,depth,top-(flush ? .395 : .425)),flush ? .458 : .474,flush ? .426 : .449);
  const lane=w-(shallow ? .038 : mixed ? .039 : .042)+col*(shallow ? .010 : mixed ? .012 : .011)+stack*(mixed ? .001 : .00035);
  // A tighter optical pitch can put the assigned manager ahead of the
  // nominal lane. Reach that depth without bending back towards the door.
  move(point(lane,laneDepth,top-.185),.337,.248);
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

// An irregular panel or a bank sharing space with management jumpers
// may have no rectangular grid that fits as a whole. Keep all other leads
// reserved and try the available front slots individually, bottom-up.
function fillFrontSlots(all:Jacket[],point:Point,local:(p:Vec3)=>Local,w:number,d:number,top:number,floor:number,wide:boolean){
 const ports=all.filter(j=>!j.frontRun&&j.group.routing==='overhead'&&j.managerFits&&j.radiusM<=.003&&
  local(j.points[0]).d>0&&local(j.points[3]).x>0&&j.points[0].z<top-.37);
 if(!ports.length)return;
 const space=new CableReservations();
 const original=new Map<Jacket,NonNullable<ReturnType<CableReservations['sample']>>>();
 for(const j of all){
  if(local(j.points[0]).d<0&&!j.localCord)continue;
  const samples=space.sample(leadCurves(j),j.key,j.radiusM)!;
  if(j.group.routing==='overhead'){
   const end=j.points[3];
   samples.push(...space.sample(metricCablePath([[end,{...end,z:top}]]).curves,j.key,j.radiusM)!);
  }
  original.set(j,samples);
  space.add(samples);
 }
 const pitch=2*Math.max(...ports.map(j=>j.radiusM))+.0007;
 const rows=[...new Set(ports.map(j=>j.points[0].z))].sort((a,b)=>a-b);
 const slots=new Set<number>();
 for(const [row,z] of rows.entries()){
  const leads=ports.filter(j=>j.points[0].z===z).sort((a,b)=>local(b.points[0]).x-local(a.points[0]).x);
  for(const [rank,j] of leads.entries()){
   const src=local(j.points[0]);
   for(let i=0;i<9;i++){
    const lane=(rank+row+i)%9,slot=lane*3+Math.floor(i/3);
    if(slots.has(slot))continue;
    const column=Math.floor(i/3);
    const bx=w-(wide ? .071 : .029)-column*Math.min(pitch,.0064),bd=d-.05-lane*pitch;
    const run=fan('fiber',point,j.points[0],src,bx,bd,rank,floor,top-(wide ? .57 : .055+column*.008));
    if(!run)continue;
    if(wide){
     const start=run.segments[2][1],end={...j.points[3],z:top-.21};
     run.segments.push([start,{...start,z:top-.46},{...end,z:top-.32},end],[end,{...end,z:top-.055}]);
    }
    // A free slot can still force a tight turn at the boot. Try the next
    // lane before releasing the original lead's reservation.
    const path=metricCablePath(run.segments),exit=path.curves[0];
    if(exit instanceof CubicBezierCurve3&&!bendFits(exit,j.radiusM))continue;
    const samples=space.sample(path.curves,j.key,j.radiusM,true);
    if(!samples)continue;
    space.remove(original.get(j)!);
    space.add(samples);
    slots.add(slot);
    j.frontRun=run;
    const end=run.segments.at(-1)!.at(-1)!;
    j.points[3]=end;
    j.points[4]={...end,z:j.points[4].z};
    break;
   }
  }
 }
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
  if(!item||item.dims.w<.59||item.dims.d<1.05)continue;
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
   const fallback=()=>{if(!net)fillFrontSlots(all,point,local,w,d,top,floor,item.asset?.parametricDetail==="helios-rack");};
   // The full transition needs the standard shoulder and side aperture.
   if(!net&&(item.dims.h<2.2||w>.31&&item.asset?.parametricDetail!=="helios-rack")){fallback();continue;}
   // Management patches already occupy their own front bank. Preserve
   // the paired sockets and do not divert traffic into that same space.
   if(!wide&&all.some(j=>j.localCord||j.localCordFailure||j.unresolvedLocalCollector)){fallback();continue;}
   const ports=all.filter(j=>{
    if(j.group.routing!=='overhead'||!(net?j.serviceRoute:j.serviceArcHandleM))return false;
    const src=local(j.points[0]);
    return src.d>0&&src.z<top-.34&&local(j.points[3]).x>0&&j.radiusM<=(net ? .00225 : .003);
   });
   if(!ports.length)continue;
   const profile:Profile=net?'switch':wide?'wide':ports.some(j=>j.radiusM>.00225)?'mixed':'fiber';
   const rows=new Map<number,Jacket[]>();
   for(const j of ports){
    const u=j.group.uStart,row=rows.get(u)??[];
    row.push(j);
    rows.set(u,row);
   }
   const devices=[...rows.keys()].sort((a,b)=>b-a);
   const levels=ports.map(j=>local(j.points[3]).d).sort((a,b)=>b-a).filter((d,i,ds)=>!i||ds[i-1]-d>.0001);
   if(!net&&(wide?devices.length>18:levels.length>16)){fallback();continue;}
   const dense=wide&&[...rows.values()].some(row=>row.length>5);
   const assigned=new Map<Jacket,Run>();
   for(const [row,u] of devices.entries()){
    const below=devices.length-1-row;
    if(net&&below>=8)continue;
    const leads=rows.get(u)!.sort((a,b)=>b.points[0].z-a.points[0].z||local(b.points[0]).x-local(a.points[0]).x);
    for(const [rank,j] of (net?switchRow(leads):leads).entries()){
     const src=local(j.points[0]),end=local(j.points[3]);
     const level=net?0:levels.findIndex(d=>Math.abs(d-end.d)<.0001);
     const col=profile==='fiber'?Math.round((end.x-w+.0268)/.0049):Number(end.x>w-.026);
     const stack=net?below:wide?row:Math.floor(level/2),channel=wide?(leads.length%2?(rank+1)%leads.length:rank):col*2+1-level%2;
     const {inset,recess}=position(profile,stack,channel,row,rank);
     const flush=profile==='fiber'&&d-src.d<.08;
     const bx=w-inset,bd=flush?d-.03+channel*.0051:dense?d-.081+channel*.005:d-recess;
     const run=fan(profile,point,j.points[0],src,bx,bd,rank,floor,top-(net ? .251 : wide ? .57 : flush ? .566 : .498),dense);
     if(!run)continue;
     if(net){end.x=bx+.034;end.d=bd-.05;}
     intake(run,profile,point,top,w,d,end,level,col,stack,channel,flush,dense);
     assigned.set(j,run);
    }
   }
   if(!assigned.size){fallback();continue;}
   const space=new CableReservations();
   // A local management jumper is fixed at both sockets. Reserve its
   // complete path before adding the data bundle behind it.
   if(!net)for(const j of all){
    if(assigned.has(j))continue;
    const samples=space.sample(leadCurves(j),j.key,j.radiusM)!;
    space.add(samples);
   }
   let fits=true;
   for(const [j,run] of assigned){
    const samples=space.sample(metricCablePath(run.segments).curves,j.key,j.radiusM,true);
    if(!samples){fits=false;break;}
    space.add(samples);
   }
   if(!fits){fallback();continue;}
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
