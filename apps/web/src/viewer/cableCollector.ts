import * as T from 'three';
import type {CableTray,Hall,Vec3} from '@aidc/core';
import {roundedPath} from './cableGeometry.ts';
import type {CableObstacles} from './cableObstacles.ts';

/** Shared intake for the overview stem, selected cabinet and sampled trunk.
 * Reserve the last 100 mm for the turn onto the actual tray deck. */
export function collectorPoint(point:Vec3,hall:Hall,trays:readonly CableTray[]|undefined){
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
