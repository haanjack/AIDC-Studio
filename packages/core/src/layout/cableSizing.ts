import type {CableEndpoint,CablePlanRow,CablePlanningOptions,Project,ProjectAnalysis} from '../model/types.ts';
import {CABLE_PLANNING_SOURCES,planningCableDiameterMm,resolveCablePlanning,validCablePlanning} from '../model/cablePlanning.ts';
import {resolveCatalog,withCatalog} from '../catalog/registry.ts';
import {cableViewRows} from '../engines/cableView.ts';
import {buildSwitchUnits} from '../engines/links.ts';
import {cableEndpointKey} from '../engines/cabling.ts';
import type {RegisteredTrayRoute} from './trayRouting.ts';

export interface CableSizingRoute {
  runId:string;
  sourceRunIds?:string[];
  registered?:Pick<RegisteredTrayRoute,'trayIds'|'sections'>;
}
export interface PlannedHarness {
  id:string; kind:'point-to-point'|'fanout'|'unresolved'; cableTypeId:string;
  fanout:number; usedLegs:number; unusedLegs:number; parent:CableEndpoint|null;
  connectionKeys:string[]; lengthM:number; basis:string; issues:string[];
}
const sum=<T,>(items:readonly T[],value:(item:T)=>number)=>items.reduce((n,item)=>n+value(item),0);
const split=(endpoint:CableEndpoint)=>{
  const m=/^(.*)\/([1-9]\d*)$/.exec(endpoint.port);
  return m?{parent:{equipmentId:endpoint.equipmentId,port:m[1]},lane:Number(m[2])}:null;
};

/** Merge repeat visits before building load events: a leg occupies a section once. */
function intervals(values:{from:number;to:number}[]) {
  const merged:{from:number;to:number}[]=[];
  for(const value of [...values].sort((a,b)=>a.from-b.from)){
    const last=merged.at(-1);
    if(last&&value.from<=last.to+1e-9)last.to=Math.max(last.to,value.to);
    else merged.push({...value});
  }
  return merged;
}

/** Design estimate. Explicit schedule lanes group proposed fanouts; generic
 * connector geometry never determines procurement quantities. Fanouts split
 * inside the rack, so overhead trays carry one branch jacket per routed leg. */
