import * as T from 'three';
import {MeshBVH} from 'three-mesh-bvh';
import {mergeGeometries} from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {cableCapsulePoints} from '../../apps/web/src/viewer/cableGeometry.ts';

type Trace={key:string;radiusM:number;path:T.Curve<T.Vector3>;toLocal?:T.Matrix4};
const flat=(c:T.Curve<T.Vector3>):T.Curve<T.Vector3>[]=>c instanceof T.CurvePath?c.curves.flatMap(flat):[c];

/** Conservative centreline capsules against actual triangle surfaces. Curved
 * chords use a 25 um control-hull/slack bound and inflate the true radius by
 * that bound. This is distinct from the cable-to-cable sampling audit. */
export function auditMountingClearance(parts:readonly {name:string;geometry:T.BufferGeometry}[],traces:readonly Trace[]){
 const prepared:T.BufferGeometry[]=[],ranges:{end:number;name:string}[]=[];let triangleCount=0;
 for(const part of parts){const source=part.geometry.index?part.geometry.toNonIndexed():part.geometry,geometry=new T.BufferGeometry().setAttribute('position',source.getAttribute('position').clone());if(source!==part.geometry)source.dispose();prepared.push(geometry);triangleCount+=geometry.getAttribute('position').count/3;ranges.push({end:triangleCount,name:part.name});}
 const geometry=mergeGeometries(prepared,false);prepared.forEach(g=>g.dispose());if(!geometry)throw new Error('Mounting audit requires metal geometry');
 const deviationM=.000025,curveChordM=.0015,straightChordM=.025,bvh=new MeshBVH(geometry,{maxLeafTris:8}),segment=new T.Line3(),box=new T.Box3(),plane=new T.Plane(),hit=new T.Vector3(),onMetal=new T.Vector3(),onCable=new T.Vector3();
 const contacts=new Map<string,{key:string;part:string;gapM:number;point:number[];metalPoint:number[]}>();let segments=0,triangleTests=0,minCandidateGapM:number|null=null;
 try{
  if(new Set(traces.map(t=>t.key)).size!==traces.length)throw new Error('Duplicate physical cord');
  for(const trace of traces){
   if(!Number.isFinite(trace.radiusM)||trace.radiusM<=0)throw new RangeError('Invalid cord radius');
   if(!Number.isFinite(trace.path.getLength())||trace.path.getLength()<=1e-9)throw new Error('Unmeasurable cord path');
   if(trace.toLocal){const e=trace.toLocal.elements,axes=[new T.Vector3(e[0],e[1],e[2]),new T.Vector3(e[4],e[5],e[6]),new T.Vector3(e[8],e[9],e[10])];if(!e.every(Number.isFinite)||Math.abs(e[15]-1)>1e-8||[3,7,11].some(i=>Math.abs(e[i])>1e-8)||axes.some(a=>Math.abs(a.lengthSq()-1)>1e-8)||Math.abs(axes[0].dot(axes[1]))>1e-8||Math.abs(axes[0].dot(axes[2]))>1e-8||Math.abs(axes[1].dot(axes[2]))>1e-8)throw new Error('Only rigid cord transforms are supported');}
   for(const curve of flat(trace.path)){
    if(!(curve instanceof T.LineCurve3||curve instanceof T.CubicBezierCurve3||curve instanceof T.QuadraticBezierCurve3||curve.constructor.name==='RelaxedLead'))throw new Error('Unbounded curve in mounting audit: '+curve.constructor.name);
    const points=cableCapsulePoints(curve,deviationM,curve instanceof T.LineCurve3?straightChordM:curveChordM);if(trace.toLocal)points.forEach(p=>p.applyMatrix4(trace.toLocal!));
    for(let i=1;i<points.length;i++){
     segment.set(points[i-1],points[i]);if(![...segment.start.toArray(),...segment.end.toArray()].every(Number.isFinite))throw new Error('Non-finite cord');segments++;
     const radius=trace.radiusM+deviationM;box.setFromPoints([segment.start,segment.end]).expandByScalar(radius);
     bvh.shapecast({intersectsBounds:bounds=>bounds.intersectsBox(box),intersectsTriangle:(triangle,index)=>{
      triangleTests++;triangle.getPlane(plane);const crossing=plane.intersectLine(segment,hit);let distance:number;
      if(crossing&&triangle.containsPoint(crossing)){distance=0;onMetal.copy(crossing);onCable.copy(crossing);}else distance=triangle.closestPointToSegment(segment,onMetal,onCable);
      const gapM=distance-radius;minCandidateGapM=minCandidateGapM===null?gapM:Math.min(minCandidateGapM,gapM);
      if(gapM<0&&(!contacts.has(trace.key)||gapM<contacts.get(trace.key)!.gapM)){const originalTriangle=Math.floor((geometry.index?.getX(index*3)??index*3)/3),part=ranges.find(r=>originalTriangle<r.end);contacts.set(trace.key,{key:trace.key,part:part?.name??'unresolved-triangle',gapM,point:onCable.toArray(),metalPoint:onMetal.toArray()});}
      return false;
     }});
    }
   }
  }
 }finally{geometry.dispose();}
 return {sampledSeparationPass:contacts.size===0,cords:traces.length,segments,triangleTests,triangleCount,curveChordM,straightChordM,deviationM,radiusInflationM:deviationM,minCandidateGapM,penetratingCords:contacts.size,contacts:[...contacts.values()],scope:'Complete physical cord centreline capsules versus supplied triangle surfaces, including segment/face crossings and true jacket radius plus a conservative 25 um curve bound. Local rigid coordinates. Surface clearance only; no solid-volume containment, hardware load, manufacturer bend or full harness certificate.'};
}
