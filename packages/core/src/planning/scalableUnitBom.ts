import { cableTypes, findCatalogItem } from '../catalog/catalog.ts';
import { resolveCatalog, withCatalog } from '../catalog/registry.ts';
import { fabricKeyOfRun } from '../engines/links.ts';
import type { ScalableUnitPlan } from './scalableUnits.ts';
import type { EquipmentInstance, Project, ProjectAnalysis, SpecSource } from '../model/types.ts';

export const DGX_B300_XDR_SU = {
  architecture: 'https://docs.nvidia.com/dgx-superpod/reference-architecture/scalable-infrastructure-b300-xdr/latest/dgx-superpod-architecture.html',
  components: 'https://docs.nvidia.com/dgx-superpod/reference-architecture/scalable-infrastructure-b300-xdr/latest/components.html',
  network: 'https://docs.nvidia.com/dgx-superpod/reference-architecture/scalable-infrastructure-b300-xdr/latest/network-fabrics.html',
  catalogId:'nvidia-dgx-b300-4x', racks:18, servers:72, gpus:576, rackPdus:54,
  leaves:8, spineForOneUnit:4, serverLinks:576, spineLinks:576,
} as const;

export function scalableUnitMembership(e:EquipmentInstance|undefined){
  const definition=e?.meta?.suDefinitionId,instance=e?.meta?.suInstance;
  return typeof definition==='string' && typeof instance==='number' ? {definition,instance} : null;
}
export interface SuBomRow {
  scope:string; kind:'equipment'|'server'|'switch'|'unplaced-switch'|'cable'|'optic'|'tray'|'busway'|'tapoff';
  model:string; modelId?:string; role?:string; fabricKey?:string; plane?:number; unitId?:string; qty:number; source:SpecSource; reference?:string;
}
export interface SuNetworkBoundary {
  from:string; to:string; fabric:string; plane:number; tier:string; links:number;
}

