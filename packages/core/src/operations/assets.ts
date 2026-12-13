import { findCatalogItem } from '../catalog/catalog.ts';
import { resolveCatalog, withCatalog } from '../catalog/registry.ts';
import type { OperationsResult } from './simulation.ts';
import type { OneLineNode, Project, ProjectAnalysis } from '../model/types.ts';
import { facilityConnections } from '../facility/connections.ts';
import { facilityEquipmentAssets } from '../facility/equipment.ts';
import { projectSpaces } from '../facility/spaces.ts';
import { facilityPlacementReview } from '../facility/placements.ts';
export interface OperationsAsset { id:string; name:string; kind:string; refId?:string; spaceId?:string; category?:string; placementId?:string; catalogId?:string }
export interface AssetRelationship { id:string; from:string; to:string; kind:'contains'|'cabled-to'|'feeds'|'represents'|'cools'; count?:number }
export interface OperationsInventory { schema:'aidc.assets/1'; assets:OperationsAsset[]; relationships:AssetRelationship[] }
export const powerNodeAsset=(node:OneLineNode):OperationsAsset=>({id:'power:'+node.id,name:node.label,kind:'power-element',category:node.kind,refId:node.id});
export function operationsInventory(p:Project,a:ProjectAnalysis):OperationsInventory {
 return withCatalog(resolveCatalog(p),()=>operationsInventoryInner(p,a));
}
function operationsInventoryInner(p:Project,a:ProjectAnalysis):OperationsInventory {
 const assets:OperationsAsset[]=[{id:'site:'+p.id,name:p.site.name,kind:'site',refId:p.id}],relationships:AssetRelationship[]=[];
 const assetById=new Map<string,OperationsAsset>([[assets[0].id,assets[0]]]);
 const add=(asset:OperationsAsset,parent?:string)=>{if(assetById.has(asset.id))return;assetById.set(asset.id,asset);assets.push(asset);if(parent)relationships.push({id:JSON.stringify(['contains',parent,asset.id]),from:parent,to:asset.id,kind:'contains'});};
 const spaces=projectSpaces(p);
 const spaceIdByHall=new Map<string,string>();
 for(const s of spaces) {
  if(s.hallId&&!spaceIdByHall.has(s.hallId))spaceIdByHall.set(s.hallId,s.id);
  const building='building:'+s.building,level='level:'+JSON.stringify([s.building,s.level]);
  add({id:building,name:s.building,kind:'building'},'site:'+p.id);add({id:level,name:s.level,kind:'level'},building);
  add({id:'space:'+s.id,name:s.name,kind:s.kind,refId:s.id},level);
 }
 const eqIds=new Set<string>();
 for(const e of p.equipment){
  eqIds.add(e.id);
  const sid=spaceIdByHall.get(e.hallId);
  add({id:'equipment:'+e.id,name:e.tag,kind:e.catalogId,refId:e.id,...(sid?{spaceId:sid}:{})},sid?'space:'+sid:'site:'+p.id);
 }
 for(const node of a.power.oneLine.nodes)add(powerNodeAsset(node),'site:'+p.id);
 for(const asset of facilityEquipmentAssets(p))add(asset,'site:'+p.id);
 for(const e of a.power.oneLine.edges)relationships.push({id:JSON.stringify(['feeds',e.from,e.to]),from:'power:'+e.from,to:'power:'+e.to,kind:'feeds'});
 for(const r of a.network.cableRuns)if(eqIds.has(r.fromId)&&eqIds.has(r.toId))relationships.push({id:'cable:'+r.id,from:'equipment:'+r.fromId,to:'equipment:'+r.toId,kind:'cabled-to',count:r.count});
 const inventory:OperationsInventory={schema:'aidc.assets/1',assets,relationships};
 const placedParents=new Map<string,string>();
 for(const {placement,problems} of facilityPlacementReview(p,inventory))if(!problems.length){
  const asset=assetById.get(placement.assetId)!;asset.spaceId=placement.spaceId;asset.placementId=placement.id;
  placedParents.set(asset.id,'space:'+placement.spaceId);
 }
 if(placedParents.size){
  let write=0;
  for(let read=0;read<relationships.length;read++){
   const rel=relationships[read];
   if(rel.kind==='contains'&&placedParents.has(rel.to))continue;
   relationships[write++]=rel;
  }
  relationships.length=write;
  for(const [assetId,parent] of placedParents)relationships.push({id:JSON.stringify(['contains',parent,assetId]),from:parent,to:assetId,kind:'contains'});
 }
 const connections=facilityConnections(p,a.power.oneLine.nodes);
 const chwPlants=connections.filter(entry=>entry.connection?.kind==='chw');
 const cduEquipment=p.equipment.filter(e=>findCatalogItem(e.catalogId)?.category==='cdu');
 const airEquipment=p.equipment.filter(e=>{const cat=findCatalogItem(e.catalogId)?.category;return cat==='crah'||cat==='fan-wall';});
 for(const {connection} of connections){
  if(!connection||!assetById.get(connection.assetId)?.placementId)continue;
  if(connection.kind==='power'){
   relationships.push({id:'bound:'+connection.assetId,from:connection.assetId,to:'power:'+connection.nodeId,kind:'represents'});
   continue;
  }
  if(connection.kind==='fws'||connection.kind==='chw'){
   for(const equipment of connection.kind==='fws'?cduEquipment:airEquipment){
    relationships.push({id:'water:'+connection.assetId+':'+equipment.id,from:connection.assetId,to:'equipment:'+equipment.id,kind:'cools'});
   }
  }else for(const plant of chwPlants){
   relationships.push({id:'condenser:'+connection.assetId+':'+plant.assetId,from:connection.assetId,to:plant.assetId,kind:'cools'});
  }
 }
 return inventory;
}
export const OBSERVATION_UNITS={powerKW:'kW',temperatureC:'°C',socPct:'%',memoryUsedGB:'GB',memoryUtilizationPct:'%',rxGbps:'Gb/s',txGbps:'Gb/s'} as const;
export type ObservationMetric=keyof typeof OBSERVATION_UNITS;
export interface InfrastructureObservation { id:string; assetId:string; metric:ObservationMetric; value:number; unit:string; observedAt:string; source:string; dataKind?:'unspecified'|'synthetic' }
export interface StoredObservation extends InfrastructureObservation { receivedAt:string; provenance:'imported'; dataKind:'unspecified'|'synthetic' }
export interface ObservationHistoryQuery { assetId:string;metric:ObservationMetric;from:string;to:string;limit?:number;dataKind?:'unspecified'|'synthetic' }
export interface ObservationHistory { observations:StoredObservation[];truncated:boolean }
export function validateObservationHistory(value:unknown):Required<ObservationHistoryQuery> {
 const q=value as ObservationHistoryQuery;
 const time=(v:unknown)=>typeof v==='string'&&/^\d{4}-\d\d-\d\dT.*(?:Z|[+-]\d\d:\d\d)$/.test(v)&&Number.isFinite(Date.parse(v));
 if(!q||typeof q.assetId!=='string'||!q.assetId||q.assetId.length>512||!Object.hasOwn(OBSERVATION_UNITS,q.metric)||!time(q.from)||!time(q.to)||Date.parse(q.from)>Date.parse(q.to)||Date.parse(q.to)-Date.parse(q.from)>366*86400000)throw new Error('observation-history');
 const limit=q.limit===undefined?500:Number(q.limit);if(!Number.isInteger(limit)||limit<1||limit>2000)throw new Error('observation-history-limit');
 if(q.dataKind!==undefined&&!['synthetic','unspecified'].includes(q.dataKind))throw new Error('observation-history-kind');
 return {assetId:q.assetId,metric:q.metric,from:new Date(q.from).toISOString(),to:new Date(q.to).toISOString(),limit,dataKind:q.dataKind??'unspecified'};
}
export function validateObservations(value:unknown,inventory:OperationsInventory):InfrastructureObservation[] {
 if(!Array.isArray(value)||value.length>5000)throw new Error('operations-observations');
 const assetIds=new Set(inventory.assets.map(a=>a.id)),ids=new Set<string>();
 return value.map(raw=>{
  const o=raw as InfrastructureObservation;
  if(!o||typeof o.id!=='string'||!o.id||o.id.length>160||ids.has(o.id)||!assetIds.has(o.assetId)||!Object.hasOwn(OBSERVATION_UNITS,o.metric)||o.unit!==OBSERVATION_UNITS[o.metric]||!Number.isFinite(o.value)||typeof o.observedAt!=='string'||!/^\d{4}-\d\d-\d\dT.*(?:Z|[+-]\d\d:\d\d)$/.test(o.observedAt)||!Number.isFinite(Date.parse(o.observedAt))||typeof o.source!=='string'||!o.source.trim()||o.source.length>200||(o.metric.endsWith('Pct')&&(o.value<0||o.value>100))||(o.metric!=='temperatureC'&&o.value<0)||(o.dataKind!==undefined&&!['synthetic','unspecified'].includes(o.dataKind)))throw new Error('operations-observation');
  ids.add(o.id);return {id:o.id,assetId:o.assetId,metric:o.metric,value:o.value,unit:o.unit,observedAt:new Date(o.observedAt).toISOString(),source:o.source,dataKind:o.dataKind??'unspecified'};
 });
}

export interface OperationsRun { id:string;projectId:string;revisionHash:string;inputHash:string;createdAt:string;project:Project;result:OperationsResult }
export interface OperationsRunSummary { id:string; revisionHash:string; inputHash:string; createdAt:string; name:string; solverVersion:string; provenance:'simulated'; summary:OperationsResult['summary'] }
