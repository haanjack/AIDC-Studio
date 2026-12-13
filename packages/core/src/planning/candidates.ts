import type {Project,ProjectAnalysis} from '../model/types.ts';
import {resolveCatalog} from '../catalog/registry.ts';
import {composeRack} from '../catalog/compose.ts';
import {rackConfigurationSeed} from '../catalog/rackConfiguration.ts';
import {analyzeProject} from '../engines/index.ts';
import {analyzeReadiness,planningMode} from './readiness.ts';

export interface CapacityCandidate {
  id:string; nodesPerRack?:number; gpuRacks:number; gpus:number; facilityKW:number; requiredMVA:number;
  capexUSD:number; tokensPerSec?:number; readyForServiceDate:string; availableGPUs:number|null;
  serviceableGPUs:number|null;
  errorIds:string[]; feasible:boolean; project:Project;
  findings:{id:string;message:string;messageEn?:string}[];
  resourceDelta:ReturnType<typeof capacityResourceDelta>;
  /** Supporting equipment and floor positions are retained, not silently redesigned. */
  retainedSupport:true;
}
function evaluate(project:Project,id:string,nodesPerRack?:number,before?:ProjectAnalysis,provided?:ProjectAnalysis):CapacityCandidate {
  const analysis=provided??analyzeProject(project,undefined,{skipPlacement:true}),readiness=analyzeReadiness(project,analysis);
  const errorIds=analysis.issues.filter(i=>i.severity==='error'&&!i.id.startsWith('power-utility')).map(i=>i.id);
  const workload=analysis.workloads.find(w=>w.gpusRequired!==undefined)??analysis.workloads[0];
  return {id,nodesPerRack,gpuRacks:analysis.summary.gpuRacks,gpus:analysis.summary.gpus,
    facilityKW:analysis.power.facilityKW,requiredMVA:analysis.power.utilityRequiredMVA,capexUSD:analysis.cost.capexUSD,
    tokensPerSec:workload?.tokensPerSec,readyForServiceDate:analysis.schedule.readyForServiceDate,
    availableGPUs:readiness.admittedGPUs,serviceableGPUs:readiness.serviceableGPUs,errorIds,findings:analysis.issues.filter(i=>errorIds.includes(i.id)).map(({id,message,messageEn})=>({id,message,messageEn})),feasible:!errorIds.length&&(planningMode(project)==='reference'||readiness.admittedGPUs===analysis.summary.gpus),
    project,resourceDelta:before?capacityResourceDelta(before,analysis):[],retainedSupport:true};
}
/** Compare the current design and generic density alternatives with the same workload and support assets.
 * No global-optimum claim: candidates preserve positions, manual cabling and supporting equipment.
 */
export function compareCapacityCandidates(input:Project,onProgress?:(completed:number)=>void):CapacityCandidate[] {
  const base=structuredClone(input);
  base.planning={...base.planning,mode:planningMode(base)};
  const before=analyzeProject(base,undefined,{skipPlacement:true});
  let completed=0;
  const probe=(project:Project,id:string,count?:number,provided?:ProjectAnalysis)=>{const result=evaluate(project,id,count,before,provided);onProgress?.(++completed);return result;};
  const results=[probe(base,'current',undefined,before)],catalog=resolveCatalog(base);
  for(const count of [4,6,8]) {
    const project=structuredClone(base),replacements=new Map<string,string>();let changed=false;
    for(const e of project.equipment) {
      const item=catalog.items.get(e.catalogId);if(item?.category!=='gpu-rack')continue;
      if(replacements.has(item.id)){e.catalogId=replacements.get(item.id)!;continue;}
      const seed=rackConfigurationSeed(item);if(!seed||seed.count===count)continue;
      try {
        let id=`capacity-${item.id}-${count}`;
        for(let i=2;catalog.items.has(id)||project.catalogExtensions?.some(c=>c.id===id);i++)id=`capacity-${item.id}-${count}-${i}`;
        const switches=seed.switches.map(s=>{const item=catalog.items.get(s.id);if(!item)throw new Error('capacity-switch-missing');return {item,count:s.count};});
        const next=composeRack({node:seed.node,nodesPerRack:count,rackModel:seed.rack,switches,
          powerShelves:seed.powerShelves,bbuShelves:seed.bbuShelves,pdu:seed.pdu,blanks:seed.blanks,
          id,name:`${seed.node.name} · ${count} nodes/rack`,source:'user'});
        project.catalogExtensions=[...(project.catalogExtensions??[]),next];replacements.set(item.id,next.id);e.catalogId=next.id;changed=true;
      } catch { /* A density that cannot physically fit this platform is not invented. */ }
    }
    if(changed)results.push(probe(project,`density-${count}`,count));
  }
  if(planningMode(base)==='delivery') {
    // Bounded whole-rack search at current density. Each probe runs the complete engines.
    const racks=base.equipment.filter(e=>catalog.items.get(e.catalogId)?.category==='gpu-rack');
    let low=0,high=racks.length,best:CapacityCandidate|undefined;
    while(low<=high) {
      const count=Math.floor((low+high)/2),ids=new Set(racks.slice(0,count).map(e=>e.id)),p=structuredClone(base);
      p.equipment=p.equipment.filter(e=>catalog.items.get(e.catalogId)?.category!=='gpu-rack'||ids.has(e.id));
      const result=probe(p,'supply-fit');
      if(result.feasible){best=result;low=count+1;}else high=count-1;
    }
    if(best&&best.gpus>0&&best.gpuRacks<racks.length)results.push(best);
  }
  return results;
}
export function capacityResourceDelta(before:ProjectAnalysis,after:ProjectAnalysis) {
  const keys=new Set([...before.cost.bom.map(b=>b.itemId),...after.cost.bom.map(b=>b.itemId)]);
  return [...keys].map(itemId=>{
    const a=before.cost.bom.filter(b=>b.itemId===itemId),b=after.cost.bom.filter(b=>b.itemId===itemId);
    return {itemId,name:b[0]?.description??a[0]?.description??itemId,unit:b[0]?.unit??a[0]?.unit,
      before:a.reduce((s,r)=>s+r.qty,0),after:b.reduce((s,r)=>s+r.qty,0)};
  }).filter(r=>Math.abs(r.before-r.after)>1e-6);
}
