import type { Prim } from '../scene/prims.ts';
import { round6 } from '../model/geometry.ts';
import type { Busway, CableTray, Containment, Hall, LayoutReservation, Vec3 } from '../model/types.ts';
import { galleryDoor,galleryPipeOpening,type GalleryOpening } from './galleryEnclosure.ts';
import { keepoutDoor } from '../scene/shell.ts';

export interface GalleryObstacle { min: Vec3; max: Vec3; front?: Pick<LayoutReservation,'axis'|'rect'>; door?:GalleryOpening }

export function galleryDividerObstacle(hall:Hall,divider:LayoutReservation):GalleryObstacle{
  const {x,y,w,d}=divider.rect;
  const box:GalleryObstacle={min:{x,y,z:0},max:{x:x+w,y:y+d,z:divider.dividerHeightM??hall.clearHeight}};
  if(divider.galleryBoundary==='front'){
    box.front=divider;
    const door=galleryDoor(hall,divider),axis=divider.axis;
    if(door)box.door={lo:door.rect[axis],hi:door.rect[axis]+door.rect[axis==='x'?'w':'d'],bottom:0,top:keepoutDoor(door).clearHeightM};
  }
  return box;
}

/** Modelled footprints only. A service tier by itself occupies no plan space. */
export function galleryObstacles(
  hall: Hall,
  trays: readonly Pick<CableTray,'points'|'widthM'>[],
  busways: readonly Busway[],
  containments: readonly Containment[],
  reservations: readonly LayoutReservation[],
  lights: readonly Prim[],
): GalleryObstacle[] {
  const boxes: GalleryObstacle[] = [];
  const addSegments = (points: readonly Vec3[], halfWidth: number, below: number, above: number) => {
    for(let i=1;i<points.length;i++){
      const a=points[i-1],b=points[i];
      boxes.push({
        min:{x:Math.min(a.x,b.x)-halfWidth,y:Math.min(a.y,b.y)-halfWidth,z:Math.min(a.z,b.z)-below},
        max:{x:Math.max(a.x,b.x)+halfWidth,y:Math.max(a.y,b.y)+halfWidth,z:Math.max(a.z,b.z)+above},
      });
    }
  };
  // Stored tray width is the usable width. Include the modeled ladder rails and deck.
  for(const tray of trays)addSegments(tray.points,(tray.widthM>0?tray.widthM:.3)/2+.012,.006,.09);
  for(const bar of busways)if(bar.hallId===hall.id)addSegments(bar.points,.085,.065,.065);
  for(const light of lights)addSegments([light.a,light.b],light.halfW,light.halfH,light.halfH);
  for(const divider of reservations){
    if(divider.hallId!==hall.id||divider.kind!=='room-partition')continue;
    boxes.push(galleryDividerObstacle(hall,divider));
  }
  for(const containment of containments){
    if(containment.hallId!==hall.id)continue;
    const {x,y,w,d}=containment.rect;
    boxes.push({min:{x,y,z:0},max:{x:x+w,y:y+d,z:containment.height}});
  }
  return boxes;
}

const gap=(lo:number,hi:number,min:number,max:number)=>Math.max(min-hi,lo-max,0);
const axes=['x','y','z'] as const;

export function gallerySpanClear(a:Vec3,b:Vec3,{min,max}:GalleryObstacle,margin:number){
  const lowerBound=Math.hypot(
    gap(Math.min(a.x,b.x),Math.max(a.x,b.x),min.x,max.x),
    gap(Math.min(a.y,b.y),Math.max(a.y,b.y),min.y,max.y),
    gap(Math.min(a.z,b.z),Math.max(a.z,b.z),min.z,max.z));
  if(lowerBound>=margin-1e-6)return true;
  const moving=axes.filter(axis=>Math.abs(b[axis]-a[axis])>1e-8);
  if(moving.length<=1)return false;
  const cuts=[0,1,...moving.flatMap(axis=>[min[axis],max[axis]].map(edge=>(edge-a[axis])/(b[axis]-a[axis])))
    .filter(t=>t>0&&t<1)].sort((x,y)=>x-y);
  for(let i=1;i<cuts.length;i++){
    const lo=cuts[i-1],hi=cuts[i],mid=(lo+hi)/2;
    let quadratic=0,linear=0;
    for(const axis of axes){
      const delta=b[axis]-a[axis],v=a[axis]+mid*delta;
      const bound=v<min[axis]?min[axis]:v>max[axis]?max[axis]:undefined;
      if(bound===undefined)continue;
      quadratic+=delta*delta;
      linear+=(a[axis]-bound)*delta;
    }
    const t=quadratic?Math.max(lo,Math.min(hi,-linear/quadratic)):mid;
    const distance=Math.hypot(...axes.map(axis=>{
      const v=a[axis]+t*(b[axis]-a[axis]);
      return gap(v,v,min[axis],max[axis]);
    }));
    if(distance<margin-1e-6)return false;
  }
  return true;
}