/** Installed BOM and effective cable plan, counted once even for inter-unit or shared links. */
export function scalableUnitBom(project:Project,analysis:ProjectAnalysis,hallId:string){
  return withCatalog(resolveCatalog(project),()=>scalableUnitBomInner(project,analysis,hallId));
}
function scalableUnitBomInner(project:Project,analysis:ProjectAnalysis,hallId:string){
  const plans=new Map(project.scalableUnits?.map(p=>[p.id,p.name]));
  const shared='shared';
  const scope=(e:EquipmentInstance|undefined)=>{
    const unit=scalableUnitMembership(e);
    if(!unit)return shared;
    return (plans.get(unit.definition)??unit.definition)+' · '+unit.instance;
  };
  const byId=new Map(project.equipment.map(e=>[e.id,e]));
  const hallNames=new Map(project.halls.map(hall=>[hall.id,hall.name]));
  const boundaryScope=(e:EquipmentInstance|undefined)=>{
    const group=scope(e);
    return e&&e.hallId!==hallId?`${hallNames.get(e.hallId)??e.hallId} / ${group}`:group;
  };
  const hallEquipment=project.equipment.filter(e=>e.hallId===hallId);
  const byTag=new Map(project.equipment.map(e=>[e.tag,e]));
  const lines=new Map<string,SuBomRow>(), boundaries=new Map<string,SuNetworkBoundary>();
  const add=(row:SuBomRow)=>{
    const key=`${row.scope}\0${row.kind}\0${row.model}\0${row.modelId??''}\0${row.unitId??''}\0${row.role??''}\0${row.fabricKey??''}\0${row.plane??''}\0${row.source}\0${row.reference??''}`;
    const existing=lines.get(key);
    if(existing)existing.qty+=row.qty;
    else lines.set(key,row);
  };
  for(const equipment of hallEquipment){
    const item=findCatalogItem(equipment.catalogId);
    if(!item)continue;
    const group=scope(equipment),reference=item.links?.[0]?.url,unitId=scalableUnitMembership(equipment)?.definition;
    add({scope:group,kind:'equipment',unitId,modelId:item.id,model:item.name,qty:1,source:item.source,reference});
    if(item.compute?.nodesPerRack && typeof item.meta?.node==='string'){
      add({scope:group,kind:'server',unitId,modelId:item.meta.node,model:item.meta.node,qty:item.compute.nodesPerRack,source:item.source,reference});
    }
  }
  for(const rack of analysis.network.rackLoads??[]){
    const equipment=byId.get(rack.rackId);
    if(equipment?.hallId!==hallId)continue;
    for(const sw of rack.switches){
      const model=findCatalogItem(sw.catalogId);
      add({scope:scope(equipment),kind:'switch',unitId:scalableUnitMembership(equipment)?.definition,modelId:sw.catalogId,role:sw.role,fabricKey:sw.fabricKey??sw.fabric,plane:sw.plane??1,model:(model?.name??sw.catalogId)+' · '+sw.role,qty:sw.count,source:model?.source??'estimate',reference:model?.links?.[0]?.url});
    }
  }
  const byPod=new Map(hallEquipment.filter(e=>e.podId).map(e=>[e.podId,e]));
  for(const sw of analysis.network.unplacedSwitches??[]){
    const e=sw.podId?byPod.get(sw.podId):undefined;
    if(!e)continue;
    const model=findCatalogItem(sw.catalogId);
    add({scope:scope(e),kind:'unplaced-switch',model:(model?.name??sw.catalogId)+' · '+sw.role,qty:sw.count,source:model?.source??'estimate',reference:model?.links?.[0]?.url});
  }
  const types=new Map(cableTypes().map(type=>[type.id,type]));
  const tallyLink=(from:EquipmentInstance|undefined,to:EquipmentInstance|undefined,fabric:string,plane:number,tier:string,cableTypeId:string,count:number)=>{
    if(count<=0)return;
    // A cross-hall trunk belongs to its source hall in the BOM, and appears in both halls' boundary review.
    if(from?.hallId!==hallId&&to?.hallId!==hallId)return;
    const fromScope=boundaryScope(from),toScope=boundaryScope(to);
    const key=`${from?.hallId??''}\0${fromScope}\0${to?.hallId??''}\0${toScope}\0${fabric}\0${plane}\0${tier}`;
    const existing=boundaries.get(key);
    if(existing)existing.links+=count;
    else boundaries.set(key,{from:fromScope,to:toScope,fabric,plane,tier,links:count});
    if(from&&from.hallId!==hallId)return;
    const type=types.get(cableTypeId),owner=fromScope===toScope?fromScope:shared;
    const unitId=owner===shared?undefined:scalableUnitMembership(from)?.definition;
    add({scope:owner,kind:'cable',unitId,modelId:cableTypeId,role:tier,fabricKey:fabric,plane,model:type?.name??cableTypeId,qty:count,source:type?.source??'estimate'});
    if(type&&type.transceiverUSD>0)add({scope:owner,kind:'optic',unitId,modelId:type.id,role:tier,fabricKey:fabric,plane,model:type.name,qty:count*2,source:type.source});
  };
  const plan=analysis.network.cablePlan;
  if(plan){
    for(const cable of plan.rows){
      if(cable.state!=='active')continue;
      const from=(cable.fromEndpoint&&byId.get(cable.fromEndpoint.equipmentId))??byTag.get(cable.fromRack);
      const to=(cable.toEndpoint&&byId.get(cable.toEndpoint.equipmentId))??byTag.get(cable.toRack);
      tallyLink(from,to,cable.fabricKey??cable.fabric,cable.plane??1,cable.tier??'',cable.cableTypeId,1);
    }
  }else{
    for(const run of analysis.network.cableRuns){
      const from=byId.get(run.fromId),to=byId.get(run.toId);
      if(!from||!to)continue;
      tallyLink(from,to,fabricKeyOfRun(run),run.plane??1,run.tier??'endpoint-leaf',run.cableTypeId,Math.max(0,Math.ceil(run.count)));
    }
  }
  const length=(points:readonly {x:number;y:number;z:number}[])=>points.slice(1).reduce((n,p,i)=>n+Math.hypot(p.x-points[i].x,p.y-points[i].y,p.z-points[i].z),0);
  for(const tray of project.trays??[])if(tray.hallId===hallId)add({scope:shared,kind:'tray',model:tray.kind+' · '+tray.widthM+' m',qty:length(tray.points),source:'estimate'});
  for(const bus of project.busways??[])if(bus.hallId===hallId){
    add({scope:shared,kind:'busway',model:bus.path+' · '+bus.ampacityA+' A',qty:length(bus.points),source:'estimate'});
    for(const tap of bus.tapoffs)add({scope:scope(byId.get(tap.equipmentId)),kind:'tapoff',model:bus.path,qty:1,source:'estimate'});
  }
  return {rows:[...lines.values()],boundaries:[...boundaries.values()]};
}


/** Compare exact mappings only. Shared references require the same hall type and reference size. */
export function reconcileVendorSuBom(plan:ScalableUnitPlan,rows:SuBomRow[],soleHallType:boolean,selectedScope?:string) {
  const bom=plan.vendorBom;
  if(!bom)return [];
  const hasSelectedUnit=!!selectedScope&&rows.some(row=>row.unitId===plan.id&&row.scope===selectedScope);
  return bom.items.map(item=>{
    const expected=item.scope==='per-su'?item.quantity*(hasSelectedUnit?1:plan.count):item.quantity;
    const match=item.match;
    const comparable=!!match&&(item.scope==='per-su'||soleHallType&&plan.count===bom.unitsInReference);
    const actual=comparable?rows.filter(row=>row.kind===match.kind&&row.modelId===match.modelId&&(!match.role||row.role===match.role)&&
      (!match.fabricKey||row.fabricKey===match.fabricKey)&&(match.plane===undefined||row.plane===match.plane)&&
      (item.scope==='per-su'?row.unitId===plan.id&&(!hasSelectedUnit||row.scope===selectedScope):item.scope==='shared'?row.scope==='shared':true)
    ).reduce((n,row)=>n+row.qty,0):null;
    return {...item,expected,actual};
  });
}
