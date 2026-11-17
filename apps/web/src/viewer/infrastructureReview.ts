import {primAabb,type HallPrims} from '@aidc/core';

const OVERHEAD=new Set(['tray','drop','busway','tapoff','pipe','fitting']);
/** Preserve the planning records alongside merged meshes. This adds no geometry,
 * installed connectivity, hydraulic result, cable count or equipment rating. */
export function infrastructureReview(prims:HallPrims|null){
 if(!prims)return undefined;
 const selected=prims.prims.filter(p=>OVERHEAD.has(p.emitter)&&!(p.emitter==='tapoff'&&p.shape!=='box'));
 return {
  schema:'aidc.infrastructure-review/1',hallId:prims.hallId,units:'m',axes:'hall-z-up',detail:prims.detail,
  basis:'planning-primitives-not-installed-system',
  items:selected.map(p=>({id:p.id,kind:p.emitter,system:p.system??'unassigned',
   ...(p.refId?{sourceId:p.refId}:{}),...(p.tag?{tag:p.tag}:{}),...(p.tier?{tier:p.tier}:{}),
   ...(p.rowId?{rowId:p.rowId}:{}),...(p.podId?{podId:p.podId}:{}),
   a:{...p.a},b:{...p.b},envelope:primAabb(p),meta:{...p.meta}})),
  pipeRuns:structuredClone(prims.pipes?.runs??[]),fittings:structuredClone(prims.pipes?.fittings??[]),
  rackConnections:structuredClone(prims.pipes?.rackConnections??[]),
  limits:{pipeSizing:'planning-estimate',rackManifoldHandoff:'not-verified',cablePopulation:'representative-samples',supportRatings:'not-verified'},
 };
}
