import * as T from 'three';
import {GridIndex,frontVector,primAabb,type Prim,buildHallPipes,findCatalogItem,instanceRect,pipeOdM,planRackCoolantNetwork,rowGroupsFromEquipment,
 type EquipmentInstance,type Hall,type PipeNetwork,type Project,type ProjectAnalysis,type Vec3} from '@aidc/core';
import {barAxis,rackGuideBoxes,trayProfile} from './geometry/trayHardware.ts';
import {ladderMembers} from './assets/industrialGeometry.ts';
import {cableSegmentDistanceSquared} from './cablePathClearance.ts';
import {cableCapsulePoints} from './cableGeometry.ts';

export function cablePipeNetwork(project:Project,hall:Hall,analysis?:ProjectAnalysis){
 return planRackCoolantNetwork(project,analysis,buildHallPipes(project,hall,rowGroupsFromEquipment(hall.id,project.equipment)));
}

const three=(p:Vec3)=>new T.Vector3(p.x,p.z,-p.y);
type Obstacle={kind:'pipe'|'rack'|'busway'|'tapoff'|'fitting'|'tray';id:string;bounds:T.Box3;pipe?:{a:T.Vector3;b:T.Vector3;radius:number}};
const deviation=.00025;

// A finite segment against a jacket-expanded box. A ray alone would also hit
// equipment beyond the end of a cable.
function crosses(a:T.Vector3,b:T.Vector3,box:T.Box3,r:number){
 let lo=0,hi=1;
 for(const k of ['x','y','z'] as const){
  const d=b[k]-a[k],min=box.min[k]-r-a[k],max=box.max[k]+r-a[k];
  if(Math.abs(d)<1e-12){if(min>0||max<0)return false;continue;}
  lo=Math.max(lo,(d>0?min:max)/d);hi=Math.min(hi,(d>0?max:min)/d);
  if(lo>hi)return false;
 }
 return true;
}

/** Hall-space obstacles shared by sampled trays, cabinet intakes and a
 * selected port-to-port cable. The short socket lead inside its own cabinet
 * is checked by the rack manager, not against the entire cabinet volume. */
