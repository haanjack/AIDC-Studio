import * as T from 'three';
import {mergeGeometries} from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {resolveCatalog,type Project} from '@aidc/core';
import type {PhysicalRackJacket} from './physicalRackJackets.ts';
import {physicalRackCords,RelaxedLead} from './cableGeometry.ts';
import {equipmentMatrix} from './coords.ts';
import {rackBundleTies} from './rackBundleTies.ts';
import {networkServiceBand} from './rackNetworkProfile.ts';
import {bevelBox,metricSurfaceUV} from './assets/industrialGeometry.ts';
import {mountingPlate} from './rackMountingHardware.ts';

export const CABLE_SUPPORT_MODEL='rack-retention-bands/4';
type Component={kind:'band'|'anchor'|'fastener';center:[number,number,number];size:[number,number,number]};
export interface CableSupport {
  rackId:string;side:number;face:number;heightM:number;nominalHeightM:number;cages:number;components:Component[];
}
const flatten=(curve:T.Curve<T.Vector3>):T.Curve<T.Vector3>[]=>curve instanceof T.CurvePath?curve.curves.flatMap(flatten):[curve];

/** Conservative control-hull bounds, used only to reject proposed supports.
 * No cable is moved or hidden to make a band fit. Unknown curves stay unsupported. */
function cordBounds(path:T.Curve<T.Vector3>,radius:number,inverse:T.Matrix4) {
  if(!Number.isFinite(radius)||radius<=0)return null;
  const result:T.Box3[]=[];
  const hulls=(points:T.Vector3[],depth:number):T.Vector3[][]=>{
    if(!depth)return [points];
    let row=points;const left=[row[0]],right=[row.at(-1)!];
    while(row.length>1){row=row.slice(0,-1).map((p,i)=>p.clone().lerp(row[i+1],.5));left.push(row[0]);right.push(row.at(-1)!);}
    return [...hulls(left,depth-1),...hulls(right.reverse(),depth-1)];
  };
  for(const curve of flatten(path)) {
    let points:T.Vector3[],sag=0;
    if(curve instanceof T.CubicBezierCurve3)points=[curve.v0,curve.v1,curve.v2,curve.v3];
    else if(curve instanceof T.QuadraticBezierCurve3)points=[curve.v0,curve.v1,curve.v2];
    else if(curve instanceof T.LineCurve3)points=[curve.v1,curve.v2];
    else if(curve instanceof RelaxedLead) {
      points=[curve.getPoint(0),curve.getPoint(1)];sag=Math.max(0,(points[0].y+points[1].y)/2-curve.getPoint(.5).y);
    }else return null;
    if(points.some(p=>![p.x,p.y,p.z].every(Number.isFinite)))return null;
    for(const controls of hulls(points,points.length>2?3:0)) {
      const bounds=new T.Box3().setFromPoints(controls.map(p=>p.clone().applyMatrix4(inverse)));
      bounds.min.y-=sag;bounds.expandByScalar(radius+.000025);result.push(bounds);
    }
  }
  return result;
}

/** Subtract conservative blocked height intervals for fixed X/Z footprints.
 * A 50 um reserve also covers conversion to float mesh coordinates. Returned
 * centres stay strictly outside touching bounds; a coarse height grid is not used. */
