import * as T from 'three';
import type {CableTray,Hall,Vec3,Prim} from '@aidc/core';
import type {PhysicalRackJacket} from './physicalRackJackets.ts';
import {physicalJacketLead,physicalJacketPath,roundedPath} from './cableGeometry.ts';
import type {CableObstacles} from './cableObstacles.ts';

/** Shared intake for the overview stem, selected cabinet and sampled trunk.
 * Reserve the last 100 mm for the turn onto the actual tray deck. */
export function collectorPoint(point:Vec3,hall:Hall,trays:readonly CableTray[]|undefined,guide?:Prim){
  // The lane offset belongs on the deck. Keep the entire sampled bundle
  // inside the smaller guide until it clears the retaining loop.
  if(guide&&Math.hypot(point.x-guide.a.x,point.y-guide.a.y)<=.13){
    const limit=guide.halfW*.30;
    point={...point,x:guide.a.x+limit*(point.x-guide.a.x)/.13,
      y:guide.a.y+limit*(point.y-guide.a.y)/.13};
  }
  let deck=Infinity;
  for(const tray of trays??[]){
    if(tray.hallId!==hall.id)continue;
    for(let i=1;i<tray.points.length;i++){
      const a=tray.points[i-1],b=tray.points[i];
      if(Math.abs(a.z-b.z)>1e-6||a.z<=point.z)continue;
      const x=b.x-a.x,y=b.y-a.y,t=T.MathUtils.clamp(((point.x-a.x)*x+(point.y-a.y)*y)/(x*x+y*y),0,1);
      if(Math.hypot(point.x-a.x-x*t,point.y-a.y-y*t)<=tray.widthM/2+.01)deck=Math.min(deck,a.z);
    }
  }
  return Number.isFinite(deck)?{...point,z:Math.max(point.z,Math.min(deck-.10,hall.trayHeight-.09))}:point;
}

/** A visual fan-in to the representative trunk, kept separate from measured
 * port-to-port lengths and from the per-cage roof reservation. */
export function collectorLead(start:T.Vector3,end:T.Vector3,radius:number,obstacles:CableObstacles){
  const rise=end.y-start.y,run=Math.hypot(end.x-start.x,end.z-start.z);
  if(rise<.02)return;
  const vertical=new T.Vector3(0,1,0);
  for(const t of [.5,.65,.35]){
    const path=new T.CurvePath<T.Vector3>();
    if(run<rise){
      path.add(new T.CubicBezierCurve3(start,start.clone().addScaledVector(vertical,rise*t),
        end.clone().addScaledVector(vertical,-rise*(1-t)),end));
    }else{
      const y=start.y+t*rise;
      path.curves.push(...roundedPath([start,start.clone().setY(y),end.clone().setY(y),end],.10).curves);
    }
    if(!obstacles.hit(path,radius))return path;
  }
}

/** Preserve the reserved socket and manager. If the roof sweep would pass
 * through a tap-off, cross the power corridor beside the box, then turn
 * along the data side of the rack and enter the guide vertically. */
export function roofBypass(start:T.Vector3,end:T.Vector3,rackId:string,radius:number,obstacles:CableObstacles){
  const guide=obstacles.guides.get(rackId),roof=obstacles.roofs.get(rackId);
  if(!guide||roof===undefined)return;
  const along=guide.meta?.axis==='y'?'z':'x',across=along==='x'?'z':'x';
  // Keep neighbouring manager columns staggered through the open side bay.
  const spread=Math.abs(start[along]-end[along]);
  const offset=Math.min(.055,Math.max(0,spread-.23));
  for(const lift of [.085+offset,.07,.16,.22,.28]){
    const y=roof+lift;
    if(y<start.y+.012||y>end.y-.055)continue;
    const a=start.clone().setY(y),b=end.clone().setY(y);
    const elbow=a.clone();
    elbow[across]=b[across];
    const points=[start,a,elbow,b,end].filter((p,i,all)=>!i||p.distanceToSquared(all[i-1])>1e-10);
    const path=roundedPath(points,.065);
    if(!obstacles.hit(path,radius,rackId))return path;
  }
}

/** Join a reserved route to the same guide used by the tray trunk. */
export function jacketCollector(jacket:PhysicalRackJacket,target:T.Vector3,obstacles:CableObstacles){
  const {radiusM,group}=jacket;
  const path=physicalJacketPath(jacket);
  if(!obstacles.hit(path,radiusM,group.rackId)){
    const start=path.getPoint(1);
    if(start.distanceTo(target)<.001)return path;
    const lead=collectorLead(start,target,radiusM,obstacles);
    if(lead){
      for(const curve of lead.curves)path.add(curve);
      return path;
    }
  }
  const lead=physicalJacketLead(jacket);
  const bypass=roofBypass(lead.getPoint(1),target,group.rackId,radiusM,obstacles);
  if(!bypass)return;
  const joined=new T.CurvePath<T.Vector3>();
  joined.add(lead);
  for(const curve of bypass.curves)joined.add(curve);
  if(!obstacles.hit(joined,radiusM,group.rackId))return joined;
}