export function estimateCableInstallation(project:Project,analysis:ProjectAnalysis,hallId:string,routes:readonly CableSizingRoute[],override?:CablePlanningOptions) {
  if(!project.halls.some(h=>h.id===hallId))throw new Error('Unknown cable sizing hall: '+hallId);
  const catalog=resolveCatalog(project);
  return withCatalog(catalog,()=>{
    const settings=resolveCablePlanning(override??project.cablePlanning),equipment=new Map(project.equipment.map(e=>[e.id,e]));
    const all=cableViewRows(project,analysis),rows=all.filter(row=>row.state==='active'&&[row.fromEndpoint,row.toEndpoint].some(e=>equipment.get(e.equipmentId)?.hallId===hallId)).sort((a,b)=>a.connectionKey.localeCompare(b.connectionKey));
    const units=buildSwitchUnits(project,analysis),assemblies:PlannedHarness[]=[],consumed=new Set<string>();
    const unitByRackU=new Map(units.map(u=>[`${u.rackId}\0${u.u}`,u]));
    const groups=new Map<string,{parent:CableEndpoint;rows:CablePlanRow[];both:boolean}>();
    for(const row of rows){
      const ends=[split(row.fromEndpoint),split(row.toEndpoint)];
      for(const end of ends)if(end){const key=cableEndpointKey(end.parent),group=groups.get(key)??{parent:end.parent,rows:[],both:false};group.rows.push(row);group.both||=ends.every(Boolean);groups.set(key,group);}
    }
    const add=(kind:PlannedHarness['kind'],members:CablePlanRow[],fanout:number,parent:CableEndpoint|null,basis:string,issues:string[]=[])=>{
      assemblies.push({id:'harness-'+String(assemblies.length+1).padStart(6,'0'),kind,cableTypeId:members[0].cableTypeId,fanout,usedLegs:members.length,unusedLegs:Math.max(0,fanout-members.length),parent,connectionKeys:members.map(r=>r.connectionKey).sort(),lengthM:Math.max(...members.map(r=>r.lengthM)),basis,issues});
      for(const member of members)consumed.add(member.connectionKey);
    };
    for(const [,group] of [...groups].sort(([a],[b])=>a.localeCompare(b))){
      if(group.both)continue;
      const members=group.rows;
      const specs=new Set(members.map(r=>`${r.cableTypeId}\0${r.fabricKey}\0${r.speedGbps}`));
      const lanes=members.map(r=>split(r.fromEndpoint)?.parent.port===group.parent.port&&r.fromEndpoint.equipmentId===group.parent.equipmentId?split(r.fromEndpoint)!.lane:split(r.toEndpoint)!.lane);
      if(specs.size!==1||new Set(lanes).size!==lanes.length)continue;
      const match=/^U(\d+):/.exec(group.parent.port),unit=match?unitByRackU.get(`${group.parent.equipmentId}\0${Number(match[1])}`):undefined;
      const rate=unit?(group.parent.port.includes(':UP')?catalog.items.get(unit.catalogId)?.switch?.uplinkPortGbps??unit.portGbps:unit.portGbps):undefined;
      const ratio=rate&&members[0].speedGbps?rate/members[0].speedGbps:undefined;
      const fanout=ratio!==undefined?ratio:2**Math.ceil(Math.log2(Math.max(2,...lanes)));
      if(![2,4,8,16].includes(fanout)||lanes.some(l=>l>fanout)||members.length>fanout)continue;
      add('fanout',members,fanout,group.parent,ratio!==undefined?'declared-port-rate-and-lanes':'lane-address-assumption');
    }
    for(const row of rows)if(!consumed.has(row.connectionKey)){
      const unbound=!!(split(row.fromEndpoint)||split(row.toEndpoint));
      add(unbound?'unresolved':'point-to-point',[row],1,null,unbound?'one-unit-per-unresolved-leg-allowance':'schedule-point-to-point',unbound?['breakout-design-required']:[]);
    }
    const quantitiesMap=new Map<string,{cableTypeId:string;kind:PlannedHarness['kind'];fanout:number;assemblies:number;legs:number;maximumLegLengthM:number}>();
    for(const a of assemblies){const key=`${a.cableTypeId}\0${a.kind}\0${a.fanout}`,q=quantitiesMap.get(key)??{cableTypeId:a.cableTypeId,kind:a.kind,fanout:a.fanout,assemblies:0,legs:0,maximumLegLengthM:0};q.assemblies++;q.legs+=a.usedLegs;q.maximumLegLengthM=Math.max(q.maximumLegLengthM,a.lengthM);quantitiesMap.set(key,q);}
    const quantities=[...quantitiesMap.values()].map(q=>({...q,spares:Math.ceil(q.assemblies*settings.harnessSpareRatio),plannedOrder:q.assemblies+Math.ceil(q.assemblies*settings.harnessSpareRatio)}));
    const diameterProfiles=[...new Set(rows.map(r=>r.cableTypeId))].sort().map(id=>{
      const type=catalog.cables.get(id),diameterMm=settings.diameterMmByType[id]??(type?planningCableDiameterMm(type):null);
      return {cableTypeId:id,diameterMm,basis:settings.diameterMmByType[id]!==undefined?'user-planning-value':type?.kind==='cat6a'?'reference-cat6a-example':type&&['aoc','mmf','smf','dac'].includes(type.kind)?'reference-planning-average':'planning-assumption',source:settings.diameterMmByType[id]!==undefined?null:type?.kind==='cat6a'?CABLE_PLANNING_SOURCES.cat6a:type&&['aoc','mmf','smf','dac'].includes(type.kind)?CABLE_PLANNING_SOURCES.guide:null};
    });
    const diameters=new Map(diameterProfiles.map(p=>[p.cableTypeId,p.diameterMm]));
    const byRun=new Map(routes.flatMap(route=>(route.sourceRunIds??[route.runId]).map(id=>[id,route] as const)));
    type Load={from:number;to:number;area:number;count:number};
    const loads=new Map<string,Load[]>(),unknownDiameterKeys:string[]=[],unassignedKeys:string[]=[],localKeys:string[]=[];
    let unassignedAreaMm2=0,registeredLegs=0;
    const storedTrays=(project.trays??[]).filter(t=>t.hallId===hallId),trayById=new Map(storedTrays.map(t=>[t.id,t]));
    // Validate and merge sections once per unique route object, then accumulate legs per (route, area) to avoid ~100x duplicate sweep-line events.
    type MergedRouteSpans = Map<string, { from: number; to: number }[]>;
    const routeSpansCache = new Map<object, MergedRouteSpans | null>();
    const routeSpansFor = (route: NonNullable<(typeof routes)[number]['registered']>): MergedRouteSpans | null => {
      if (routeSpansCache.has(route)) return routeSpansCache.get(route)!;
      const sections = route.sections ?? [];
      if (!sections.length) { routeSpansCache.set(route, null); return null; }
      const perSeg = new Map<string, typeof sections>();
      for (const s of sections) {
        const tray = trayById.get(s.trayId);
        if (!tray || !Number.isInteger(s.segmentIndex) || s.segmentIndex < 0 || s.segmentIndex >= tray.points.length - 1 || !Number.isFinite(s.from) || !Number.isFinite(s.to) || s.from < 0 || s.to > 1 || s.to <= s.from) {
          routeSpansCache.set(route, null);
          return null;
        }
        const key = `${s.trayId}\0${s.segmentIndex}`;
        let list = perSeg.get(key);
        if (!list) { list = []; perSeg.set(key, list); }
        list.push(s);
      }
      const merged: MergedRouteSpans = new Map();
      for (const [key, list] of perSeg) merged.set(key, intervals(list));
      routeSpansCache.set(route, merged);
      return merged;
    };
    const routeBundleCounts = new Map<MergedRouteSpans, Map<number, number>>();
    for(const row of rows){
      const diameter=diameters.get(row.cableTypeId),area=diameter?Math.PI*(diameter/2)**2:null;
      if(area===null)unknownDiameterKeys.push(row.connectionKey);
      if(row.fromEndpoint.equipmentId===row.toEndpoint.equipmentId){localKeys.push(row.connectionKey);continue;}
      const route=row.runId?byRun.get(row.runId)?.registered:undefined;
      const mergedSpans=route?routeSpansFor(route):null;
      if(!mergedSpans){unassignedKeys.push(row.connectionKey);if(area!==null)unassignedAreaMm2+=area;continue;}
      registeredLegs++;
      if(area===null)continue;
      let byArea=routeBundleCounts.get(mergedSpans);
      if(!byArea){byArea=new Map();routeBundleCounts.set(mergedSpans,byArea);}
      byArea.set(area,(byArea.get(area)??0)+1);
    }
    for (const [mergedSpans, byArea] of routeBundleCounts) {
      let totalArea = 0, totalCount = 0;
      for (const [area, count] of byArea) { totalArea += area * count; totalCount += count; }
      for (const [key, spans] of mergedSpans) {
        let values = loads.get(key);
        if (!values) { values = []; loads.set(key, values); }
        for (const span of spans) values.push({ from: span.from, to: span.to, area: totalArea, count: totalCount });
      }
    }
    const trayLoads=storedTrays.map(tray=>{
      const section=settings.trayOverrides[tray.id],innerWidthMm=section?.innerWidthMm??tray.widthM*1000-settings.trayWallAllowanceMm,innerDepthMm=section?.innerDepthMm??settings.trayDepthMm,insideAreaMm2=innerWidthMm*innerDepthMm;
      let peakAreaMm2=0,legsAtPeak=0,peakSegmentIndex=0,peakFrom=0,peakTo=0;
      const segments=[];
      for(let index=0;index<tray.points.length-1;index++){
        const values=loads.get(`${tray.id}\0${index}`)??[],events=new Map<number,{area:number;count:number}>();
        for(const value of values)for(const [t,sign] of [[value.from,1],[value.to,-1]]){const pos=Math.round(t*1e9)/1e9,event=events.get(pos)??{area:0,count:0};event.area+=sign*value.area;event.count+=sign*value.count;events.set(pos,event);}
        const positions=[...events.keys()].sort((a,b)=>a-b);let area=0,count=0,segmentPeak=0,segmentLegs=0;
        for(let i=0;i<positions.length-1;i++){
          const p=positions[i],event=events.get(p)!;area+=event.area;count+=event.count;
          if(area>segmentPeak+1e-7){segmentPeak=area;segmentLegs=count;}
          if(area>peakAreaMm2+1e-7){peakAreaMm2=area;legsAtPeak=count;peakSegmentIndex=index;peakFrom=p;peakTo=positions[i+1];}
        }
        segments.push({index,peakAreaMm2:segmentPeak,legsAtPeak:segmentLegs});
      }
      const usable=innerWidthMm>0&&innerDepthMm>0,growth=1+settings.growthReserveRatio,designAreaMm2=peakAreaMm2*growth;
      const fillRatio=usable?peakAreaMm2/insideAreaMm2:null,designFillRatio=usable?designAreaMm2/insideAreaMm2:null;
      const requiredInnerWidthMm=usable?Math.ceil(designAreaMm2/(innerDepthMm*settings.targetFillRatio)):null;
      const requiredNominalWidthMm=requiredInnerWidthMm===null?null:requiredInnerWidthMm+settings.trayWallAllowanceMm;
      const proposedWidths=[150,200,300,450,600,750,900,1000,1200];
      const proposedNominalWidthMm=requiredNominalWidthMm===null?null:proposedWidths.find(w=>w>=requiredNominalWidthMm)??Math.ceil(requiredNominalWidthMm/50)*50;
      return {id:tray.id,nominalWidthMm:tray.widthM*1000,innerWidthMm,innerDepthMm,insideAreaMm2,peakAreaMm2,legsAtPeak,fillRatio,designFillRatio,targetFillRatio:settings.targetFillRatio,requiredInnerWidthMm,requiredNominalWidthMm,proposedNominalWidthMm,overTarget:designFillRatio!==null&&designFillRatio>settings.targetFillRatio,unassignedStressFillRatio:usable?(peakAreaMm2+unassignedAreaMm2)*growth/insideAreaMm2:null,peak:{segmentIndex:peakSegmentIndex,from:peakFrom,to:peakTo},segments,status:!usable?'invalid-section':unknownDiameterKeys.length?'incomplete-diameter':'preliminary'};
    });
    return {schema:'aidc.cable-installation-estimate/1' as const,status:'preliminary' as const,hallId,settings,
      assumptions:{fanoutLocation:'inside-rack',trayLoad:'one-branch-jacket-per-scheduled-leg',diameterBasis:'planning-profiles-not-render-radii',sectionBasis:'stored-segment-traversal',spares:'ceil-per-type-kind-fanout-family-not-installed',growth:'future-design-capacity-not-spare-stock',hallScope:'incident-assemblies-do-not-sum-halls',compliance:'not-a-code-or-vendor-certification'},
      summary:{scheduledLegs:rows.length,assemblies:assemblies.length,pointToPoint:assemblies.filter(a=>a.kind==='point-to-point').length,fanouts:assemblies.filter(a=>a.kind==='fanout').length,unresolvedAllowances:assemblies.filter(a=>a.kind==='unresolved').length,spares:sum(quantities,q=>q.spares),plannedOrder:sum(quantities,q=>q.plannedOrder),registeredLegs,localLegs:localKeys.length,unassignedLegs:unassignedKeys.length,unknownDiameterLegs:unknownDiameterKeys.length,invalidSectionTrays:trayLoads.filter(t=>t.status==='invalid-section').length,overTargetTrays:trayLoads.filter(t=>t.overTarget).length,maximumDesignFillRatio:Math.max(0,...trayLoads.map(t=>t.designFillRatio??0)),invalidSavedSettings:project.cablePlanning!==undefined&&!validCablePlanning(project.cablePlanning)},
      quantities,assemblies,diameterProfiles,trayLoads,unassignedKeys,unknownDiameterKeys,sources:CABLE_PLANNING_SOURCES};
  });
}
