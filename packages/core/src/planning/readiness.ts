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
interface DemandBucket { kw: number; feedSet?: Set<string> }

function supplyFitsPrepared(
  feeds: { id: string; substation: string; capacityKW: number }[],
  contingency: (string | undefined)[],
  buckets: Iterable<DemandBucket>,
): boolean {
  const demands: DemandBucket[] = [];
  let required = 0;
  for (const b of buckets) {
    if (b.kw > 0) {
      demands.push(b);
      required += b.kw;
    }
  }
  if (required <= 1e-6) return true;
  for (const lost of contingency) {
    const active = lost === undefined ? feeds : feeds.filter((f) => f.substation !== lost);
    const n = active.length + demands.length + 2;
    const sink = n - 1;
    const residual = Array.from({ length: n }, () => new Float64Array(n));
    for (let i = 0; i < active.length; i++) {
      const f = active[i];
      residual[0][1 + i] = f.capacityKW;
      for (let j = 0; j < demands.length; j++) {
        const d = demands[j];
        if (!d.feedSet || d.feedSet.has(f.id)) residual[1 + i][1 + active.length + j] = required;
      }
    }
    for (let j = 0; j < demands.length; j++) residual[1 + active.length + j][sink] = demands[j].kw;
    let flow = 0;
    const parent = new Int32Array(n);
    const queue = new Int32Array(n);
    while (flow + 1e-6 < required) {
      parent.fill(-1);
      parent[0] = 0;
      let qh = 0;
      let qt = 0;
      queue[qt++] = 0;
      while (qh < qt && parent[sink] < 0) {
        const u = queue[qh++];
        const row = residual[u];
        for (let j = 1; j < n; j++) {
          if (parent[j] < 0 && row[j] > 1e-6) {
            parent[j] = u;
            queue[qt++] = j;
          }
        }
      }
      if (parent[sink] < 0) break;
      let amount = required - flow;
      for (let j = sink; j !== 0; j = parent[j]) amount = Math.min(amount, residual[parent[j]][j]);
      for (let j = sink; j !== 0; j = parent[j]) {
        residual[parent[j]][j] -= amount;
        residual[j][parent[j]] += amount;
      }
      flow += amount;
    }
    if (flow + 1e-6 < required) return false;
  }
  return true;
}

interface ServiceGroupIndex {
  inventoryCategory: Map<string, string | undefined>;
  validRacks: Set<string>;
  offlineByIncident: Set<string>;
}

function buildServiceGroupIndex(project: Project, date: string): ServiceGroupIndex {
  const catalog = resolveCatalog(project);
  const inventoryCategory = new Map<string, string | undefined>();
  const validRacks = new Set<string>();
  for (const e of project.equipment) {
    validRacks.add(e.id);
    inventoryCategory.set('equipment:' + e.id, catalog.items.get(e.catalogId)?.category);
  }
  for (const e of project.facilityEquipment ?? []) {
    inventoryCategory.set('facility:' + e.id, catalog.items.get(e.catalogId)?.category);
  }
  const offlineByIncident = new Set<string>();
  for (const i of project.planning?.incidents ?? []) {
    if (i.start <= date && (!i.end || date < i.end)) offlineByIncident.add(i.assetId);
  }
  return { inventoryCategory, validRacks, offlineByIncident };
}

function serviceGroupAtIndexed(group: FacilityServiceGroup, date: string, idx: ServiceGroupIndex) {
  const allowedCategories = FACILITY_SERVICE_CATEGORIES[group.service];
  const invalidUnitIds = new Set<string>();
  const offlineIds: string[] = [];
  const active: FacilityServiceGroup['units'] = [];
  for (const u of group.units) {
    const cat = idx.inventoryCategory.get(u.assetId);
    const bad = !idx.inventoryCategory.has(u.assetId) || !allowedCategories.includes(cat ?? '');
    if (bad) invalidUnitIds.add(u.assetId);
    if (bad || (u.availableFrom && u.availableFrom > date) || idx.offlineByIncident.has(u.assetId)) {
      offlineIds.push(u.assetId);
    } else {
      active.push(u);
    }
  }
  const reserveKW = group.redundancy === 'n+1' && !offlineIds.length ? Math.max(0, ...active.map((u) => u.capacityKW)) : 0;
  const invalid = [...invalidUnitIds, ...group.rackIds.filter((id) => !idx.validRacks.has(id))];
  return { group, capacityKW: invalid.length ? 0 : Math.max(0, active.reduce((s, u) => s + u.capacityKW, 0) - reserveKW), offline: offlineIds, invalid };
}

