import {inspectTraySupport,witness} from '../../apps/web/src/viewer/geometry/traySupport.ts';
import {readFile} from 'node:fs/promises';
import * as T from 'three';
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js';
import {MeshBVH} from 'three-mesh-bvh';
import {findCatalogItem,type HallPrims,type Project} from '../../packages/core/src/index.ts';
import {modelFromGltf} from '../../apps/web/src/viewer/models.ts';
import {equipmentMatrix,planToThree,threeToPlan} from '../../apps/web/src/viewer/coords.ts';
import {pipeParts,disposeParts} from '../../apps/web/src/viewer/geometry/primMeshes.ts';
import {cableSegmentDistanceSquared} from '../../apps/web/src/viewer/cablePathClearance.ts';

type Jacket={points:T.Vector3[];radius:number;run:string};
type Finding={kind:string;part:string;other:string;at:{x:number;y:number;z:number};mm?:number};
const metres=(p:{x:number;y:number;z:number})=>planToThree(p.x,p.y,p.z);

// Load the shipping triangles through the viewer's fitting code. Textures
// have no bearing on distances and require a browser image decoder.
export async function referenceRoof(lod:boolean){
 const item=findCatalogItem('nvidia-gb300-nvl72')!;
 const glb=item.asset!.referenceExterior!.glb!;
 const file=lod?glb.replace('.glb','_lod1.glb'):glb;
 const bytes=await readFile(new URL('../../apps/web/public/assets/models/'+file,import.meta.url));
 const loader=new GLTFLoader().register(parser=>({
  name:'noTextures',beforeRoot:async()=>{parser.json.materials=parser.json.materials.map(()=>({}));}
 }));
 const data=await loader.parseAsync(new Uint8Array(bytes).buffer,'');
 const model=modelFromGltf(data,{...item,asset:{glb}});
 const bounds=new T.Box3();
 const trees=model.parts.map(({geometry})=>{
  geometry.computeBoundingBox();
  bounds.union(geometry.boundingBox!);
  return new MeshBVH(geometry);
 });
 return {file,bounds,trees};
}

/** Hall-local coordinates, metres, Z up. Compare the actual swept riser
 * triangles to neighbouring cabinets, and the two circuits as capsules.
 * Never infer a socket from proximity alone. */
export function overheadClearance(scene:HallPrims){
 const issues:Finding[]=[];
 const racks=scene.prims.filter(p=>p.emitter==='rack').map(p=>({
  id:p.refId!,box:new T.Box3().setFromPoints([metres(p.a),metres(p.b)])
 }));
 const pipes=scene.prims.filter(p=>p.emitter==='pipe');
 const risers=pipes.filter(p=>p.meta?.kind==='riser'||p.meta?.kind==='drop');
 const parts=pipeParts(risers);
 try{
  for(const part of parts){
   if(!part.primId)continue;
   part.g.computeBoundingBox();
   const box=part.g.boundingBox!;
   for(const rack of racks){
    if(!rack.box.intersectsBox(box))continue;
    const inside=rack.box.clone().expandByScalar(-.00001);
    if(!new MeshBVH(part.g).intersectsBox(inside,new T.Matrix4()))continue;
    const overlap=box.clone().intersect(rack.box);
    issues.push({kind:'riser-in-rack',part:part.primId,other:rack.id,at:threeToPlan(overlap.getCenter(new T.Vector3()))});
   }
  }
 }finally{disposeParts(parts);}
 const segments=pipes.map(p=>({p,a:metres(p.a),b:metres(p.b)}));
 for(const {p,a,b} of segments){
  if(p.system!=='cdu-return')continue;
  const bounds=new T.Box3().setFromPoints([a,b]).expandByScalar(p.halfW);
  for(const {p:q,a:c,b:d} of segments){
   if(q.system!=='cdu-supply'||Math.min(c.x,d.x)>bounds.max.x+q.halfW||Math.max(c.x,d.x)<bounds.min.x-q.halfW||
    Math.min(c.z,d.z)>bounds.max.z+q.halfW||Math.max(c.z,d.z)<bounds.min.z-q.halfW)continue;
   const hit=cableSegmentDistanceSquared(a,b,c,d),gap=Math.sqrt(hit.distanceSquared)-p.halfW-q.halfW;
   if(gap<-.00001)issues.push({kind:'supply-return-overlap',part:p.id,other:q.id,at:threeToPlan(a.clone().lerp(b,hit.s)),mm:-gap*1000});
  }
 }
 const mates=new Map<string,typeof pipes[number]>();
 for(const p of pipes){
  const id=p.meta?.kind==='rack-socket'?p.meta.branchRunId:p.meta?.kind==='rack-handoff'?p.meta.runId:undefined;
  if(typeof id==='string'&&!mates.has(id))mates.set(id,p);
 }
 for(const run of scene.pipes?.runs??[]){
  if(run.kind!=='branch'||!run.equipmentId||run.medium==='hose')continue;
  const end=run.points.at(-1)!;
  const mate=mates.get(run.id);
  if(mate){
   const gap=metres(mate.a).distanceTo(metres(end));
   const owner=mate.meta?.kind==='rack-socket'?mate.refId:mate.meta?.equipmentId;
   if(gap>.00001||owner!==run.equipmentId||mate.system!==(run.system==='tcs-supply'?'cdu-supply':'cdu-return'))
    issues.push({kind:'mismatched-branch',part:run.id,other:mate.id,at:end,mm:gap*1000});
   continue;
  }
  const rack=racks.find(r=>r.id===run.equipmentId);
  const gap=rack?.box.distanceToPoint(metres(end))??Infinity;
  if(gap>.00001)issues.push({kind:'open-branch',part:run.id,other:run.equipmentId,at:end,mm:gap*1000});
 }
 return {risers:risers.length,pipes:pipes.length,issues};
}