export class CableObstacles {
 private obstacles:Obstacle[]=[];
 private index:GridIndex;
 readonly guides=new Map<string,Prim>();
 readonly roofs=new Map<string,number>();
 readonly roofSkins=new Map<string,number>();
 readonly roofSlots=new Map<string,{center:T.Vector3;axis:T.Vector3}>();
 constructor(hall:Hall,items:readonly EquipmentInstance[],network?:PipeNetwork,prims:readonly Prim[]=[]){
  const trays=prims.filter(p=>p.emitter==='tray');
  const risers=prims.filter(p=>p.emitter==='drop'&&p.refId&&(p.meta?.kind==='rack-drop'||p.meta?.kind==='drop'));
  for(const p of trays){
   const axis=barAxis(p);
   if(!axis)continue;
   const {a0,a1,c,z0,dimensions}=trayProfile(p,axis,trays,risers);
   ladderMembers(dimensions,false,(_,w,h,d,x,y,z)=>{
    const along=(a0+a1)/2+x;
    const center=axis==='x'?new T.Vector3(along,z0+y,z-c):new T.Vector3(c+z,z0+y,-along);
    const size=axis==='x'?new T.Vector3(w,h,d):new T.Vector3(d,h,w);
    this.obstacles.push({kind:'tray',id:p.id,bounds:new T.Box3().setFromCenterAndSize(center,size)});
   });
  }
  for(const p of prims){
   if(p.emitter==='drop'&&p.meta?.kind==='rack-drop'&&p.refId){
    this.guides.set(p.refId,p);
    for(const {bounds} of rackGuideBoxes(p,trays))this.obstacles.push({kind:'tray',id:p.id,bounds:new T.Box3().setFromPoints([three(bounds.min),three(bounds.max)])});
   }
   if(p.emitter!=='busway'&&p.emitter!=='fitting'&&!(p.emitter==='tapoff'&&p.shape==='box'))continue;
   const {min,max}=primAabb(p);
   this.obstacles.push({kind:p.emitter,id:p.id,bounds:new T.Box3().setFromPoints([three(min),three(max)])});
  }
  for(const e of items){
   if(e.hallId!==hall.id)continue;
   const item=findCatalogItem(e.catalogId);
   if(!item||!(item.category.endsWith('-rack')||item.category==='cdu'))continue;
   const {x,y,w,d}=instanceRect(e,item),z=e.elevation??0;
   const bounds=new T.Box3(three({x,y:y+d,z}),three({x:x+w,y,z:z+item.dims.h}));
   this.roofs.set(e.id,bounds.max.y);
   if(item.category.endsWith('-rack')){
    // Match the existing flush wide canopy and recessed EIA top sheet.
    this.roofSkins.set(e.id,bounds.max.y-(item.asset?.parametricDetail==='helios-rack'?0:.0075));
    const f=frontVector(e.rotationDeg);
    this.roofSlots.set(e.id,{center:bounds.getCenter(new T.Vector3()),axis:new T.Vector3(f.x,0,-f.y)});
   }
   this.obstacles.push({kind:'rack',id:e.id,bounds});
  }
  const add=(id:string,points:readonly Vec3[],radius:number)=>{
   for(let i=1;i<points.length;i++){
    const a=three(points[i-1]),b=three(points[i]);
    this.obstacles.push({kind:'pipe',id,bounds:new T.Box3().setFromPoints([a,b]).expandByScalar(radius),pipe:{a,b,radius}});
   }
  };
  if(network?.hallId===hall.id){
   for(const run of network.runs)add(run.id,run.points,pipeOdM(run.dnMM)/2);
   for(const c of network.rackConnections??[])add(c.id,c.points,c.radiusM);
  }
  // Keep a plan-space index even for large native exports. Scene Z is
  // negative plan Y, so its extrema swap when converting the box.
  this.index=GridIndex.fromBounds(this.obstacles,({bounds:{min,max}})=>({
   min:{x:min.x,y:-max.z,z:min.y},max:{x:max.x,y:-min.z,z:max.y},
  }),.6);
 }

 hit(path:T.CurvePath<T.Vector3>,radius:number,ownRack?:string):Obstacle|undefined{
  const r=radius+deviation+.001,box=new T.Box3();
  for(const curve of path.curves){
   if(curve instanceof T.CurvePath){
    const nested=this.hit(curve,radius,ownRack);
    if(nested)return nested;
    continue;
   }
   const points=curve instanceof T.LineCurve3?[curve.v1,curve.v2]:cableCapsulePoints(curve,deviation,.04);
   box.setFromPoints(points).expandByScalar(r);
   const candidates=this.index.query({x:box.min.x,y:-box.max.z,w:box.max.x-box.min.x,d:box.max.z-box.min.z});
   for(const index of candidates){
    const ob=this.obstacles[index];
    if(!ob.bounds.intersectsBox(box)||ob.kind==='rack'&&ob.id===ownRack)continue;
    // A vertical termination can touch its own CDU roof, with the entire
    // centreline on or above the roof plane.
    if(ob.kind==='rack'&&box.min.y+r>=ob.bounds.max.y-1e-8){
     const onRoof=(p:T.Vector3)=>Math.abs(p.y-ob.bounds.max.y)<1e-8&&ob.bounds.distanceToPoint(p)<1e-8;
     if(curve===path.curves[0]&&onRoof(points[0])&&curve.getTangent(0).y>.999)continue;
     if(curve===path.curves.at(-1)&&onRoof(points.at(-1)!)&&curve.getTangent(1).y<-.999)continue;
    }
    for(let i=1;i<points.length;i++){
     const a=points[i-1],b=points[i],p=ob.pipe;
     if(p?cableSegmentDistanceSquared(a,b,p.a,p.b).distanceSquared<(p.radius+r)**2:crosses(a,b,ob.bounds,r))return ob;
    }
   }
  }
 }
}
