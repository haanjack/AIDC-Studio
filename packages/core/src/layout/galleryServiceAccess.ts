import { regionContainsRect } from '../facility/geometry.ts';
import { rectsOverlap } from '../model/geometry.ts';
import type { Hall, PipeRun, Rect, Vec3 } from '../model/types.ts';
import { clearsGalleryObstacles, type GalleryObstacle } from './galleryElevation.ts';

export function galleryInspectionPoints(points:readonly Vec3[]):Vec3[]{
  const distinct=points.filter((point,i)=>i===0||Math.hypot(
    point.x-points[i-1].x,point.y-points[i-1].y,point.z-points[i-1].z)>1e-6);
  const direction=(a:Vec3,b:Vec3)=>[b.x-a.x,b.y-a.y,b.z-a.z].map(delta=>Math.abs(delta)>1e-6?Math.sign(delta):0).join(',');
  return distinct.filter((point,i)=>i===0||i===distinct.length-1||
    direction(distinct[i-1],point)!==direction(point,distinct[i+1]));
}

/** Audit the work area and approach geometry at junctions and elbows of the bank-to-rack feed. */
export function galleryServiceAccess(hall:Hall,floorBlockers:readonly Rect[],obstacles:readonly GalleryObstacle[]){
  const width=hall.layoutPolicy?.corridors?.egressM??1.2;
  const half=width/2;
  // Try a work area under the fitting and nearby offsets within half the design corridor width.
  const offsets=[{x:0,y:0},...[half/2,half].flatMap(radius=>Array.from({length:8},(_,i)=>({
    x:radius*Math.cos(i*Math.PI/4),y:radius*Math.sin(i*Math.PI/4),
  })))];
  const cache=new Map<string,'floor'|'overhead'|null>();
  const blockedBy=(point:Vec3,margin:number)=>{
    const key=`${point.x},${point.y},${point.z},${margin}`;
    const cached=cache.get(key);
    if(cached!==undefined)return cached;
    let result:'floor'|'overhead'|null='floor';
    for(const offset of offsets){
      const x=point.x+offset.x,y=point.y+offset.y;
      const patch={x:x-half,y:y-half,w:width,d:width};
      if(!regionContainsRect(hall,patch)||floorBlockers.some(rect=>rectsOverlap(patch,rect)))continue;
      result='overhead';
      const approach=[{x,y,z:0},{x,y,z:point.z},point];
      if(!clearsGalleryObstacles(approach,obstacles,margin))continue;
      result=null;
      break;
    }
    cache.set(key,result);
    return result;
  };
  return (feeds:readonly PipeRun[],approachMargin:(run:PipeRun)=>number)=>{
    const points=feeds.flatMap(run=>galleryInspectionPoints(run.points).map(at=>({
      at,zone:run.loopId??run.id,system:run.system,blocker:blockedBy(at,approachMargin(run)),
    })));
    const blocked=points.filter(point=>point.blocker!==null);
    return {total:points.length,blocked};
  };
}