export function serviceGroupAt(project: Project, group: FacilityServiceGroup, date: string) {
  return serviceGroupAtIndexed(group, date, buildServiceGroupIndex(project, date));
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
  const catalog=resolveCatalog(project), supply=supplyAt(project,date);
  const groupIdx = buildServiceGroupIndex(project, date);
  const groups=(project.planning?.serviceGroups??[]).map(g=>serviceGroupAtIndexed(g,date,groupIdx));
  const eqById = new Map(project.equipment.map((e) => [e.id, e]));
  const hallById = new Map(project.halls.map((h) => [h.id, h]));
  const taskEndById = new Map(analysis.schedule.tasks.map((t) => [t.id, t.end]));
  const powerHallById = new Map(analysis.power.perHall.map((h) => [h.hallId, h]));
  const coolingHallById = new Map((analysis.cooling.perHall ?? []).map((h) => [h.hallId, h]));
  const waveById = new Map(project.schedule.waves.map((w) => [w.id, w]));
  const waveByPodId = new Map<string, (typeof project.schedule.waves)[number]>();
  for (const w of project.schedule.waves) {
    for (const pid of w.podIds) if (!waveByPodId.has(pid)) waveByPodId.set(pid, w);
  }
  const firstWave = project.schedule.waves[0];
  const waveForIndexed = (e: EquipmentInstance) =>
    (e.waveId ? waveById.get(e.waveId) : undefined) ?? (e.podId ? waveByPodId.get(e.podId) : undefined) ?? firstWave;

  const groupsByRackId = new Map<string, (typeof groups)[number][]>();
  for (const g of groups) {
    for (const rid of g.group.rackIds) {
      const list = groupsByRackId.get(rid);
      if (list) list.push(g);
      else groupsByRackId.set(rid, [g]);
    }
  }

  const globalDesignErrors: string[] = [];
  const designErrorsByRef = new Map<string, string[]>();
  for (const issue of analysis.issues) {
    if (issue.severity !== 'error' || /^(power-utility|layout-budget-limited|power-hall-budget|schedule)/.test(issue.id)) continue;
    const tag = 'design:' + issue.id;
    if (!issue.refs?.length) {
      globalDesignErrors.push(tag);
    } else {
      for (const ref of issue.refs) {
        const list = designErrorsByRef.get(ref);
        if (list) list.push(tag);
        else designErrorsByRef.set(ref, [tag]);
      }
    }
  }

  const gpuRacks=project.equipment.flatMap(e=>{const item=catalog.items.get(e.catalogId);return item?.category==='gpu-rack'?[{e,item}]:[];});
  const gpuKW=gpuRacks.reduce((s,{item})=>s+(item.power?.nameplateKW??0)*project.power.diversityFactor,0);
  // Keep all support and mechanical overhead. Admission never assumes idle plant disappears.
  const fixedKW=Math.max(0,analysis.power.facilityKW-gpuKW);
  const hallGpuKW=new Map<string,number>();
  const hallGpuLiquid=new Map<string,number>(),hallGpuAir=new Map<string,number>();
  for(const {e,item} of gpuRacks){
    const heat=item.power?.nameplateKW??0,liquid=heat*(item.cooling?.liquidFraction??0);
    hallGpuKW.set(e.hallId,(hallGpuKW.get(e.hallId)??0)+heat*project.power.diversityFactor);
    hallGpuLiquid.set(e.hallId,(hallGpuLiquid.get(e.hallId)??0)+liquid);
    hallGpuAir.set(e.hallId,(hallGpuAir.get(e.hallId)??0)+heat-liquid);
  }
  const reserveScale = 1000 * 0.95 * (1 - (project.planning?.reservePct ?? 0) / 100);
  const preparedFeeds = supply.feeds.map((f) => ({ id: f.id, substation: f.substation, capacityKW: f.capacityMVA * reserveScale }));
  const contingency = project.planning?.supplyPolicy === 'normal' ? [undefined] : [undefined, ...new Set(supply.feeds.map((f) => f.substation))];
  const admittedBuckets = new Map<string, DemandBucket>([['*', { kw: fixedKW }]]);
  const feedKeyCache = new Map<readonly string[], { key: string; feedSet: Set<string> }>();
  const feedBucketMeta = (feedIds?: string[]) => {
    if (!feedIds) return { key: '*', feedSet: undefined };
    let cached = feedKeyCache.get(feedIds);
    if (!cached) {
      const sorted = [...feedIds].sort();
      cached = { key: 'f:' + sorted.join('\0'), feedSet: new Set(sorted) };
      feedKeyCache.set(feedIds, cached);
    }
    return cached;
  };

  const used=new Map<string,number>();
  const rows: RackReadiness[]=gpuRacks.map(({e,item})=>{
    const w=waveForIndexed(e), waveId=w?.id??'wave-all';
    return {id:e.id,tag:e.tag,hallId:e.hallId,waveId,gpus:item.compute?.gpus??0,itKW:(item.power?.nameplateKW??0)*project.power.diversityFactor,
      installedDate:taskEndById.get(`${waveId}-rack`),readyDate:taskEndById.get(`${waveId}-handover`),installed:false,admitted:false,serviceable:false,blockers:[]};
  }).sort((a,b)=>(a.readyDate??'9999').localeCompare(b.readyDate??'9999')||a.id.localeCompare(b.id));
  for (const row of rows) {
    const equipment=eqById.get(row.id)!, item=catalog.items.get(equipment.catalogId)!, hall=hallById.get(row.hallId);
    const liquidFraction=item.cooling?.liquidFraction??0, heat=item.power?.nameplateKW??0, w=waveForIndexed(equipment);
    row.installed=!!row.installedDate&&row.installedDate<=date;
    if (mode==='reference')continue;
    const otherHallKW=Math.max(0,(powerHallById.get(row.hallId)?.itKW??0)-(hallGpuKW.get(row.hallId)??0));
    const thermal=coolingHallById.get(row.hallId);
    const otherLiquid=Math.max(0,(thermal?.liquidKW??0)-(hallGpuLiquid.get(row.hallId)??0)),otherAir=Math.max(0,(thermal?.airKW??0)-(hallGpuAir.get(row.hallId)??0));
    const rackGroups = groupsByRackId.get(row.id) ?? [];
    const resources=[{key:'hall:'+row.hallId,limit:Math.max(0,(hall?.itPowerBudgetKW??0)-otherHallKW),demand:row.itKW},
      {key:'hall-liquid:'+row.hallId,limit:Math.max(0,(hall?.liquidCoolingBudgetKW??0)-otherLiquid),demand:heat*liquidFraction},
      {key:'hall-air:'+row.hallId,limit:Math.max(0,(hall?.airCoolingBudgetKW??0)-otherAir),demand:heat*(1-liquidFraction)},
      ...rackGroups.map(g=>({key:'group:'+g.group.id,limit:g.capacityKW,demand:g.group.service==='power'?row.itKW:heat*(g.group.service==='liquid'?liquidFraction:1-liquidFraction)}))];
    // Existing engineering findings are retained. An unrelated rack-local error need not stop this rack.
    const seenDesign = new Set<string>();
    for (const tag of globalDesignErrors) { seenDesign.add(tag); row.blockers.push(tag); }
    for (const ref of [row.id, row.hallId, equipment.podId]) {
      if (!ref) continue;
      for (const tag of designErrorsByRef.get(ref) ?? []) {
        if (!seenDesign.has(tag)) { seenDesign.add(tag); row.blockers.push(tag); }
      }
    }
    for(const resource of resources)if((used.get(resource.key)??0)+resource.demand>resource.limit+1e-6)row.blockers.push(resource.key);
    const { key: fKey, feedSet } = feedBucketMeta(w?.utilityFeedIds);
    const prevBucket = admittedBuckets.get(fKey);
    if (prevBucket) prevBucket.kw += row.itKW;
    else admittedBuckets.set(fKey, { kw: row.itKW, feedSet });
    const fits = supplyFitsPrepared(preparedFeeds, contingency, admittedBuckets.values());
    if (!fits) row.blockers.push('supply');
    row.admitted=!row.blockers.length;
    if(row.admitted){
      for(const resource of resources)used.set(resource.key,(used.get(resource.key)??0)+resource.demand);
    } else {
      if (prevBucket) prevBucket.kw -= row.itKW;
      else admittedBuckets.delete(fKey);
    }
    if(!row.readyDate||row.readyDate>date)row.blockers.push('schedule');
    row.serviceable=row.admitted&&!row.blockers.length;
  }
  return {mode,date,requiredMVA:analysis.power.utilityRequiredMVA,supply,fixedKW,groups,racks:rows,
    plannedGPUs:rows.reduce((s,r)=>s+r.gpus,0),installedGPUs:rows.filter(r=>r.installed).reduce((s,r)=>s+r.gpus,0),
    admittedGPUs:mode==='reference'?null:rows.filter(r=>r.admitted).reduce((s,r)=>s+r.gpus,0),
    serviceableGPUs:mode==='reference'?null:rows.filter(r=>r.serviceable).reduce((s,r)=>s+r.gpus,0)};
}
