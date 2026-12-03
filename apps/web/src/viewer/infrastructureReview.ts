import {primAabb,clearanceZones,resolveCatalog,instanceRect,rectsOverlap,type HallPrims,type Project,type Vec3} from '@aidc/core';

interface InfrastructureItem {
 id:string;kind:string;system:string;sourceId?:string;tag?:string;tier?:string;rowId?:string;podId?:string;
 a:Vec3;b:Vec3;envelope:{min:Vec3;max:Vec3};meta:Record<string,string|number|boolean>;
}

const OVERHEAD=new Set(['tray','drop','busway','tapoff','pipe','fitting']);
/** Preserve the planning records alongside merged meshes. This adds no geometry,
 * installed connectivity, hydraulic result, cable count or equipment rating. */
export function infrastructureReview(prims:HallPrims|null,project?:Project){
 if(!prims)return undefined;
 const selected=prims.prims.filter(p=>OVERHEAD.has(p.emitter)&&!(p.emitter==='tapoff'&&p.shape!=='box'));
 const items:InfrastructureItem[]=selected.map(p=>({id:p.id,kind:p.emitter,system:p.system??'unassigned',
   ...(p.refId?{sourceId:p.refId}:{}),...(p.tag?{tag:p.tag}:{}),...(p.tier?{tier:p.tier}:{}),
   ...(p.rowId?{rowId:p.rowId}:{}),...(p.podId?{podId:p.podId}:{}),
   a:{...p.a},b:{...p.b},envelope:primAabb(p),meta:{...p.meta}}));
 const hall=project?.halls.find(h=>h.id===prims.hallId);
 const rackConnections=prims.pipes?.rackConnections??[];
 const cooledRackIds=new Set([
  ...rackConnections.map(connection=>connection.equipmentId),
  ...(prims.pipes?.runs??[]).flatMap(run=>run.medium==='hose'&&run.equipmentId?[run.equipmentId]:[]),
 ]);
 const coolingUnits=new Map<string,{id:string;label:string;rackIds:string[]}>();
 if(project&&hall){
  const unitPlans=new Map(project.scalableUnits?.filter(plan=>plan.hallId===hall.id).map(plan=>[plan.id,plan]));
  for(const rack of project.equipment){
   if(rack.hallId!==hall.id||!cooledRackIds.has(rack.id))continue;
   const definition=unitPlans.get(String(rack.meta?.suDefinitionId??''));
   const instance=rack.meta?.suInstance;
   const tag=rack.tag?.match(/^(.*?)SU\d+(?=-)/)?.[0];
   const explicit=definition&&typeof instance==='number'&&Number.isInteger(instance)&&instance>0;
   const unit=explicit?{id:`instance:${definition.id}:${instance}`,label:`${definition.name||'SU'} · ${instance}`}
    : rack.podId&&tag?{id:`layout:${rack.podId}`,label:tag}:undefined;
   if(!unit)continue;
   const group=coolingUnits.get(unit.id)??{...unit,rackIds:[]};
   group.rackIds.push(rack.id);
   coolingUnits.set(unit.id,group);
  }
  const catalog=resolveCatalog(project),placed=project.equipment.filter(e=>e.hallId===hall.id).flatMap(e=>{const item=catalog.items.get(e.catalogId);return item&&item.category!=='switch'?[{e,item,hall}]:[];});
  for(const p of placed)for(const [i,zone] of clearanceZones(p).entries()){
   const low=p.e.elevation??0,high=low+p.item.dims.h;
   const blockedBy=placed.filter(o=>o.e.id!==p.e.id&&(o.e.elevation??0)<high&&(o.e.elevation??0)+o.item.dims.h>low&&rectsOverlap(zone.rect,instanceRect(o.e,o.item),.01)).map(o=>o.e.id);
   for(const k of hall.keepouts??[])if(['column','shaft'].includes(k.kind)&&rectsOverlap(zone.rect,k.rect,.01))blockedBy.push(k.id);
   if(zone.rect.x<0||zone.rect.y<0||zone.rect.x+zone.rect.w>hall.width||zone.rect.y+zone.rect.d>hall.depth)blockedBy.push('hall-boundary');
   const a={x:zone.rect.x,y:zone.rect.y,z:low},b={x:a.x+zone.rect.w,y:a.y+zone.rect.d,z:high};
   items.push({id:`service:${p.e.id}:${zone.zone}:${i}`,kind:'service',system:'maintenance',sourceId:p.e.id,tag:p.e.tag??p.e.id,a,b,envelope:{min:{...a},max:{...b}},
    meta:{kind:zone.zone,equipmentId:p.e.id,source:'catalog-planning-clearance',status:blockedBy.length?'obstructed':'no-footprint-obstruction',blockedBy:blockedBy.join(', '),clearance:'planning-volume-not-vendor-service-sweep'}});
  }
 }
 return {
  schema:'aidc.infrastructure-review/1',hallId:prims.hallId,units:'m',axes:'hall-z-up',detail:prims.detail,
  basis:'planning-primitives-not-installed-system',
  items,
  pipeRuns:structuredClone(prims.pipes?.runs??[]),fittings:structuredClone(prims.pipes?.fittings??[]),
  rackConnections:structuredClone(rackConnections),
  coolingUnits:[...coolingUnits.values()],
  limits:{pipeSizing:'planning-estimate',rackManifoldHandoff:'not-verified',cablePopulation:'representative-samples',supportRatings:'not-verified'},
 };
}
