import * as T from 'three';
import type {CableTray,Hall,Vec3,Prim} from '@aidc/core';
import type {PhysicalRackJacket} from './physicalRackJackets.ts';
import {filletedLead,physicalJacketLead,physicalJacketPath,roundedPath} from './cableGeometry.ts';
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

/** Model a slack branch from the cabinet upwards. Round the entry lip,
 * settle the jacket on the roof, then lift off tangentially towards the
 * common stem. This is a supported visual profile, not a tension solver. */
function supportedArm(start:T.Vector3,end:T.Vector3,roof:number,radius:number,stem:number,slot:T.Vector3|undefined,halfDepth:number,waypoint?:T.Vector3){
  const target=waypoint??end,surface=roof+radius+.002;
  // A long row of jackets needs room on the inside of the turn too.
  const bend=Math.min(Math.max(.032+radius,halfDepth+.028),surface-start.y-.001);
  if(bend<Math.max(radius,halfDepth)+.012||end.y-stem-roof<.17)return;
  const approach=target.clone().sub(start).setY(0);
  if(approach.length()<(!slot&&radius<=.006 ? .135 : .25))return;
  // Turn in the long direction of the existing brush slot. The whole
  // bundle must be above the sheet before it turns across the cabinet.
  const along=slot??approach.normalize();
  const lip=start.clone().setY(surface-bend);
  const seat=start.clone().setY(surface).addScaledVector(along,bend);
  const corner=seat.clone().addScaledVector(along,slot ? .085 : 0);
  const direction=target.clone().sub(corner).setY(0),run=direction.length();
  direction.normalize();
  // A short landing can overshoot the guide and turn back across the
  // incoming bundle. Try the other approach before folding over the lip.
  if(slot&&direction.dot(slot)<-.6)return;
  const lift=waypoint?run:Math.max(slot ? .09 : .035,run-Math.min(.4,.7*run));
  const toe=corner.clone().addScaledVector(direction,lift),neck=end.clone().setY(end.y-stem);
  const reach=Math.hypot(toe.x-neck.x,toe.z-neck.z),rise=neck.y-surface;
  if(reach<2*(radius+.032)||rise<2*(radius+.032))return;
  const path=new T.CurvePath<T.Vector3>();
  const quarter=4/3*Math.tan(Math.PI/8)*bend;
  path.add(new T.LineCurve3(start,lip));
  path.add(new T.CubicBezierCurve3(lip,lip.clone().setY(lip.y+quarter),seat.clone().addScaledVector(along,-quarter),seat));
  if(slot){
    for(const curve of filletedLead([seat,corner,toe],.064,false).curves)path.add(curve);
  }else path.add(new T.LineCurve3(seat,toe));
  const vertical=Math.min(.09,.4*rise);
  const horizontal=Math.max(Math.min(.55*reach,.145),Math.sqrt(2*(.032+radius)*(rise-vertical)/3));
  if(horizontal>=reach)return;
  path.add(new T.CubicBezierCurve3(toe,toe.clone().addScaledVector(direction,horizontal),neck.clone().setY(neck.y-vertical),neck));
  path.add(new T.LineCurve3(neck,end));
  return path;
}

/** Prefer a supported inverted Y. Restricted roof space can require a
 * suspended branch or a detour past a power tap-off. */
export function trayForkArm(start:T.Vector3,end:T.Vector3,rackId:string,radius:number,obstacles:CableObstacles,halfDepth=0,clearance=radius){
  const roof=obstacles.roofSkins.get(rackId)??obstacles.roofs.get(rackId);
  if(roof===undefined||start.y>roof||end.y-roof<.26)return;
  const opening=obstacles.roofSlots.get(rackId);
  const slot=opening?.axis.clone();
  if(slot&&opening&&start.clone().sub(opening.center).dot(slot)>0)slot.negate();
  for(const stem of [.14,.18,.095]){
    const path=supportedArm(start,end,roof,radius,stem,slot,halfDepth);
    if(path&&!obstacles.hit(path,clearance,rackId))return path;
  }
  // A thin lead can clear the brush vertically, round its lip above
  // the skin, then follow the roof toward the drop without a lateral jog.
  if(radius<=.006&&halfDepth===0){
    const lead=supportedArm(start,end,roof+.012,radius,.12,undefined,0);
    if(lead&&!obstacles.hit(lead,clearance,rackId))return lead;
  }
  const guide=obstacles.guides.get(rackId);
  if(guide){
    // Cross below the power rail, outboard of the tap-off, then turn
    // towards the guide while still low enough to clear the enclosure.
    const along=guide.meta?.axis==='y'?'z':'x';
    const across=along==='x'?'z':'x';
    const toe=end.clone();
    toe[along]+=T.MathUtils.clamp(start[along]-end[along],-.245,.245);
    toe[across]+=T.MathUtils.clamp(start[across]-end[across],-.14,.14);
    for(const stem of [.14,.18,.095]){
      const path=supportedArm(start,end,roof,radius,stem,slot,halfDepth,toe);
      if(path&&!obstacles.hit(path,clearance,rackId))return path;
    }
  }
  for(const [lift,stem] of [[.08,.136],[.08,.18],[.125,.136]]){
    if(end.y-stem<roof+lift+.045)continue;
    const path=filletedLead([start,start.clone().setY(roof+lift),end.clone().setY(end.y-stem),end],.072,false);
    if(!obstacles.hit(path,clearance,rackId))return path;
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
  const lead=physicalJacketLead(jacket);
  const joined=new T.CurvePath<T.Vector3>();
  joined.add(lead);
  const clearLead=!obstacles.hit(joined,radiusM,group.rackId);
  const arm=clearLead&&trayForkArm(lead.getPoint(1),target,group.rackId,radiusM,obstacles);
  if(arm){
    for(const curve of arm.curves)joined.add(curve);
    return joined;
  }
  const path=physicalJacketPath(jacket);
  if(!obstacles.hit(path,radiusM,group.rackId)){
    const start=path.getPoint(1);
    if(start.distanceTo(target)<.001)return path;
    const extension=collectorLead(start,target,radiusM,obstacles);
    if(extension){
      for(const curve of extension.curves)path.add(curve);
      return path;
    }
  }
  if(!clearLead)return;
  const bypass=roofBypass(lead.getPoint(1),target,group.rackId,radiusM,obstacles);
  if(!bypass)return;
  for(const curve of bypass.curves)joined.add(curve);
  return joined;
}
