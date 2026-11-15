import {expect,it} from 'vitest';
import * as T from 'three';
import {createReferenceProject,analyzeProject,rackCableGroups,findCatalogItem,rackSlotMap,rackDeviceLayout} from '../../../packages/core/src/index.ts';
import {physicalRackJackets} from '../../web/src/viewer/physicalRackJackets.ts';
import {physicalJacketPath} from '../../web/src/viewer/cableGeometry.ts';
import {rackCoolantModel} from '../../web/src/viewer/rackCoolantModel.ts';
import {equipmentMatrix} from '../../web/src/viewer/coords.ts';

const flatten=(c:T.Curve<T.Vector3>):T.Curve<T.Vector3>[]=>c instanceof T.CurvePath?c.curves.flatMap(flatten):[c];
const cells=(low:T.Vector3,high:T.Vector3)=>{const keys:string[]=[];for(let x=Math.floor(low.x/.025);x<=Math.floor(high.x/.025);x++)for(let y=Math.floor(low.y/.025);y<=Math.floor(high.y/.025);y++)for(let z=Math.floor(low.z/.025);z<=Math.floor(high.z/.025);z++)keys.push(`${x},${y},${z}`);return keys;};

// Inspect actual renderer triangles, including couplers, corrugation boots,
// manifold caps and support brackets. This catches a visually observed fitting
// penetration that a cable-to-cable capsule audit cannot find.
it.each(['ubb8-oam-dlc-hpr-5x','amd-mi355x-dlc-8x'])('keeps %s jackets clear of the rendered coolant hardware',catalogId=>{
 const project=createReferenceProject({pods:1,racksPerRow:3,calibrate:false}).project,rack=project.equipment.find(r=>findCatalogItem(r.catalogId)?.category==='gpu-rack')!;
 rack.catalogId=catalogId;rack.rotationDeg=90;rack.elevation=.3;
 const analysis=analyzeProject(project),item=findCatalogItem(catalogId)!,load=analysis.network.rackLoads?.find(l=>l.rackId===rack.id),devices=rackDeviceLayout(item,rackSlotMap(item,load?.switches,findCatalogItem,{ruCapacity:load?.ruCapacity}),findCatalogItem).devices;
 const parts=rackCoolantModel(item,devices,findCatalogItem,true),grid=new Map<string,T.Triangle[]>(),inverse=equipmentMatrix(rack.position.x,rack.position.y,rack.rotationDeg,rack.elevation).invert();
 let triangles=0,samples=0,comparisons=0,minGap=Infinity,witness:unknown;
 try{
  for(const part of parts){const g=part.geometry,p=g.attributes.position,index=g.index,n=index?.count??p.count;
   for(let i=0;i<n;i+=3){const triangle=new T.Triangle(...[0,1,2].map(k=>new T.Vector3().fromBufferAttribute(p,index?index.getX(i+k):i+k)) as [T.Vector3,T.Vector3,T.Vector3]),box=new T.Box3().setFromPoints([triangle.a,triangle.b,triangle.c]);triangles++;
    for(const key of cells(box.min,box.max)){const bin=grid.get(key)??[];bin.push(triangle);grid.set(key,bin);}
   }
  }
  const jackets=physicalRackJackets(project,rackCableGroups(project,analysis,rack.hallId,{rackIds:[rack.id],detail:true,limit:65536}).groups);
  expect(jackets.size).toBeGreaterThan(60);
  for(const j of jackets.values())for(const curve of flatten(physicalJacketPath(j)))for(const point of curve.getPoints(Math.max(1,Math.ceil(curve.getLength()/.0015)))){
   const q=point.applyMatrix4(inverse),reserve=j.radiusM+.001,seen=new Set<T.Triangle>();samples++;
   for(const key of cells(q.clone().addScalar(-reserve),q.clone().addScalar(reserve)))for(const triangle of grid.get(key)??[]){
    if(seen.has(triangle))continue;seen.add(triangle);comparisons++;
    const gap=triangle.closestPointToPoint(q,new T.Vector3()).distanceTo(q)-j.radiusM;
    if(gap<minGap){minGap=gap;witness={port:j.group.port,point:q.toArray(),gap};}
   }
  }
  expect(triangles).toBeGreaterThan(1000);expect(samples).toBeGreaterThan(1000);expect(comparisons).toBeGreaterThan(1000);
  expect(minGap,JSON.stringify(witness)).toBeGreaterThan(.0002);
 }finally{for(const p of parts){p.geometry.dispose();for(const material of Array.isArray(p.material)?p.material:[p.material])material.dispose();}}
});
