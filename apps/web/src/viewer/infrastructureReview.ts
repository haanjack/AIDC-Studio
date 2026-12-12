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
  const catalog=resolveCatalog(project);
  const placed=project.equipment.filter(e=>e.hallId===hall.id).flatMap(e=>{
   const item=catalog.items.get(e.catalogId);
   if(!item||item.category==='switch')return [];
   const rect=instanceRect(e,item);
   const z0=e.elevation??0,z1=z0+item.dims.h;
   return [{e,item,hall,rect,z0,z1}];
  });
  // Spatial 2 m grid avoids O(N^2) clearance-vs-equipment checks on large halls.
  const CELL=2;
  const grid=new Map<string,(typeof placed)[number][]>();
  const cellRange=(r:{x:number;y:number;w:number;d:number})=>[
   Math.floor(r.x/CELL),Math.floor((r.x+r.w)/CELL),
   Math.floor(r.y/CELL),Math.floor((r.y+r.d)/CELL),
  ] as const;
  for(const p of placed){
   const [x0,x1,y0,y1]=cellRange(p.rect);
   for(let gx=x0;gx<=x1;gx++)for(let gy=y0;gy<=y1;gy++){
    const k=`${gx},${gy}`;
    let bucket=grid.get(k);
    if(!bucket){bucket=[];grid.set(k,bucket);}
    bucket.push(p);
   }
  }
  const structuralKeepouts=(hall.keepouts??[]).filter(k=>k.kind==='column'||k.kind==='shaft');
  const seen=new Set<string>();
  for(const p of placed)for(const [i,zone] of clearanceZones(p).entries()){
   const low=p.z0,high=p.z1;
   const blockedBy:string[]=[];
   seen.clear();
   const [x0,x1,y0,y1]=cellRange(zone.rect);
   for(let gx=x0;gx<=x1;gx++)for(let gy=y0;gy<=y1;gy++){
    const bucket=grid.get(`${gx},${gy}`);
    if(!bucket)continue;
    for(const o of bucket){
     if(o.e.id===p.e.id||seen.has(o.e.id))continue;
     seen.add(o.e.id);
     if(o.z0<high&&o.z1>low&&rectsOverlap(zone.rect,o.rect,.01))blockedBy.push(o.e.id);
    }
   }
   for(const k of structuralKeepouts)if(rectsOverlap(zone.rect,k.rect,.01))blockedBy.push(k.id);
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
