import * as T from 'three';
import {resolveCatalog,type Project,type Vec3} from '@aidc/core';
import type {PhysicalRackJacket} from './physicalRackJackets.ts';
import {cableSegmentDistanceSquared} from './cablePathClearance.ts';

export interface RackRoofRoute {segments:Vec3[][];layer:number;radiusM:number;anchorOffsetM:number;logicalAnchor:Vec3;handoff:'unbound-representative-route';fits:boolean;strategy?:string}
type FixedTrace={rackId:string;radiusM:number;path:T.Curve<T.Vector3>;signature:string;coolant?:boolean};
export type RoofPipe={hallId:string;a:Vec3;b:Vec3;radius:number};
type CachedRoof={key:string;roofRoute?:RackRoofRoute;roofFits:boolean;roofFailure?:string;height:number;before:Vec3;end:Vec3};
// Geometry-only, bounded process-local cache. Both storage and retrieval clone
// the plain records: a selected view cannot mutate a later native export.
const roofCache=new Map<string,CachedRoof[]>(),cacheLimit=48;
function applyCached(all:PhysicalRackJacket[],cached:CachedRoof[]){
 const byKey=new Map(all.map(j=>[j.key,j]));
 for(const result of structuredClone(cached)){const j=byKey.get(result.key)!;j.roofFits=result.roofFits;j.roofFailure=result.roofFailure;j.roofRoute=result.roofRoute;j.points[4].z=result.height;j.points[j.points.length-2]=result.before;j.points[j.points.length-1]=result.end;}
}
const v=(p:Vec3)=>new T.Vector3(p.x,p.y,p.z);
const curves=(segments:readonly Vec3[][])=>segments.map(p=>p.length===2?new T.LineCurve3(v(p[0]),v(p[1])):new T.CubicBezierCurve3(v(p[0]),v(p[1]),v(p[2]),v(p[3])));
export function rackRoofPath(route:RackRoofRoute){
 return metricCablePath(route.segments);
}
// Sampling a fraction of a long composite path skews its terminal tangent
// on tight bends. Use the actual first/last segment at the connector.
export class CableCurvePath extends T.CurvePath<T.Vector3>{
 override getTangent(t:number,target=new T.Vector3()){
  const segment=t===0?this.curves[0]:t===1?this.curves.at(-1):undefined;
  if(segment instanceof T.CubicBezierCurve3){
   if(t===0)target.subVectors(segment.v1,segment.v0);
   else target.subVectors(segment.v3,segment.v2);
   if(target.lengthSq()>1e-18)return target.normalize();
  }
  return segment?segment.getTangent(t,target):super.getTangent(t,target);
 }
}
export function metricCablePath(segments:readonly Vec3[][]){
 const path=new CableCurvePath(),three=(p:Vec3)=>new T.Vector3(p.x,p.z,-p.y);
 for(const p of segments)path.add(p.length===2?new T.LineCurve3(three(p[0]),three(p[1])):new T.CubicBezierCurve3(three(p[0]),three(p[1]),three(p[2]),three(p[3])));
 return path;
}
type Sample={a:T.Vector3;b:T.Vector3;radius:number;lo:T.Vector3;hi:T.Vector3};
function samples(segments:Vec3[][],radius:number){
 const out:Sample[]=[];
 for(const c of curves(segments)){
  const pts=c.getPoints(Math.max(1,Math.ceil(c.getLength()/(c instanceof T.LineCurve3?.025:.003))));
  for(let i=1;i<pts.length;i++){const a=pts[i-1],b=pts[i];out.push({a,b,radius,lo:a.clone().min(b).addScalar(-radius),hi:a.clone().max(b).addScalar(radius)});}
 }
 return out;
}
class RoofReservations{
 private bins=new Map<string,Sample[]>();private size=.025;
 private keys(s:Sample){const keys:string[]=[];for(let x=Math.floor(s.lo.x/this.size);x<=Math.floor(s.hi.x/this.size);x++)for(let y=Math.floor(s.lo.y/this.size);y<=Math.floor(s.hi.y/this.size);y++)for(let z=Math.floor(s.lo.z/this.size);z<=Math.floor(s.hi.z/this.size);z++)keys.push(`${x},${y},${z}`);return keys;}
 fits(list:Sample[]){
  for(const s of list){const seen=new Set<Sample>();for(const key of this.keys(s))for(const p of this.bins.get(key)??[]){
   if(seen.has(p))continue;seen.add(p);if(s.lo.x>p.hi.x||s.hi.x<p.lo.x||s.lo.y>p.hi.y||s.hi.y<p.lo.y||s.lo.z>p.hi.z||s.hi.z<p.lo.z)continue;
   if(cableSegmentDistanceSquared(s.a,s.b,p.a,p.b).distanceSquared<(s.radius+p.radius)**2)return false;
  }}return true;
 }
 add(list:Sample[]){for(const s of list)for(const key of this.keys(s)){const bin=this.bins.get(key)??[];bin.push(s);this.bins.set(key,bin);}}
 fork(){const copy=new RoofReservations();copy.bins=new Map([...this.bins].map(([key,bin])=>[key,[...bin]]));return copy;}
}