export function nearestRetentionHeight(components:readonly Component[],bounds:readonly T.Box3[],range:{min:number;max:number},preferred:number):number|null {
  const reserve=.00005,epsilon=.0000001,blocked:[number,number][]=[];
  if(range.max-range.min<=2*epsilon)return null;
  for(const c of components) {
    const [x,,z]=c.center,[sx,sy,sz]=c.size;
    for(const b of bounds)if(b.min.x<=x+sx/2&&b.max.x>=x-sx/2&&b.min.z<=z+sz/2&&b.max.z>=z-sz/2) {
      const lo=b.min.y-sy/2-reserve,hi=b.max.y+sy/2+reserve;
      if(lo<=range.max&&hi>=range.min)blocked.push([lo,hi]);
    }
  }
  blocked.sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
  let cursor=range.min,best:number|null=null;
  const consider=(lo:number,hi:number)=>{
    if(hi-lo<=2*epsilon)return;
    const y=T.MathUtils.clamp(preferred,lo+epsilon,hi-epsilon);
    if(best===null||Math.abs(y-preferred)<Math.abs(best-preferred)-1e-10||Math.abs(Math.abs(y-preferred)-Math.abs(best-preferred))<1e-10&&y<best)best=y;
  };
  for(const [lo,hi]of blocked){if(lo>cursor)consider(cursor,Math.min(lo,range.max));cursor=Math.max(cursor,hi);if(cursor>=range.max)break;}
  if(cursor<range.max)consider(cursor,range.max);
  return best;
}

function terminalManagerStart(jacket:PhysicalRackJacket) {
  const route=jacket.serviceRoute;if(!route)return null;
  const vertical=(p:typeof route.segments[number])=>p.length===2&&p[1].z>p[0].z&&Math.hypot(p[1].x-p[0].x,p[1].y-p[0].y)<1e-8;
  let index=route.segments.length-1;
  if(route.roles[index]!=='vertical-manager'||!vertical(route.segments[index]))return null;
  while(index>0&&route.roles[index-1]==='vertical-manager'){
    const prior=route.segments[index-1],next=route.segments[index];
    if(!vertical(prior)||Math.hypot(prior[1].x-next[0].x,prior[1].y-next[0].y,prior[1].z-next[0].z)>1e-8)break;
    index--;
  }
  return route.segments[index][0];
}

/** Generic thin retention bands bolted to the existing cabinet sidewall.
 * They surround occupied straight manager stems and reject any conservative
 * full-cord hull intersection. Not a manufacturer support/load/spacing rating. */