export function clearsGalleryObstacles(points:readonly Vec3[],obstacles:readonly GalleryObstacle[],margin:number,allowWallSleeves=false){
  return points.slice(1).every((b,i)=>{
    const a=points[i];
    return obstacles.every(box=>gallerySpanClear(a,b,box,margin)||
      (allowWallSleeves&&box.front&&galleryPipeOpening(box.front.axis,box.front.rect,box.max.z,a,b,margin,box.door)));
  });
}

/** Closest centreline distance, including a possible closest point inside both spans. */
export function gallerySpanDistance(a:Vec3,b:Vec3,c:Vec3,d:Vec3){
  const sub=(u:Vec3,v:Vec3)=>({x:u.x-v.x,y:u.y-v.y,z:u.z-v.z});
  const dot=(u:Vec3,v:Vec3)=>u.x*v.x+u.y*v.y+u.z*v.z;
  const length=(u:Vec3)=>Math.hypot(u.x,u.y,u.z);
  const residual=(u:Vec3,v:Vec3,t:number)=>({x:u.x-t*v.x,y:u.y-t*v.y,z:u.z-t*v.z});
  const fromPoint=(p:Vec3,start:Vec3,delta:Vec3)=>{
    const u=sub(p,start),size=dot(delta,delta);
    return length(residual(u,delta,size?Math.max(0,Math.min(1,dot(u,delta)/size)):0));
  };
  const u=sub(b,a),v=sub(d,c),w=sub(a,c);
  const uu=dot(u,u),vv=dot(v,v),uv=dot(u,v),uw=dot(u,w),vw=dot(v,w);
  const denom=uu*vv-uv*uv;
  if(denom>1e-12*uu*vv){
    const s=(uv*vw-vv*uw)/denom,t=(uu*vw-uv*uw)/denom;
    if(s>=0&&s<=1&&t>=0&&t<=1)return length(residual(residual(w,u,-s),v,t));
  }
  return Math.min(fromPoint(a,c,v),fromPoint(b,c,v),fromPoint(c,a,u),fromPoint(d,a,u));
}