/** Circular intake/outlet bends with a horizontal S between them. The S uses
 * partial arcs for a small offset and two quarters plus a straight for a large
 * one. All paths finish with the same lateral tangent before turning upward. */
function routeSegments(start:Vec3,target:Vec3,side:number,height:number,radius:number,planRadius:number,fanAcross:number){
 const pieces:Vec3[][]=[],dir=-side,point=(x:number,y:number,z:number):Vec3=>({x,y,z});
 const line=(a:Vec3,b:Vec3)=>{if(Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)>1e-8)pieces.push([a,b]);};
 const arc=(a:Vec3,b:Vec3,ta:Vec3,tb:Vec3,r:number,angle:number)=>{const h=4/3*r*Math.tan(angle/4);pieces.push([a,point(a.x+ta.x*h,a.y+ta.y*h,a.z+ta.z*h),point(b.x-tb.x*h,b.y-tb.y*h,b.z-tb.z*h),b]);};
 const intake=point(start.x,start.y,height-radius),intakeEnd=point(start.x+dir*radius,start.y,height),across=point(fanAcross,start.y,height),before=point(target.x-dir*radius,target.y,height),up={x:0,y:0,z:1},forward={x:dir,y:0,z:0};
 line(start,intake);arc(intake,intakeEnd,up,forward,radius,Math.PI/2);line(intakeEnd,across);
 const dx=(before.x-across.x)*dir,dy=before.y-across.y,sign=Math.sign(dy)||1,r=Math.min(planRadius,dx/2);
 if(dx<=0||r<=0)return null;
 if(Math.abs(dy)<1e-8)line(across,before);
 else{
  const angle=Math.acos(Math.max(0,1-Math.abs(dy)/(2*r))),advance=r*Math.sin(angle),offset=r*(1-Math.cos(angle)),extra=dx-2*advance;
  const a=point(across.x+dir*extra,across.y,height),b=point(a.x+dir*advance,a.y+sign*offset,height),c=point(b.x,b.y+dy-2*sign*offset,height);
  const tangent={x:dir*Math.cos(angle),y:sign*Math.sin(angle),z:0};
  line(across,a);arc(a,b,forward,tangent,r,angle);line(b,c);arc(c,before,tangent,forward,r,angle);
 }
 const outlet=point(target.x,target.y,height+radius);arc(before,outlet,forward,up,radius,Math.PI/2);line(outlet,target);
 return {pieces,minRadius:Math.min(radius,r)};
}

/** Reserve both sides of a roof separately. End columns are assigned in source
 * column order, then a sampled capsule reservation selects a free height. The
 * original logical anchor is retained on group and route metadata; independent
 * cabinet collectors do not assert a connected upstream harness. */