export function planRackCableSupports(project:Project,jackets:readonly PhysicalRackJacket[]) {
  const catalog=resolveCatalog(project),supports:CableSupport[]=[],diagnostics:{rackId:string;side:number;face:number;candidateHeightM:number;reason:string}[]=[];
  for(const rack of project.equipment) {
    const item=catalog.items.get(rack.catalogId),band=item&&networkServiceBand(item);
    if(!item||!band)continue;
    const members=jackets.filter(j=>j.group.rackId===rack.id),world=equipmentMatrix(rack.position.x,rack.position.y,rack.rotationDeg,rack.elevation??0),inverse=world.clone().invert();
    const cords=[...physicalRackCords(members).values()],hulls=cords.map(c=>cordBounds(c.path,c.representative.radiusM,inverse));
    if(hulls.some(h=>!h)){diagnostics.push({rackId:rack.id,side:0,face:0,candidateHeightM:0,reason:'unsupported-cord-geometry'});continue;}
    const bounds=hulls.flatMap(h=>h!);
    const stems=members.filter(j=>j.roofRoute?.segments[0]?.length).flatMap(j=>{
      // The straight run begins at the terminal service segment, 25 mm before
      // points[3] in this profile. That bookkeeping point is not the first stem.
      const first=terminalManagerStart(j);if(!first)return [];
      const start=new T.Vector3(first.x,first.z,-first.y).applyMatrix4(inverse),end=j.roofRoute!.segments[0].at(-1)!;
      const top=new T.Vector3(end.x,end.z,-end.y).applyMatrix4(inverse);
      return [{j,start,top,side:Math.sign(start.x),face:Math.cos((j.group.rotationDeg-rack.rotationDeg)*Math.PI/180)>=0?1:-1}];
    }).filter(s=>s.start.distanceTo(s.top)>.02&&Math.hypot(s.start.x-s.top.x,s.start.z-s.top.z)<1e-8);
    for(const side of [-1,1])for(const face of [-1,1]) {
      const candidates=stems.filter(s=>s.side===side&&s.face===face);let previous=-Infinity;
      for(let nominal=.32;nominal<item.dims.h-.12;nominal+=.22) {
        const min=Math.max(.18,nominal-.109,previous+.15),max=Math.min(item.dims.h-.08,nominal+.109);
        if(max<=min)continue;
        // Occupancy changes only when a stem enters/leaves the support slab.
        // Solve each constant-occupancy interval at the closest free height.
        const boundaries=[...new Set([min,max,...candidates.flatMap(s=>[s.start.y+.012,s.top.y-.012]).filter(y=>y>min&&y<max)])].sort((a,b)=>a-b);
        let active=false,best:CableSupport|null=null;
        for(let interval=1;interval<boundaries.length;interval++) {
          const range={min:boundaries[interval-1],max:boundaries[interval]},y=(range.min+range.max)/2;
          const crossing=candidates.filter(s=>s.start.y+.012<y&&s.top.y-.012>y);if(!crossing.length)continue;active=true;
          const minX=Math.min(...crossing.map(s=>Math.abs(s.start.x)-s.j.radiusM)),lo=Math.min(...crossing.map(s=>-face*s.start.z-s.j.radiusM)),hi=Math.max(...crossing.map(s=>-face*s.start.z+s.j.radiusM));
          const gap=.00035,wall=.0005,anchorX=item.dims.w/2-.014,inner=minX-gap-wall/2,near=lo-gap-wall/2,far=hi+gap+wall/2;
          if(inner-wall/2<band.minX-.001||anchorX<=inner)continue;
          const components:Component[]=[],add=(kind:Component['kind'],x:number,d:number,sx:number,sy:number,sd:number)=>components.push({kind,center:[side*x,y,-face*d],size:[sx,sy,sd]});
          add('band',inner,(near+far)/2,wall,.012,far-near+wall);
          for(const [d,sign]of [[near,-1],[far,1]]) {
            add('band',(inner+anchorX)/2,d,anchorX-inner,.012,wall);
            add('anchor',anchorX-.0004,d+sign*.0065,.0008,.018,.012);
            // Conical head is flush with the pierced foot's inner face, rather
            // than projecting into the reserved outer cable column.
            add('fastener',anchorX-.00055,d+sign*.0065,.0005,.0036,.0036);
          }
          const height=nearestRetentionHeight(components,bounds,range,nominal);if(height===null)continue;
          components.forEach(c=>c.center[1]=height);
          if(best===null||Math.abs(height-nominal)<Math.abs(best.heightM-nominal)-1e-10||Math.abs(Math.abs(height-nominal)-Math.abs(best.heightM-nominal))<1e-10&&height<best.heightM)best={rackId:rack.id,side,face,heightM:height,nominalHeightM:nominal,cages:crossing.length,components};
        }
        if(best){supports.push(best);previous=best.heightM;}
        else if(active)diagnostics.push({rackId:rack.id,side,face,candidateHeightM:nominal,reason:'no-clear-retention-plane'});
      }
    }
  }
  return {supports,diagnostics};
}

