import type {Project, ProjectAnalysis, EquipmentInstance} from '../model/types.ts';
import {resolveCatalog} from '../catalog/registry.ts';
import {validPlanningDate} from './schedule.ts';
import type {FacilityServiceGroup, PlanningSettings} from './types.ts';
import {FACILITY_SERVICE_CATEGORIES} from './facility.ts';

export const planningMode = (project: Project) => project.planning?.mode ?? 'reference';
const finite = (value: unknown, max=1e9): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= max;
export function validatePlanning(settings: PlanningSettings | undefined): void {
  if (!settings) return;
  if (!['reference','delivery'].includes(settings.mode) || settings.asOf !== undefined && !validPlanningDate(settings.asOf)
    || settings.supplyPolicy !== undefined && !['normal','n-1'].includes(settings.supplyPolicy)
    || settings.reservePct !== undefined && !finite(settings.reservePct,50)
    || !Array.isArray(settings.serviceGroups??[]) || (settings.serviceGroups?.length??0)>100
    || !Array.isArray(settings.incidents??[]) || (settings.incidents?.length??0)>500) throw new Error('planning-settings');
  const groups=new Set<string>(), incidents=new Set<string>(), assignedUnits=new Set<string>();
  for (const g of settings.serviceGroups??[]) {
    if (!g || typeof g.id!=='string' || !g.id || groups.has(g.id) || typeof g.name!=='string' || !g.name.trim() || g.name.length>160
      || !['power','liquid','air'].includes(g.service) || !['none','n+1'].includes(g.redundancy)
      || !Array.isArray(g.rackIds) || !g.rackIds.length || g.rackIds.length>10000 || g.rackIds.some(id=>typeof id!=='string') || new Set(g.rackIds).size!==g.rackIds.length
      || !Array.isArray(g.units) || !g.units.length || g.units.length>1000 || new Set(g.units.map(u=>u.assetId)).size!==g.units.length
      || g.units.some(u=>typeof u.assetId!=='string' || !u.assetId || !finite(u.capacityKW) || u.availableFrom!==undefined&&!validPlanningDate(u.availableFrom))) throw new Error('planning-service-group');
    for(const unit of g.units){if(assignedUnits.has(unit.assetId))throw new Error('planning-unit-double-booked');assignedUnits.add(unit.assetId);}
    groups.add(g.id);
  }
  for (const i of settings.incidents??[]) {
    if (!i || typeof i.id!=='string' || !i.id || incidents.has(i.id) || typeof i.assetId!=='string' || !i.assetId || !validPlanningDate(i.start)
      || i.end!==undefined&&(!validPlanningDate(i.end)||i.end<=i.start) || typeof i.reason!=='string' || !i.reason.trim() || i.reason.length>2000
      || typeof i.source!=='string' || !i.source.trim() || i.source.length>500) throw new Error('planning-incident');
    incidents.add(i.id);
  }
}
export function supplyAt(project: Project, date: string, feedIds?: string[]) {
  const feeds=project.site.utility.filter(f=>f.status==='confirmed'&&validPlanningDate(f.availableFrom)&&f.availableFrom<=date
    &&finite(f.capacityMVA)&&typeof f.substation==='string'&&!!f.substation.trim()&&(!feedIds||feedIds.includes(f.id)));
  const groups=new Map<string,number>();
  for (const f of feeds) groups.set(f.substation,(groups.get(f.substation)??0)+f.capacityMVA);
  const totalMVA=[...groups.values()].reduce((a,b)=>a+b,0);
  const availableMVA=project.planning?.supplyPolicy==='normal'?totalMVA:Math.max(0,totalMVA-Math.max(0,...groups.values()));
  return {feeds,totalMVA,availableMVA,facilityLimitKW:availableMVA*1000*.95*(1-(project.planning?.reservePct??0)/100)};
}

