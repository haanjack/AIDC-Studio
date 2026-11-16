import * as T from 'three';
import {mergeGeometries} from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {resolveCatalog,type Project} from '@aidc/core';
import type {PhysicalRackJacket} from './physicalRackJackets.ts';
import {physicalRackCords} from './cableGeometry.ts';
import {equipmentMatrix} from './coords.ts';
import {networkServiceBand} from './rackNetworkProfile.ts';
import {bevelBox,metricSurfaceUV} from './assets/industrialGeometry.ts';

export const CABLE_SUPPORT_MODEL='sidewall-retention-bands/1';
type Component={kind:'band'|'anchor'|'fastener';center:[number,number,number];size:[number,number,number]};
export interface CableSupport {
  rackId:string;side:number;face:number;heightM:number;cages:number;components:Component[];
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
    else if(curve.constructor.name==='RelaxedLead') {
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
    const stems=members.filter(j=>j.serviceRoute&&j.roofRoute?.segments[0]?.length).map(j=>{
      const start=new T.Vector3(j.points[3].x,j.points[3].z,-j.points[3].y).applyMatrix4(inverse),end=j.roofRoute!.segments[0].at(-1)!;
      const top=new T.Vector3(end.x,end.z,-end.y).applyMatrix4(inverse);
      return {j,start,top,side:Math.sign(start.x),face:Math.cos((j.group.rotationDeg-rack.rotationDeg)*Math.PI/180)>=0?1:-1};
    }).filter(s=>s.start.distanceTo(s.top)>.02&&Math.hypot(s.start.x-s.top.x,s.start.z-s.top.z)<1e-8);
    for(const side of [-1,1])for(const face of [-1,1]) {
      const candidates=stems.filter(s=>s.side===side&&s.face===face);let previous=-Infinity;
      for(let nominal=.32;nominal<item.dims.h-.12;nominal+=.22) {
        let active=false,accepted=false;
        for(const offset of [0,-.03,.03,-.06,.06,-.09,.09]) {
          const y=nominal+offset;if(y<.18||y>=item.dims.h-.08||y-previous<.15)continue;
          const crossing=candidates.filter(s=>s.start.y+.012<y&&s.top.y-.012>y);if(!crossing.length)continue;active=true;
          const minX=Math.min(...crossing.map(s=>Math.abs(s.start.x)-s.j.radiusM)),lo=Math.min(...crossing.map(s=>-face*s.start.z-s.j.radiusM)),hi=Math.max(...crossing.map(s=>-face*s.start.z+s.j.radiusM));
          const gap=.00035,wall=.0005,anchorX=item.dims.w/2-.014,inner=minX-gap-wall/2,near=lo-gap-wall/2,far=hi+gap+wall/2;
          if(inner-wall/2<band.minX-.001||anchorX<=inner)continue;
          const components:Component[]=[],add=(kind:Component['kind'],x:number,d:number,sx:number,sy:number,sd:number)=>components.push({kind,center:[side*x,y,-face*d],size:[sx,sy,sd]});
          add('band',inner,(near+far)/2,wall,.012,far-near+wall);
          for(const [d,sign]of [[near,-1],[far,1]]) {
            add('band',(inner+anchorX)/2,d,anchorX-inner,.012,wall);
            add('anchor',anchorX-.0004,d+sign*.0065,.0008,.018,.012);
            add('fastener',anchorX-.0011,d+sign*.0065,.0014,.0036,.0036);
          }
          const occupied=components.some(c=>{const box=new T.Box3().setFromCenterAndSize(new T.Vector3(...c.center),new T.Vector3(...c.size));return bounds.some(b=>b.intersectsBox(box));});
          if(occupied)continue;
          supports.push({rackId:rack.id,side,face,heightM:y,cages:crossing.length,components});previous=y;accepted=true;break;
        }
        if(active&&!accepted)diagnostics.push({rackId:rack.id,side,face,candidateHeightM:nominal,reason:'no-clear-retention-plane'});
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
      const source=c.kind==='fastener'?new T.CylinderGeometry(c.size[1]/2,c.size[1]/2,c.size[0],8):bevelBox(...c.size,.00015);
      if(c.kind==='fastener')source.rotateZ(Math.PI/2);
      const g=source.index?source.toNonIndexed():source;if(g!==source)source.dispose();
      g.translate(...c.center);metricSurfaceUV(g);g.applyMatrix4(matrix);
      const key=JSON.stringify([support.rackId,c.kind]),bucket=buckets.get(key)??{rackId:support.rackId,kind:c.kind,geometries:[]};bucket.geometries.push(g);buckets.set(key,bucket);
    }
  }
  for(const bucket of buckets.values()){const geometry=mergeGeometries(bucket.geometries,false);bucket.geometries.forEach(g=>g.dispose());if(geometry)parts.push({rackId:bucket.rackId,kind:bucket.kind,geometry});}
  return {...plan,parts,record:{schema:'aidc.cable-supports/1',geometryModel:CABLE_SUPPORT_MODEL,basis:'generic-sidewall-retention',bands:plan.supports.map(({components,...s})=>s),diagnostics:plan.diagnostics,scope:'Sidewall retention around occupied straight network manager stems; conservative cord-hull guard. No manufacturer load/spacing certification, full support coverage or upstream harness acceptance.'}};
}