/** Route along the straight feed leg; lift it over actual obstructions with room for the elbows. */
export function bridgeGalleryLeg(start:Vec3,end:Vec3,obstacles:readonly GalleryObstacle[],margin:number):Vec3[]{
  const axis=start.x===end.x?'y':'x', cross=axis==='x'?'y':'x';
  const dir=Math.sign(end[axis]-start[axis]);
  const length=Math.abs(end[axis]-start[axis]);
  if(!length)return [start,end];
  const shoulder=margin+.04;
  const crossings=obstacles.flatMap(({min,max})=>{
    if(start[cross]<min[cross]-margin||start[cross]>max[cross]+margin)return [];
    const from=(dir>0?min[axis]-start[axis]:start[axis]-max[axis])-shoulder;
    const to=(dir>0?max[axis]-start[axis]:start[axis]-min[axis])+shoulder;
    if(to<=0||from>=length)return [];
    return [{from:Math.max(0,from),to:Math.min(length,to),bottom:min.z-margin,top:max.z+margin+.001}];
  });
  const ramps:{from:number;to:number;z:number}[]=[];
  for(const obstacle of crossings.filter(box=>box.bottom<=start.z&&box.top>start.z)){
    ramps.push({from:obstacle.from,to:obstacle.to,z:obstacle.top});
  }
  // Combine touching ramps and account for upper services encountered while lifted.
  for(let i=0;i<ramps.length;i++){
    const ramp=ramps[i];
    for(const box of crossings)if(box.from<ramp.to&&box.to>ramp.from&&box.bottom<=ramp.z&&box.top>ramp.z){
      ramp.from=Math.min(ramp.from,box.from);
      ramp.to=Math.max(ramp.to,box.to);
      ramp.z=box.top;
      i=-1;
    }
    const other=ramps.findIndex(item=>item!==ramp&&item.from<=ramp.to&&item.to>=ramp.from);
    if(other>=0){
      const item=ramps[other];
      ramp.from=Math.min(ramp.from,item.from);
      ramp.to=Math.max(ramp.to,item.to);
      ramp.z=Math.max(ramp.z,item.z);
      ramps.splice(other,1);
      i=-1;
    }
  }
  const at=(distance:number,z:number)=>({...start,[axis]:round6(start[axis]+dir*distance),z:round6(z)});
  return [start,...ramps.sort((a,b)=>a.from-b.from).flatMap(ramp=>[
    at(ramp.from,start.z),at(ramp.from,ramp.z),at(ramp.to,ramp.z),at(ramp.to,start.z),
  ]),end];
}

/** A constant-height feed can pass below a service or above its top. */
export function flatGalleryHeights(minimum:number,limit:number,obstacles:readonly GalleryObstacle[],margin:number):number[]{
  return [...new Set([minimum,...obstacles.map(box=>round6(box.max.z+margin+.001))])]
    .filter(height=>height>=minimum&&height<=limit).sort((a,b)=>a-b);
}

/** Replace a single rise in a plan polyline with a standard inclined span. */
export function* singleRiseGalleryPaths(plan:readonly Vec3[],startZ:number,endZ:number):Generator<Vec3[]>{
  if(!plan.length||startZ>endZ+1e-6)return;
  if(Math.abs(endZ-startZ)<1e-6){
    yield plan.map(point=>({...point,z:endZ}));
    return;
  }
  for(const degrees of [30,45]){
    const run=(endZ-startZ)/Math.tan(degrees*Math.PI/180);
    for(let i=1;i<plan.length;i++){
      const a=plan[i-1],b=plan[i];
      const span=Math.hypot(b.x-a.x,b.y-a.y);
      if(span+1e-6<run)continue;
      const at=(distance:number,z:number)=>({x:round6(a.x+(b.x-a.x)*distance/span),y:round6(a.y+(b.y-a.y)*distance/span),z});
      for(const start of new Set([0,Math.max(0,span-run)])){
        yield [...plan.slice(0,i).map(point=>({...point,z:startZ})),at(start,startZ),at(start+run,endZ),
          ...plan.slice(i).map(point=>({...point,z:endZ}))];
      }
    }
  }
}

export function galleryFeedProfile(points:readonly Vec3[]){
  let transitions=0,valid=true;
  for(let i=1;i<points.length;i++){
    const a=points[i-1],b=points[i],rise=b.z-a.z;
    if(Math.abs(rise)<=1e-6)continue;
    transitions++;
    const angle=Math.atan2(rise,Math.hypot(b.x-a.x,b.y-a.y))*180/Math.PI;
    valid&&=Math.abs(angle-30)<.01||Math.abs(angle-45)<.01;
  }
  return {transitions,valid:valid&&transitions<=1};
}

export function galleryFeedBends(points:readonly Vec3[]):number{
  let previous:Vec3|undefined;
  let count=0;
  for(let i=1;i<points.length;i++){
    const a=points[i-1],b=points[i];
    const x=b.x-a.x,y=b.y-a.y,z=b.z-a.z,length=Math.hypot(x,y,z);
    if(length<=1e-6)continue;
    const direction={x:x/length,y:y/length,z:z/length};
    if(previous&&previous.x*direction.x+previous.y*direction.y+previous.z*direction.z<1-1e-8)count++;
    previous=direction;
  }
  return count;
}