export async function roofClearance(project:Project,scene:HallPrims,drops:Map<string,Jacket[]>){
 const racks=project.equipment.filter(e=>e.hallId===scene.hallId&&e.catalogId==='nvidia-gb300-nvl72');
 const issues:Finding[]=[];
 let inspected=0;
 if(!racks.length)return {inspected,issues};
 const item=findCatalogItem(racks[0].catalogId)!;
 const {trees,file,bounds}=await referenceRoof(racks.length>8);
 for(const rack of racks){
  const matrix=equipmentMatrix(rack.position.x,rack.position.y,rack.rotationDeg,rack.elevation);
  const inverse=matrix.clone().invert();
  const roof=item.dims.h-.0075;
  if(bounds.max.y>roof+.0001)issues.push({kind:'roof-datum',part:file,other:rack.id,
   at:threeToPlan(new T.Vector3(0,bounds.max.y,0).applyMatrix4(matrix)),mm:1000*(bounds.max.y-roof)});
  for(const socket of scene.prims.filter(p=>p.meta?.kind==='rack-socket'&&p.refId===rack.id)){
   const origin=metres(socket.b).applyMatrix4(inverse);
   const ray=new T.Ray(origin.clone().add(new T.Vector3(0,.10,0)),new T.Vector3(0,-1,0));
   const deck=Math.max(...trees.map(t=>t.raycastFirst(ray,T.DoubleSide)?.point.y??-Infinity));
   if(Math.abs(origin.y-deck)>.001)issues.push({kind:'socket-seat',part:socket.id,other:rack.id,at:socket.b,mm:1000*(origin.y-deck)});
  }
  for(const strand of drops.get(rack.id)??[]){
   const line=new T.Line3(),box=new T.Box3(),witness=new T.Vector3();
   inspected++;
   for(let i=strand.points.length-1;i>0;i--){
    line.start.copy(strand.points[i]).applyMatrix4(inverse);
    line.end.copy(strand.points[i-1]).applyMatrix4(inverse);
    if(Math.max(line.start.y,line.end.y)<roof-.018)break;
    box.setFromPoints([line.start,line.end]).expandByScalar(strand.radius);
    if(!box.intersectsBox(bounds))continue;
    const ray=new T.Ray(line.start,line.delta(new T.Vector3()).normalize());
    if(trees.some(tree=>tree.shapecast({
     intersectsBounds:b=>box.intersectsBox(b),
     intersectsTriangle:t=>(
      !!ray.intersectTriangle(t.a,t.b,t.c,false,witness)&&witness.distanceToSquared(line.start)<=line.distanceSq()
     )||t.closestPointToSegment(line,witness)<strand.radius-.00001
    }))){
     issues.push({kind:'jacket-through-cover',part:strand.run,other:rack.id,at:threeToPlan(witness.applyMatrix4(matrix))});
     break;
    }
   }
  }
 }
 return {inspected,issues};
}

// Independently probe the final merged triangles, including bevelled
// rails. Never use the planner's own list of installed supports here.
export function renderedSupport(groups:Jacket[][],metal:MeshBVH){
 const ray=new T.Ray(new T.Vector3(),new T.Vector3(0,-1,0));
 const {review,free}=inspectTraySupport(groups,(p,r)=>{
  ray.origin.copy(p);
  return metal.raycastFirst(ray,T.DoubleSide,0,r+.003)!==null;
 });
 return {review,warnings:free.map(witness)};
}
export function unsupportedSpans(strands:Jacket[],metal:MeshBVH){
 return renderedSupport([strands],metal).warnings;
}