/** Small max-flow check: shared feeders cannot be counted twice by independent waves. */
function supplyFits(project: Project, date: string, demands: {kw:number; feedIds?:string[]}[]): boolean {
  const combined=new Map<string,{kw:number;feedIds?:string[]}>();
  for(const demand of demands){const key=demand.feedIds?JSON.stringify([...demand.feedIds].sort()):'*',old=combined.get(key);if(old)old.kw+=demand.kw;else combined.set(key,{...demand});}
  demands=[...combined.values()];
  const {feeds}=supplyAt(project,date), contingency=project.planning?.supplyPolicy==='normal'?[undefined]:[undefined,...new Set(feeds.map(f=>f.substation))];
  for (const lost of contingency) {
    const active=feeds.filter(f=>lost===undefined||f.substation!==lost), n=active.length+demands.length+2, sink=n-1;
    const residual=Array.from({length:n},()=>Array<number>(n).fill(0));
    const required=demands.reduce((s,d)=>s+d.kw,0);
    active.forEach((f,i)=>{
      residual[0][1+i]=f.capacityMVA*1000*.95*(1-(project.planning?.reservePct??0)/100);
      demands.forEach((d,j)=>{if(!d.feedIds||d.feedIds.includes(f.id))residual[1+i][1+active.length+j]=required;});
    });
    demands.forEach((d,j)=>{residual[1+active.length+j][sink]=d.kw;});
    let flow=0;
    while(flow+1e-6<required) {
      const parent=Array<number>(n).fill(-1), queue=[0];parent[0]=0;
      for(let q=0;q<queue.length&&parent[sink]<0;q++)for(let j=1;j<n;j++)if(parent[j]<0&&residual[queue[q]][j]>1e-6){parent[j]=queue[q];queue.push(j);}
      if(parent[sink]<0)break;
      let amount=required-flow;
      for(let j=sink;j!==0;j=parent[j])amount=Math.min(amount,residual[parent[j]][j]);
      for(let j=sink;j!==0;j=parent[j]){residual[parent[j]][j]-=amount;residual[j][parent[j]]+=amount;}
      flow+=amount;
    }
    if(flow+1e-6<required)return false;
  }
  return true;
}
export function serviceGroupAt(project: Project, group: FacilityServiceGroup, date: string) {
  const inventoryIds=new Set([...project.equipment.map(e=>'equipment:'+e.id),...(project.facilityEquipment??[]).map(e=>'facility:'+e.id)]);
  const validRacks=new Set(project.equipment.map(e=>e.id));
  const catalog=resolveCatalog(project);
  const unitCategory=(id:string)=>{const equipment=id.startsWith('equipment:')?project.equipment.find(e=>id==='equipment:'+e.id):(project.facilityEquipment??[]).find(e=>id==='facility:'+e.id);return equipment?catalog.items.get(equipment.catalogId)?.category:undefined;};
  const invalidUnits=group.units.filter(u=>!inventoryIds.has(u.assetId)||!FACILITY_SERVICE_CATEGORIES[group.service].includes(unitCategory(u.assetId)??''));
  const offline=group.units.filter(u=>invalidUnits.includes(u)||u.availableFrom&&u.availableFrom>date
    ||project.planning?.incidents?.some(i=>i.assetId===u.assetId&&i.start<=date&&(!i.end||date<i.end)));
  const active=group.units.filter(u=>!offline.includes(u));
  const reserveKW=group.redundancy==='n+1'&&!offline.length?Math.max(0,...active.map(u=>u.capacityKW)):0;
  const invalid=[...invalidUnits.map(u=>u.assetId),...group.rackIds.filter(id=>!validRacks.has(id))];
  return {group,capacityKW:invalid.length?0:Math.max(0,active.reduce((s,u)=>s+u.capacityKW,0)-reserveKW),offline:offline.map(u=>u.assetId),invalid};
}
function waveFor(project: Project,e:EquipmentInstance) {
  return project.schedule.waves.find(w=>w.id===e.waveId)??project.schedule.waves.find(w=>e.podId&&w.podIds.includes(e.podId))??project.schedule.waves[0];
}
export interface RackReadiness {
  id:string; tag:string; hallId:string; waveId?:string; gpus:number; itKW:number;
  installedDate?:string; readyDate?:string; installed:boolean; admitted:boolean; serviceable:boolean;
  blockers:string[];
}
/** Conservative whole-rack planning admission; not live telemetry or a workload SLA guarantee. */
export function analyzeReadiness(project: Project, analysis: ProjectAnalysis, requestedDate?: string) {
  validatePlanning(project.planning);
  const mode=planningMode(project), date=requestedDate??project.planning?.asOf??analysis.schedule.readyForServiceDate;
  if(!validPlanningDate(date))throw new Error('planning-date');
  const catalog=resolveCatalog(project), supply=supplyAt(project,date), groups=(project.planning?.serviceGroups??[]).map(g=>serviceGroupAt(project,g,date));
  const gpuRacks=project.equipment.flatMap(e=>{const item=catalog.items.get(e.catalogId);return item?.category==='gpu-rack'?[{e,item}]:[];});
  const gpuKW=gpuRacks.reduce((s,{item})=>s+(item.power?.nameplateKW??0)*project.power.diversityFactor,0);
  // Keep all support and mechanical overhead. Admission never assumes idle plant disappears.
  const fixedKW=Math.max(0,analysis.power.facilityKW-gpuKW);
  const hallGpuKW=new Map<string,number>();
  const hallGpuLiquid=new Map<string,number>(),hallGpuAir=new Map<string,number>();
  for(const {e,item} of gpuRacks)hallGpuKW.set(e.hallId,(hallGpuKW.get(e.hallId)??0)+(item.power?.nameplateKW??0)*project.power.diversityFactor);
  for(const {e,item} of gpuRacks){const heat=item.power?.nameplateKW??0,liquid=heat*(item.cooling?.liquidFraction??0);hallGpuLiquid.set(e.hallId,(hallGpuLiquid.get(e.hallId)??0)+liquid);hallGpuAir.set(e.hallId,(hallGpuAir.get(e.hallId)??0)+heat-liquid);}
  const used=new Map<string,number>(), admittedDemands:{kw:number;feedIds?:string[]}[]=[{kw:fixedKW}];
  const findEnd=(id:string)=>analysis.schedule.tasks.find(t=>t.id===id)?.end;
  const rows: RackReadiness[]=gpuRacks.map(({e,item})=>{
    const w=waveFor(project,e), waveId=w?.id??'wave-all';
    return {id:e.id,tag:e.tag,hallId:e.hallId,waveId,gpus:item.compute?.gpus??0,itKW:(item.power?.nameplateKW??0)*project.power.diversityFactor,
      installedDate:findEnd(`${waveId}-rack`),readyDate:findEnd(`${waveId}-handover`),installed:false,admitted:false,serviceable:false,blockers:[]};
  }).sort((a,b)=>(a.readyDate??'9999').localeCompare(b.readyDate??'9999')||a.id.localeCompare(b.id));
  for (const row of rows) {
    const equipment=project.equipment.find(e=>e.id===row.id)!, item=catalog.items.get(equipment.catalogId)!, hall=project.halls.find(h=>h.id===row.hallId);
    const liquidFraction=item.cooling?.liquidFraction??0, heat=item.power?.nameplateKW??0, w=waveFor(project,equipment);
    row.installed=!!row.installedDate&&row.installedDate<=date;
    if (mode==='reference')continue;
    const otherHallKW=Math.max(0,(analysis.power.perHall.find(h=>h.hallId===row.hallId)?.itKW??0)-(hallGpuKW.get(row.hallId)??0));
    const thermal=analysis.cooling.perHall?.find(h=>h.hallId===row.hallId);
    const otherLiquid=Math.max(0,(thermal?.liquidKW??0)-(hallGpuLiquid.get(row.hallId)??0)),otherAir=Math.max(0,(thermal?.airKW??0)-(hallGpuAir.get(row.hallId)??0));
    const resources=[{key:'hall:'+row.hallId,limit:Math.max(0,(hall?.itPowerBudgetKW??0)-otherHallKW),demand:row.itKW},
      {key:'hall-liquid:'+row.hallId,limit:Math.max(0,(hall?.liquidCoolingBudgetKW??0)-otherLiquid),demand:heat*liquidFraction},
      {key:'hall-air:'+row.hallId,limit:Math.max(0,(hall?.airCoolingBudgetKW??0)-otherAir),demand:heat*(1-liquidFraction)},
      ...groups.filter(g=>g.group.rackIds.includes(row.id)).map(g=>({key:'group:'+g.group.id,limit:g.capacityKW,demand:g.group.service==='power'?row.itKW:heat*(g.group.service==='liquid'?liquidFraction:1-liquidFraction)}))];
    // Existing engineering findings are retained. An unrelated rack-local error need not stop this rack.
    const errors=analysis.issues.filter(i=>i.severity==='error'&&!/^(power-utility|layout-budget-limited|power-hall-budget|schedule)/.test(i.id)
      &&(!i.refs?.length||i.refs.some(id=>[row.id,row.hallId,equipment.podId].includes(id))));
    for(const issue of errors)row.blockers.push('design:'+issue.id);
    for(const resource of resources)if((used.get(resource.key)??0)+resource.demand>resource.limit+1e-6)row.blockers.push(resource.key);
    const demand={kw:row.itKW,feedIds:w?.utilityFeedIds};
    if(!supplyFits(project,date,[...admittedDemands,demand]))row.blockers.push('supply');
    row.admitted=!row.blockers.length;
    if(row.admitted){admittedDemands.push(demand);for(const resource of resources)used.set(resource.key,(used.get(resource.key)??0)+resource.demand);}
    if(!row.readyDate||row.readyDate>date)row.blockers.push('schedule');
    row.serviceable=row.admitted&&!row.blockers.length;
  }
  return {mode,date,requiredMVA:analysis.power.utilityRequiredMVA,supply,fixedKW,groups,racks:rows,
    plannedGPUs:rows.reduce((s,r)=>s+r.gpus,0),installedGPUs:rows.filter(r=>r.installed).reduce((s,r)=>s+r.gpus,0),
    admittedGPUs:mode==='reference'?null:rows.filter(r=>r.admitted).reduce((s,r)=>s+r.gpus,0),
    serviceableGPUs:mode==='reference'?null:rows.filter(r=>r.serviceable).reduce((s,r)=>s+r.gpus,0)};
}