export function packRackRoofRoutes(project:Project,jackets:Iterable<PhysicalRackJacket>,fixed:readonly FixedTrace[]=[],pipes:readonly RoofPipe[]=[]){
 const catalog=resolveCatalog(project),racks=new Map(project.equipment.map(e=>[e.id,e])),byRack=new Map<string,PhysicalRackJacket[]>();
 for(const j of jackets)if(j.group.routing==='overhead'&&j.points.length>5){const bin=byRack.get(j.group.rackId)??[];bin.push(j);byRack.set(j.group.rackId,bin);}
 for(const [id,all]of byRack){
  const rack=racks.get(id);if(!rack)continue;const item=catalog.items.get(rack.catalogId);if(!item)continue;
  const hall=project.halls.find(h=>h.id===rack.hallId),safe=(hall?.trayHeight??Infinity)-.09,rackFixed=fixed.filter(f=>f.rackId===id);
  // A row header may pass over many cabinets without belonging to any rack connection.
  const reach=Math.hypot(item.dims.w,item.dims.d)/2+.02;
  const nearby=pipes.filter(({hallId,a,b,radius})=>hallId===rack.hallId&&
   Math.min(a.z,b.z)-radius<=safe+.01&&Math.max(a.z,b.z)+radius>=(rack.elevation??0)+item.dims.h-.12&&
   (['x','y'] as const).every(k=>Math.min(a[k],b[k])-radius<=rack.position[k]+reach&&Math.max(a[k],b[k])+radius>=rack.position[k]-reach));
  const cacheKey=JSON.stringify([item.dims,rack.position,rack.rotationDeg,rack.elevation??0,safe,all.map(j=>[j.key,j.radiusM,j.managerFits,j.group.uStart,j.group.port,j.group.label,j.group.rotationDeg,j.points[3],j.group.points.at(-1)]),rackFixed.map(f=>[f.radiusM,f.signature]),nearby]);
  const cached=roofCache.get(cacheKey);
  if(cached){roofCache.delete(cacheKey);roofCache.set(cacheKey,cached);applyCached(all,cached);continue;}
  // Snap only rack-local planning coordinates (1 nm) so a rotated cabinet has
  // the same groups, grid rows and tie breaks despite trigonometric roundoff.
  const snap=(value:number)=>Math.round(value*1e9)/1e9;
  const angle=rack.rotationDeg*Math.PI/180,c=Math.cos(angle),s=Math.sin(angle),local=(p:Vec3)=>({x:snap(c*(p.x-rack.position.x)+s*(p.y-rack.position.y)),y:snap(-s*(p.x-rack.position.x)+c*(p.y-rack.position.y)),z:p.z}),world=(p:Vec3)=>({x:rack.position.x+c*p.x-s*p.y,y:rack.position.y+s*p.x+c*p.y,z:p.z});
  const maxRadius=all.reduce((r,j)=>Math.max(r,j.radiusM),0),pitch=2*maxRadius+.00075,radius=Math.max(.055,12*maxRadius),planRadius=Math.max(.05,11*maxRadius),columns=Math.floor((.06-maxRadius-(maxRadius+.000375))/pitch)+1;
  // Physical roof collectors belong to the cabinet. The logical tray anchor
  // belongs to the row and does not turn with a rotated cabinet. Preserve its
  // route-group spacing along a collector bay on its service face, bounded by the roof;
  // do not present this independent dressing as a connected upstream harness.
  // With coolant handoffs, keep each collector on the same face as its manager lane.
  const hasCoolant=rackFixed.some(trace=>trace.coolant);
  const collectorAnchor=(j:PhysicalRackJacket):Vec3=>{
   const p=j.group.points.at(-1)!;
   const face=hasCoolant?Math.sign(local(j.points[3]).y)||1:Math.cos((j.group.rotationDeg-rack.rotationDeg)*Math.PI/180)>=0?1:-1;
   return {x:0,y:face*snap(Math.min(item.dims.d/2-.11,Math.hypot(p.x-rack.position.x,p.y-rack.position.y))),z:p.z};
  };
  const compare=(a:PhysicalRackJacket,b:PhysicalRackJacket)=>a.group.uStart-b.group.uStart||(a.group.port??a.group.label).localeCompare(b.group.port??b.group.label,undefined,{numeric:true});
  // The intake can begin in the open side gutter below the top of the frame.
  // Reserve 2 mm above the central roof plate when the jacket first reaches it.
  const roofTop=(rack.elevation??0)+item.dims.h-.0075,plateHalf=item.dims.w/2-.045;
  const plateStarts=all.map(j=>{const x=Math.abs(local(j.points[3]).x),advance=Math.max(0,Math.min(radius,x-plateHalf-j.radiusM)),rise=Math.sqrt(Math.max(0,2*radius*advance-advance*advance));return roofTop+j.radiusM+.002-rise;});
  const roofFloor=Math.max(...plateStarts,...all.map(j=>j.points[3].z+.01))+radius;
  // Reject blocked outlet columns before assigning the jackets. Raising a bend
  // cannot clear a header that occupies the vertical leg above that bend.
  const headers=nearby.map(p=>({a:v(local(p.a)),b:v(local(p.b)),radius:p.radius}));
  const clearsPipes=(a:T.Vector3,b:T.Vector3,r:number)=>headers.every(p=>
   cableSegmentDistanceSquared(a,b,p.a,p.b).distanceSquared>=(r+p.radius)**2);
  const fixedSamples:Sample[]=[];
  const flatten=(path:T.Curve<T.Vector3>):T.Curve<T.Vector3>[]=>path instanceof T.CurvePath?path.curves.flatMap(flatten):[path];
  for(const trace of rackFixed)for(const curve of flatten(trace.path)){
   const points=curve.getPoints(Math.max(1,Math.ceil(curve.getLength()/(curve instanceof T.LineCurve3?.025:.003))));
   for(let i=1;i<points.length;i++){
    if(Math.max(points[i-1].y,points[i].y)+trace.radiusM<roofFloor-radius-maxRadius)continue;
    fixedSamples.push(...samples([[local({x:points[i-1].x,y:-points[i-1].z,z:points[i-1].y}),local({x:points[i].x,y:-points[i].z,z:points[i].y})]],trace.radiusM+.00015));
   }
  }
  for(const side of [-1,1]){
   const members=all.filter(j=>Math.sign(local(j.points[3]).x)===side),sourceRows=new Map<string,PhysicalRackJacket[]>(),bands=new Map<string,number>();
   if(!members.length)continue;
   for(const j of members){const p=local(j.points[3]),key=p.y.toFixed(9),row=sourceRows.get(key)??[];row.push(j);sourceRows.set(key,row);}
   // With a three-column front bank, keep single rear leads out of
   // the middle column so they clear the central run of collectors.
   const singleBand=[...sourceRows.values()].some(row=>row.length===3)?2:1;
   for(const row of sourceRows.values()){
    row.sort((a,b)=>Math.abs(local(a.points[3]).x)-Math.abs(local(b.points[3]).x));
    row.forEach((j,i)=>bands.set(j.key,row.length===1?singleBand:i===0?0:i===row.length-1?2:1));
   }
   const counts=[0,1,2].map(b=>members.filter(j=>bands.get(j.key)===b).length),widths:number[]=counts.map(n=>n?1:0);
   if(columns<widths.reduce((sum,w)=>sum+w,0)){for(const j of members){j.roofFits=false;j.roofFailure='anchor-capacity';}continue;}
   for(let remaining=columns-widths.reduce((a,b)=>a+b,0);remaining>0;remaining--){let best=0;for(let b=1;b<3;b++)if(counts[b]/(widths[b]+1)>counts[best]/(widths[best]+1))best=b;widths[best]++;}
   const begin=[0,widths[0],widths[0]+widths[1]];
   type Slot={j:PhysicalRackJacket;start:Vec3;anchor:Vec3;target:Vec3;column:number;row:number;sourceRow:string};
   const slots:Slot[]=[],occupied=new Set<string>(),groups=new Map<string,PhysicalRackJacket[]>();
   for(const j of members){const anchor=collectorAnchor(j),key=JSON.stringify([anchor.x,anchor.y,bands.get(j.key)]),g=groups.get(key)??[];g.push(j);groups.set(key,g);}
   const assign=(preferManager:boolean,columnCost:number)=>{
    slots.length=0;
    occupied.clear();
    for(const group of [...groups.values()].sort((a,b)=>collectorAnchor(a[0]).y-collectorAnchor(b[0]).y||bands.get(a[0].key)!-bands.get(b[0].key)!)){
     const anchor=collectorAnchor(group[0]),band=bands.get(group[0].key)!,cells:{column:number;row:number;x:number;y:number}[]=[];
     const search=headers.length ? .23 : .1,edge=item.dims.d/2-.04;
     for(let row=Math.ceil(Math.max(-edge,anchor.y-search)/pitch);row<=Math.floor(Math.min(edge,anchor.y+search)/pitch);row++)for(let column=begin[band];column<begin[band]+widths[band];column++)if(!occupied.has(`${column}/${row}`))cells.push({column,row,x:anchor.x+side*(maxRadius+.000375+column*pitch),y:row*pitch});
     const outlets=cells.filter(p=>clearsPipes(new T.Vector3(p.x,p.y,roofFloor),new T.Vector3(p.x,p.y,Math.max(anchor.z,Number.isFinite(safe)?safe:0)),maxRadius));
     // An extra outlet column also consumes a layer of bend height under a pipe.
     const center=group.reduce((sum,j)=>sum+local(j.points[3]).y,0)/group.length;
     const confined=outlets.length<cells.length;
     const cost=(p:typeof cells[number])=>confined?Math.abs(p.y-(preferManager?center:anchor.y))+p.column*pitch*columnCost:Math.abs(p.y-anchor.y);
     outlets.sort((a,b)=>cost(a)-cost(b)||a.column-b.column||a.row-b.row);
     const chosen=outlets.slice(0,group.length).sort((a,b)=>a.row-b.row||a.column-b.column);group.sort((a,b)=>local(a.points[3]).y-local(b.points[3]).y||Math.abs(local(a.points[3]).x)-Math.abs(local(b.points[3]).x)||compare(a,b));
     group.forEach((j,i)=>{const cell=chosen[i];if(!cell)return;occupied.add(`${cell.column}/${cell.row}`);const start=local(j.points[3]);slots.push({j,start,anchor:collectorAnchor(j),target:{x:cell.x,y:cell.y,z:j.group.points.at(-1)!.z},column:cell.column,row:cell.row,sourceRow:start.y.toFixed(9)});});
    }
   };
   assign(true,1);
   const fanAcross=side*(Math.min(...members.map(j=>Math.abs(local(j.points[3]).x)))-radius-2*maxRadius-.0005);
   type Placement={slot:Slot;height:number;layer:number;pieces:Vec3[][];minRadius:number};
   type Failure={slot:Slot;reason:string};
   const strategies=['tight','source-asc','source-desc','target-asc','target-desc','long','short','degree'];
   const solve=(strategy:string)=>{
    let reserved=new RoofReservations();reserved.add(fixedSamples);const placed:Placement[]=[],failed:Failure[]=[];
    for(const column of [...new Set(slots.map(s=>s.column))].sort((a,b)=>a-b)){
    const solveColumn=(order:string)=>{
     const localReserved=reserved.fork(),localPlaced:Placement[]=[],localFailed:Failure[]=[];
     const minimumFor=(slot:Slot)=>{let minimum=roofFloor+Math.abs(slot.target.x);for(const p of [...placed,...localPlaced]){if(p.slot.sourceRow===slot.sourceRow)minimum=Math.max(minimum,p.height+Math.abs(slot.start.x-p.slot.start.x));if(p.slot.row===slot.row)minimum=Math.max(minimum,p.height+Math.abs(slot.target.x-p.slot.target.x));}return minimum;};
     const columnSlots=slots.filter(s=>s.column===column),degree=new Map(columnSlots.map(a=>[a,columnSlots.filter(b=>a!==b&&Math.min(Math.max(a.start.y,a.target.y),Math.max(b.start.y,b.target.y))>=Math.max(Math.min(a.start.y,a.target.y),Math.min(b.start.y,b.target.y))).length]));
     const score=(a:Slot,b:Slot)=>order==='source-asc'?a.start.y-b.start.y:order==='source-desc'?b.start.y-a.start.y:order==='target-asc'?a.target.y-b.target.y:order==='target-desc'?b.target.y-a.target.y:order==='short'?Math.abs(a.target.y-a.start.y)-Math.abs(b.target.y-b.start.y):order==='long'?Math.abs(b.target.y-b.start.y)-Math.abs(a.target.y-a.start.y):order==='degree'?degree.get(b)!-degree.get(a)!:minimumFor(b)-minimumFor(a);
     const next=columnSlots.sort((a,b)=>score(a,b)||minimumFor(b)-minimumFor(a)||Math.abs(b.target.y-b.start.y)-Math.abs(a.target.y-a.start.y)||compare(a.j,b.j));
     for(const slot of next){
      const minimum=roofFloor+Math.ceil((minimumFor(slot)-roofFloor)/pitch-1e-8)*pitch;let accepted:ReturnType<typeof routeSegments>=null,selected:Sample[]=[],height=minimum,layer=0,reason='reservation';
      for(;layer<80;layer++,height=minimum+layer*pitch){
       const target={...slot.target,z:Math.max(slot.anchor.z,height+radius+.006)},candidate=routeSegments(slot.start,target,side,height,radius,planRadius,fanAcross);if(!candidate){reason='route-direction';break;}
       // 0.3 mm total reserve fits the unchanged 0.5 mm manager gap. A 3 mm
       // chord at a 50 mm radius deviates by about 0.023 mm from its curve.
       const points=samples(candidate.pieces,slot.j.radiusM+.00015);
       if(target.z<=safe&&points.every(p=>clearsPipes(p.a,p.b,p.radius))&&localReserved.fits(points)){accepted=candidate;selected=points;break;}
       if(target.z>safe){reason='headroom';break;}
      }
      if(!accepted){localFailed.push({slot,reason});continue;}
      localReserved.add(selected);localPlaced.push({slot,height,layer,pieces:accepted.pieces,minRadius:accepted.minRadius});
     }
     return {reserved:localReserved,placed:localPlaced,failed:localFailed,ceiling:Math.max(roofFloor,...localPlaced.map(p=>p.height)),sum:localPlaced.reduce((s,p)=>s+p.height,0)};
    };
    let bestColumn=solveColumn(strategy==='mixed'?'tight':strategy);
    if(strategy==='mixed')for(const order of strategies.slice(1)){const candidate=solveColumn(order);if(candidate.failed.length<bestColumn.failed.length||candidate.failed.length===bestColumn.failed.length&&(candidate.ceiling<bestColumn.ceiling-1e-8||Math.abs(candidate.ceiling-bestColumn.ceiling)<1e-8&&candidate.sum<bestColumn.sum))bestColumn=candidate;}
    reserved=bestColumn.reserved;placed.push(...bestColumn.placed);failed.push(...bestColumn.failed);
    }
    return {strategy,placed,failed};
   };
   let best=solve('tight');
   if(best.failed.length&&headers.length){
    // Moving the outlet across a header can free more space than changing
    // the order of the jackets within the same grid.
    for(const [manager,cost] of [[false,1],[true,2],[false,0],[true,4],[true,0],[false,3],[true,9]] as const){
     assign(manager,cost);
     const candidate=solve('tight');
     if(candidate.placed.length>best.placed.length)best=candidate;
     if(!best.failed.length)break;
    }
    if(best.failed.length)assign(true,1);
   }
   for(const strategy of [...strategies.slice(1),'mixed']){
    if(!best.failed.length)break;const candidate=solve(strategy);if(candidate.placed.length>best.placed.length)best=candidate;
   }
   // Do not leak a failure from a discarded grid into the winning assignment.
   for(const j of members){j.roofFits=false;j.roofFailure='anchor-capacity';}
   for(const {slot,reason}of best.failed){slot.j.roofFits=false;slot.j.roofFailure=reason;}
   for(const p of best.placed){
    const {slot,height,layer}=p,segments=p.pieces.map(points=>points.map(world)),endpoint=segments.at(-1)!.at(-1)!;
    const logicalAnchor=slot.j.group.points.at(-1)!;
    slot.j.roofRoute={segments,layer,radiusM:p.minRadius,anchorOffsetM:Math.hypot(endpoint.x-logicalAnchor.x,endpoint.y-logicalAnchor.y),logicalAnchor:{...logicalAnchor},handoff:'unbound-representative-route',fits:true,strategy:best.strategy};
    // The cabinet's manager datum rotates with the rack. The bend height is stored in the routed segments.
    slot.j.points[4].z=slot.j.group.points[4].z;
    slot.j.points[slot.j.points.length-2]={x:endpoint.x,y:endpoint.y,z:height};slot.j.points[slot.j.points.length-1]={...endpoint};slot.j.roofFits=true;delete slot.j.roofFailure;
   }
  }
  roofCache.set(cacheKey,structuredClone(all.map(j=>({key:j.key,roofRoute:j.roofRoute,roofFits:j.roofFits,roofFailure:j.roofFailure,height:j.points[4].z,before:j.points.at(-2)!,end:j.points.at(-1)!}))));
  if(roofCache.size>cacheLimit)roofCache.delete(roofCache.keys().next().value!);
 }
}
