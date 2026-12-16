import {expect,it} from 'vitest';
import * as T from 'three';
import {analyzeProject,createGpuExampleProject,findCatalogItem} from '../../../packages/core/src/index.ts';
import {indicatorGain,rackReplay} from '../src/viewer/RackDemo.tsx';
import {rackLightFaces} from '../src/viewer/RackLighting.tsx';
import {rackLightingEnabled} from '../src/viewer/types.ts';

const project=createGpuExampleProject('mi355x',512);

it('keeps inspection lighting independent of the temporary demo override',()=>{
 expect(rackLightingEnabled({})).toBe(false);
 expect(rackLightingEnabled({rackDemo:true,rackLighting:false})).toBe(true);
 expect(rackLightingEnabled({rackDemo:true,rackLighting:true,demoLighting:false})).toBe(false);
 expect(rackLightingEnabled({rackDemo:false,rackLighting:true,demoLighting:false})).toBe(true);
});

it('aims both invisible light pairs inward on rotated and elevated cabinets',()=>{
 for(const kind of ['network-rack','gpu-rack']){
  const rack=project.equipment.find(e=>findCatalogItem(e.catalogId)?.category===kind)!;
  const dims=findCatalogItem(rack.catalogId)!.dims;
  for(const rotationDeg of [0,90,180,270] as const){
   const faces=rackLightFaces({...rack,rotationDeg,elevation:.38},dims);
   expect(faces[0].normal.dot(faces[1].normal)).toBeCloseTo(-1);
   for(const {center,normal,strips} of faces){
    expect(center.y).toBeCloseTo(.38+dims.h*.51);
    for(const {source,rotation} of strips){
     expect(source.clone().sub(center).dot(normal)).toBeCloseTo(.09);
     const axis=new T.Vector3(0,0,-1).applyQuaternion(rotation);
     expect(axis.dot(normal)).toBeLessThan(0);
     expect(center.clone().sub(source).normalize().dot(axis)).toBeGreaterThan(.85);
    }
   }
  }
 }
});

it('samples workload power and network activity at the same simulated second',()=>{
 const analysis=analyzeProject(project);
 const workload=analysis.workloads.find(w=>w.powerTrace.length)!;
 const replay=rackReplay(analysis,workload.workloadId)!;
 expect(rackReplay(undefined,'')).toBeUndefined();
 expect(replay.current).toEqual(replay.sample(0));
 const p=workload.powerTrace[30],step=replay.sample(p.t);
 expect(step.powerKW).toBe(p.powerKW);
 expect(step.compute).toBe(p.utilization);
 const n=analysis.network.traffic!.trafficTrace!.filter(n=>n.t<=p.t).at(-1)!;
 expect(step.port).toBe(Math.max(n.leafUtilization,n.spineUtilization,n.coreUtilization,n.scaleUpUtilization));
 expect(replay.sample(workload.powerTrace.at(-1)!.t+1)).toEqual(replay.sample(0));
 expect(indicatorGain(0,16,1)).toBeGreaterThan(indicatorGain(0,16,0));
 expect(indicatorGain(0,8,1)).toBe(indicatorGain(0,8,0));
});