export function rackCableSupportGeometry(project:Project,jackets:readonly PhysicalRackJacket[]) {
  const plan=planRackCableSupports(project,jackets),racks=new Map(project.equipment.map(r=>[r.id,r])),parts:{rackId:string;kind:Component['kind'];geometry:T.BufferGeometry}[]=[],buckets=new Map<string,{rackId:string;kind:Component['kind'];geometries:T.BufferGeometry[]}>();
  for(const support of plan.supports) {
    const rack=racks.get(support.rackId)!,matrix=equipmentMatrix(rack.position.x,rack.position.y,rack.rotationDeg,rack.elevation??0);
    for(const c of support.components) {
      const side=Math.sign(c.center[0]);
      const source=c.kind==='fastener'?new T.CylinderGeometry(c.size[1]/2,c.size[1]/4,c.size[0],16):c.kind==='anchor'?mountingPlate(c.size[2],c.size[1],[{x:0,y:0,width:.0036,height:.0036}],c.size[0]):bevelBox(...c.size,.00015);
      if(c.kind==='fastener')source.rotateZ(side*Math.PI/2);
      if(c.kind==='anchor'){source.rotateY(side*Math.PI/2);source.translate(-side*c.size[0]/2,0,0);}
      const g=source.index?source.toNonIndexed():source;if(g!==source)source.dispose();
      g.translate(...c.center);metricSurfaceUV(g);g.applyMatrix4(matrix);
      const key=JSON.stringify([support.rackId,c.kind]),bucket=buckets.get(key)??{rackId:support.rackId,kind:c.kind,geometries:[]};bucket.geometries.push(g);buckets.set(key,bucket);
    }
  }
  const catalog=resolveCatalog(project),ties:{rackId:string;count:number}[]=[];
  const cabinets=new Map<string,PhysicalRackJacket[]>();
  const localStops=new Map<string,number>();
  for(const j of jackets){
    const members=cabinets.get(j.group.rackId)??[];
    members.push(j);cabinets.set(j.group.rackId,members);
  }
  for(const [rackId,members] of cabinets){
    const rack=racks.get(rackId);
    if(!rack)continue;
    const item=catalog.items.get(rack.catalogId);
    if(!item||!['network-rack','gpu-rack','cpu-rack','storage-rack','mgmt-rack'].includes(item.category))continue;
    const matrix=equipmentMatrix(rack.position.x,rack.position.y,rack.rotationDeg,rack.elevation);
    const straps=rackBundleTies(members,matrix,item.dims,item.category==='network-rack');
    if(straps.length)ties.push({rackId,count:straps.length});
    // A shared local cage has no known breakout harness. End each lead in
    // its own reserved lane within the cabinet, at the last retention band
    // where possible. A solid box across the bank would cut through fibres.
    const inverse=matrix.clone().invert();
    for(const j of members){
      if(!j.unresolvedLocalCollector||j.localCord||j.group.routing!=='local'||!terminalManagerStart(j))continue;
      const p=j.points[3],local=new T.Vector3(p.x,p.z,-p.y).applyMatrix4(inverse);
      const side=Math.sign(local.x),face=Math.cos((j.group.rotationDeg-rack.rotationDeg)*Math.PI/180)>=0?1:-1;
      const ceiling=Math.min(item.dims.h-.025,(j.roofRoute?.segments[0]?.at(-1)?.z??Infinity)-(rack.elevation??0));
      const bands=plan.supports.filter(s=>s.rackId===rackId&&s.side===side&&s.face===face&&s.heightM>=local.y+.012&&s.heightM<=ceiling);
      const stop=bands.at(-1)?.heightM??Math.min(ceiling,local.y+.025);
      localStops.set(j.key,(rack.elevation??0)+Math.max(stop,local.y));
    }
    if(straps.length){
      const key=JSON.stringify([rackId,'band']);
      const bucket=buckets.get(key)??{rackId,kind:'band' as const,geometries:[]};
      bucket.geometries.push(...straps);
      buckets.set(key,bucket);
    }
  }
  for(const bucket of buckets.values()){const geometry=mergeGeometries(bucket.geometries,false);bucket.geometries.forEach(g=>g.dispose());if(geometry)parts.push({rackId:bucket.rackId,kind:bucket.kind,geometry});}
  return {...plan,parts,localStops,record:{ties,schema:'aidc.cable-supports/1',geometryModel:CABLE_SUPPORT_MODEL,basis:'generic-rack-retention',stemStart:'terminal-vertical-chain',heightPacking:'free-plane-intervals/1',fastenerProfile:'pierced-foot+flush-conical-head',bands:plan.supports.map(({components,...s})=>s),diagnostics:plan.diagnostics,scope:'Sidewall retention around straight network stems and flexible wraps around gathered leads and front or rear risers. No manufacturer load/spacing certification, full support coverage or upstream harness acceptance.'}};
}
