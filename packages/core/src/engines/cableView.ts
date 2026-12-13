import type {CablePlanRow,CableRun,Project,ProjectAnalysis,Vec3} from '../model/types.ts';
import {getActiveCatalog,resolveCatalog,withCatalog,type CatalogIndex} from '../catalog/registry.ts';
import {cableRunPaths} from '../layout/geometry3d.ts';
import {buildGeneratedCableSchedule,buildSwitchUnits} from './links.ts';
import {resolveCablePlan} from './cabling.ts';
const rowCache=new WeakMap<ProjectAnalysis,{project:Project;catalog:CatalogIndex;rows:CablePlanRow[]}>();
/** Automatic-only analyses do not store cablePlan. Resolve and cache their port rows for view selection too. */
export function cableViewRows(project:Project,analysis:ProjectAnalysis):CablePlanRow[]{
 if(analysis.network.cablePlan)return analysis.network.cablePlan.rows;
 const catalog=resolveCatalog(project);
 const previous=rowCache.get(analysis);if(previous?.project===project&&previous.catalog===catalog)return previous.rows;
 const rows=withCatalog(catalog,()=>resolveCablePlan(project,buildGeneratedCableSchedule(project,analysis),buildSwitchUnits(project,analysis)).rows);
 rowCache.set(analysis,{project,catalog,rows});return rows;
}
export type CableViewMode='all'|'scale-out-optical';
export function isOpticalCable(project:Project,cableTypeId:string):boolean {
 let type=getActiveCatalog().cables.get(cableTypeId);
 for(let i=(project.cableExtensions?.length??0)-1;i>=0;i--)if(project.cableExtensions![i].id===cableTypeId){type=project.cableExtensions![i];break;}
 return !!type&&['mmf','smf','aoc'].includes(type.medium??type.kind);
}
export function cableViewRuns(project:Project,analysis:ProjectAnalysis,mode:CableViewMode,key?:string):CableRun[] {
 if(key){
  const row=cableViewRows(project,analysis).find(r=>r.connectionKey===key);
  if(!row||row.state!=='active')return [];
  return [{id:row.runId??row.connectionKey,fromId:row.fromEndpoint.equipmentId,toId:row.toEndpoint.equipmentId,fabric:row.fabric,fabricKey:row.fabricKey,tier:row.tier,cableTypeId:row.cableTypeId,lengthM:row.lengthM,speedGbps:row.speedGbps,count:1}];
 }
 return analysis.network.cableRuns.filter(r=>mode==='all'||r.fabricKey==='scale-out'&&isOpticalCable(project,r.cableTypeId));
}
/** Use the same planning paths as the 3D renderer; no invented straight-line fallback. Points are site XY / local-floor Z. */
export function cableConnectionView(project:Project,analysis:ProjectAnalysis,row:CablePlanRow) {
 return withCatalog(resolveCatalog(project),()=>{
  const runs=cableViewRuns(project,analysis,'all',row.connectionKey),segments:{kind:'hall'|'site';points:Vec3[]}[]=[],skipped:string[]=[];
  const endpoints=[row.fromEndpoint,row.toEndpoint].map(endpoint=>{const e=project.equipment.find(e=>e.id===endpoint.equipmentId),hall=project.halls.find(h=>h.id===e?.hallId);return {endpoint,e,hall};});
  if(!runs.length)return {segments,skipped:['inactive'],endpoints};
  for(const hall of project.halls.filter(h=>endpoints.some(e=>e.hall?.id===h.id))){
   const geometry=cableRunPaths(hall,project.equipment,runs,project.trays,{allEquipment:project.equipment,trunkSleeves:analysis.network.penetrations,containments:project.containments});
   for(const path of geometry.paths)segments.push({kind:'hall',points:path.points.map(p=>({...p,x:p.x+hall.origin.x,y:p.y+hall.origin.y}))});
   skipped.push(...Object.keys(geometry.skipped));
  }
  if(endpoints[0].hall&&endpoints[1].hall&&endpoints[0].hall.id!==endpoints[1].hall.id){
   const path=analysis.network.interHallPathways?.find(p=>endpoints.every(e=>p.hallIds.includes(e.hall!.id)));
   if(path)segments.push({kind:'site',points:path.points});else skipped.push('site-path-missing');
  }
  return {segments,skipped:[...new Set(skipped)],endpoints};
 });
}
