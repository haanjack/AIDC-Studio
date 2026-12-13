import { findCatalogItem } from '../catalog/catalog.ts';
import type { EquipmentInstance, Project } from '../model/types.ts';
import { scalableUnitMembership } from '../planning/scalableUnitBom.ts';
import type { EnergySettings } from './types.ts';
import { resolveClusters } from '../engines/cluster.ts';
import { workloadPlatform } from '../engines/workloadScope.ts';

export interface EnergyWorkloadInput {id:string;gpus:number;catalogId:string;computeKW:number;durationHours:number;clusterId?:string;fabricId?:string;hallIds?:string[]}

interface Pool {
  id:string;
  platform:string;
  target:string;
  hallId?:string;
  clusterId?:string;
  fabricId?:string;
  gpus:number;
  idleKW:number;
  ratedKW:number;
}
export function energySuTarget(e:EquipmentInstance):string {
  const unit=scalableUnitMembership(e);
  return unit?JSON.stringify([e.hallId,unit.definition,unit.instance]):'';
}
export function energyGpuPools(project:Project,powerAtLoad:(id:string,percent:number,ceiling?:number)=>number) {
  const pools=new Map<string,Pool>(),poolByEquipment=new Map<string,string>();
  const byHall=new Map(resolveClusters(project).flatMap(cluster=>cluster.hallIds.map(hallId=>[hallId,cluster.id] as const)));
  for(const e of project.equipment){
    const item=findCatalogItem(e.catalogId);
    if(item?.category!=='gpu-rack'||!item.compute?.gpus||typeof e.meta?.computeSlot==='string')continue;
    const platform=workloadPlatform(item.id),target=energySuTarget(e);
    const fabricId=typeof e.meta?.suFabricId==='string'?e.meta.suFabricId:undefined;
    const id=JSON.stringify([e.hallId,platform,target,fabricId]);
    const pool=pools.get(id)??{id,platform,target,hallId:e.hallId,clusterId:byHall.get(e.hallId),fabricId,gpus:0,idleKW:0,ratedKW:0};
    pool.gpus+=item.compute.gpus;
    pool.idleKW+=powerAtLoad(item.id,0,e.loadFactor??1);
    pool.ratedKW+=powerAtLoad(item.id,100,e.loadFactor??1);
    pools.set(id,pool);
    poolByEquipment.set(e.id,id);
  }
  return {pools:[...pools.values()],poolByEquipment};
}

/** Reserve targeted GPU slots first. Integrate each overlap interval so partial hours and staggered starts conserve energy. */
export function allocateEnergyWorkloads(pools:Pool[],jobs:EnergyWorkloadInput[],settings:EnergySettings,hour:number){
  const active=jobs.flatMap(job=>{
    const start=settings.workloadStarts?.[job.id]??0,end=start+job.durationHours;
    return start<hour+1&&end>hour?[{...job,start:Math.max(start,hour),end:Math.min(end,hour+1),platform:workloadPlatform(job.catalogId),target:settings.workloadTargets?.[job.id]??''}]:[];
  }).sort((a,b)=>Number(!!b.target)-Number(!!a.target));
  const boundaries=[...new Set([hour,hour+1,...active.flatMap(job=>[job.start,job.end])])].sort((a,b)=>a-b);
  const meanKW=new Map(pools.map(pool=>[pool.id,pool.idleKW]));
  let unservedKW=0;
  for(let i=1;i<boundaries.length;i++){
    const start=boundaries[i-1],duration=boundaries[i]-start;
    const state=pools.map(pool=>({pool,gpus:pool.gpus,headroom:pool.ratedKW-pool.idleKW}));
    for(const job of active.filter(job=>job.start<=start&&start<job.end)){
      if(!(job.gpus>0))continue;
      const compatible=state.filter(({pool})=>pool.platform===job.platform&&(!job.target||job.target===pool.target)
        &&(!job.clusterId||job.clusterId===pool.clusterId)&&(!job.fabricId||job.fabricId===pool.fabricId)
        &&(!job.hallIds||job.hallIds.includes(pool.hallId??'')));
      const totalGpus=compatible.reduce((n,s)=>n+s.pool.gpus,0);
      const idlePerGpu=totalGpus?compatible.reduce((n,s)=>n+s.pool.idleKW,0)/totalGpus:0;
      const available=compatible.reduce((n,s)=>n+s.gpus,0);
      const assignedTotal=Math.min(job.gpus,available);
      const ratio=available>0?assignedTotal/available:0;
      // Credit baseline idle power only for GPUs actually assigned; unserved GPUs on a saturated pool cannot subtract idle power.
      const totalPerGpu=job.computeKW/job.gpus;
      const incrementalPerGpu=Math.max(0,totalPerGpu-idlePerGpu);
      const incrementalAssignedKW=assignedTotal*incrementalPerGpu;
      let supplied=0;
      for(const s of compatible){
        const assigned=s.gpus*ratio,kw=Math.min(s.headroom,assigned*incrementalPerGpu);
        s.gpus-=assigned;
        s.headroom-=kw;
        supplied+=kw;
        meanKW.set(s.pool.id,meanKW.get(s.pool.id)!+kw*duration);
      }
      const unservedGpus=Math.max(0,job.gpus-assignedTotal);
      unservedKW+=(unservedGpus*totalPerGpu+Math.max(0,incrementalAssignedKW-supplied))*duration;
    }
  }
  const pct=new Map(pools.map(p=>[p.id,p.ratedKW>p.idleKW?100*(meanKW.get(p.id)!-p.idleKW)/(p.ratedKW-p.idleKW):0]));
  const byUnit=new Map<string,number>();
  for(const p of pools)byUnit.set(p.target,(byUnit.get(p.target)??0)+meanKW.get(p.id)!);
  return {pct,summary:{activeIds:active.map(job=>job.id),computeKW:[...meanKW.values()].reduce((a,b)=>a+b,0),unservedKW,byUnit:[...byUnit].map(([target,kw])=>({target,kw}))}};
}
