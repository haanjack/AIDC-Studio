import {validateVendorSuBom,type VendorSuBom} from './vendorSuBom.ts';
import type {Project} from '../model/types.ts';
import {scaleOutForSwitch} from '../model/referenceWiring.ts';
import {findCatalogItem} from '../catalog/catalog.ts';
import {resolveCatalog,withCatalog} from '../catalog/registry.ts';
import {layoutOptionsFromProject} from '../layout/fit.ts';
import {compatibleAccelerators,resolveLayoutTemplate} from '../layout/templates/index.ts';
import {podSizing,type PodTemplate} from '../layout/generate.ts';
import {hasHeliosRackLayout,rackSlotMap} from '../layout/rackContents.ts';
import {rackDeviceDepthIssues,rackMountingFrame} from '../layout/rackDevices.ts';
import { heliosCduSlots, heliosCoolingModels } from '../layout/samples/heliosCooling.ts';
import { serviceRackCount, suShape } from './suHarness.ts';

export interface ScalableUnitPlan {
 id:string;hallId:string;name:string;count:number;templateId:string;platformId:string;computeRacks:number;
 services:{storage:{catalogId:string;perUnit:number;shared:number};cpu:{catalogId:string;perUnit:number;shared:number};management:{catalogId:string;perUnit:number;shared:number}};
 cooling:{catalogId:string;unitsPerSU:number|'auto'};
 network:{switchCatalogId:string;topology:Project['network']['scaleOut']['topology']};
 basis:'user-defined';
 vendorBom?:VendorSuBom;
}

export { SU_LIMITS, validSuQuantity, serviceRackCount } from './suHarness.ts';

export function scalableUnitFabric(project:Project,plan:ScalableUnitPlan):Project['network']['scaleOut'] {
 return withCatalog(resolveCatalog(project),()=>{
  const current=project.network.scaleOut;
  const fabric=scaleOutForSwitch(current,findCatalogItem(current.switchCatalogId),findCatalogItem(plan.network.switchCatalogId)!);
  return {...fabric,...plan.network,spinePlacement:'distributed',separateRoom:false};
 });
}
export function scalableUnitDraft(project:Project,hallId:string):ScalableUnitPlan {
 return withCatalog(resolveCatalog(project),()=>{
  const saved=project.scalableUnits?.find(s=>s.hallId===hallId);if(saved)return structuredClone(saved);
  const hall=project.halls.find(h=>h.id===hallId)!;const o=layoutOptionsFromProject(project,hall),t=o.template;
  const racksPerBlock=podSizing(t).racks;
  const splitAisles=racksPerBlock===7&&o.pods>0&&o.pods%2===0&&project.network.scaleOut.closWiring?.racksPerLeafGroup===14
   &&hasHeliosRackLayout(findCatalogItem(t.gpuRackCatalogId)!);
  const blocks=splitAisles?2:1;
  const count=Math.max(1,Math.floor(Math.max(1,o.pods)/blocks));
  const service=(category:string,fallback:string)=>{const eq=project.equipment.filter(e=>e.hallId===hallId&&findCatalogItem(e.catalogId)?.category===category),local=eq.filter(e=>!e.meta?.sharedService&&!e.podId?.startsWith('pod-services'));const perUnit=Math.floor(local.length/count);return {catalogId:eq[0]?.catalogId??fallback,perUnit,shared:eq.length-perUnit*count};};
  return {id:`su-${hallId}`,hallId,name:'SU 1',count,templateId:o.templateId??'custom',platformId:t.gpuRackCatalogId,computeRacks:racksPerBlock*blocks,basis:'user-defined',
   services:{storage:service('storage-rack',t.storageRackCatalogId??'storage-rack-afa'),cpu:service('cpu-rack',t.cpuRackCatalogId??'cpu-rack-2s-20'),management:service('mgmt-rack',t.mgmtRackCatalogId??'mgmt-rack-42u')},
   cooling:{catalogId:project.cooling.cduCatalogId,unitsPerSU:'auto'},network:{switchCatalogId:project.network.scaleOut.switchCatalogId,topology:project.network.scaleOut.topology}};
 });
}
// Publish only the numeric rules needed for a quantity preview. The original
// template, project, and catalog are never sent to the MCP client.
export function suPreviewRules(project:Project,plan:ScalableUnitPlan){
 return withCatalog(resolveCatalog(project),()=>unitContext(project,plan).rules);
}
function unitContext(project:Project,plan:ScalableUnitPlan){
 const hall=project.halls.find(h=>h.id===plan.hallId)!;
 const installed=project.equipment.filter(e=>e.hallId===hall.id&&e.meta?.suDefinitionId===plan.id&&typeof e.meta.suInstance==='number');
 const observed=installed.length?{...project,equipment:installed}:project;
 const baseOpts=layoutOptionsFromProject(observed,hall,{templateId:plan.templateId,interHallCoreRacks:0});
 const base=baseOpts.template;
 const referencePlanes=project.network.scaleOut.planes;
 const heliosReference=hasHeliosRackLayout(findCatalogItem(plan.platformId)!)&&project.network.scaleOut.accessPlacement==='reference'&&plan.network.topology==='rail-optimized';
 const networkPodRacks=heliosReference?(referencePlanes===8?14:referencePlanes===2?3:undefined):undefined;
 const splitAisles=networkPodRacks===14&&project.network.scaleOut.closWiring?.racksPerLeafGroup===networkPodRacks;
 return {base,baseOpts,rules:{networkPodRacks,splitAisles,baseRacks:podSizing(base).racks,
   rowsPerPod:base.rowsPerPod??2,hallCdu:hall.coolingPlacement?.cduPerPod??'auto'}};
}
/** A user-defined expansion set. Internal layout blocks and vendor networking units retain their own boundaries. */
export function scalableUnitLayout(project:Project,plan:ScalableUnitPlan){
 return withCatalog(resolveCatalog(project),()=>scalableUnitLayoutInner(project,plan));
}
function scalableUnitLayoutInner(project:Project,plan:ScalableUnitPlan){
 const hall=project.halls.find(h=>h.id===plan.hallId);if(!hall)throw Error('su-hall');
 const computeRack=findCatalogItem(plan.platformId);
 if(computeRack?.category!=='gpu-rack'||findCatalogItem(plan.cooling.catalogId)?.category!=='cdu'||findCatalogItem(plan.network.switchCatalogId)?.category!=='switch')throw Error('su-catalog');
 for(const [role,service] of Object.entries(plan.services))if(findCatalogItem(service.catalogId)?.category!==({storage:'storage-rack',cpu:'cpu-rack',management:'mgmt-rack'}[role]))throw Error('su-service');
 const racks=[computeRack,...Object.values(plan.services).filter(service=>service.shared+service.perUnit>0).map(service=>findCatalogItem(service.catalogId)!)];
 for(const rack of racks){
  const map=rackSlotMap(rack,undefined,findCatalogItem);
  if(map.rejected?.length||!rackMountingFrame(rack,map).fitsHeight||rackDeviceDepthIssues(rack,map,findCatalogItem).length)throw Error('su-rack-fit');
 }
 const definition=resolveLayoutTemplate(plan.templateId,{project});
 if(!definition||definition.referenceUnit&&!definition.referenceUnit.platformIds.includes(plan.platformId))throw Error('su-template');
 if(!['rail-optimized','fat-tree','leaf-spine'].includes(plan.network.topology))throw Error('su-network');
 const {base, baseOpts, rules}=unitContext(project,plan);
 const {blocks, rowOverride}=suShape(plan,plan.cooling.unitsPerSU,rules);
 const {networkPodRacks,hallCdu}=rules;
 const template:PodTemplate={...base,endServiceRacks:0,gpuRackCatalogId:plan.platformId,cduCatalogId:plan.cooling.catalogId,scaleOutSwitchCatalogId:plan.network.switchCatalogId,
  accelerators:compatibleAccelerators(plan.templateId,plan.platformId,base.accelerators,{project}),
  storageRackCatalogId:plan.services.storage.catalogId,cpuRackCatalogId:plan.services.cpu.catalogId,mgmtRackCatalogId:plan.services.management.catalogId};
 if(rowOverride) Object.assign(template,rowOverride);
 template.cduRedundancy=hall.coolingPlacement?.cduRedundancy??template.cduRedundancy;
 if(plan.cooling.unitsPerSU!=='auto'){
  template.cdusPerPod=plan.cooling.unitsPerSU/blocks;template.cdusExact=true;
 }else{template.cdusPerPod=hallCdu;template.cdusExact=hallCdu!=='auto';}
 const suScaleOut=scalableUnitFabric(project,plan);
 const sizingFabrics=baseOpts.fabrics?{...baseOpts.fabrics,scaleOut:{...baseOpts.fabrics.scaleOut,topology:suScaleOut.topology,planes:suScaleOut.planes??1,planesPerNic:suScaleOut.planesPerNic,closWiring:suScaleOut.closWiring,accessPlacement:suScaleOut.accessPlacement,spineSwitchCatalogId:suScaleOut.spineSwitchCatalogId}}:undefined;
 const n=podSizing(template,sizingFabrics);
 const models=heliosCoolingModels(project,hall,template);
 // Cooling zones can span SU boundaries. Estimate full adjacent groups here.
 // The final grid may have smaller groups at the edge, each with its own spare.
 const podsPerZone=n.racks<=3?4:n.racks===7?2:1;
 const cdusFor=(pods:number)=>{
  if(!models)return n.cdus*pods;
  const remainder=pods%podsPerZone;
  const slots=(size:number)=>heliosCduSlots(project,models.rack,models.cdu,n.racks*size);
  return Math.floor(pods/podsPerZone)*slots(podsPerZone)+(remainder?slots(remainder):0);
 };
 return {template,pods:plan.count*blocks,blocksPerUnit:blocks,networkPodRacks,cdusPerUnit:cdusFor(blocks),totalCdus:cdusFor(plan.count*blocks),
  liquidKWPerUnit:n.liquidKW*blocks,networkRacksPerUnit:n.netRacks*blocks,scaleOutTopology:plan.network.topology,
  services:{spineRacks:'auto' as const,storageRacks:serviceRackCount(plan,'storage'),cpuRacks:serviceRackCount(plan,'cpu'),mgmtRacks:serviceRackCount(plan,'management')}};
}
export function saveScalableUnit(project:Project,plan:ScalableUnitPlan){
 scalableUnitLayout(project,plan);
 if(!plan.name.trim()||project.scalableUnits?.some(other=>other.hallId===plan.hallId&&other.id!==plan.id&&other.name.trim()===plan.name.trim()))throw Error('su-name');
 const saved=structuredClone(plan);
 if(saved.vendorBom)saved.vendorBom=validateVendorSuBom(saved.vendorBom);
 const existing=project.scalableUnits??[];
 if(existing.some(unit=>unit.id===saved.id&&unit.hallId!==saved.hallId))throw Error('su-hall');
 project.scalableUnits=existing.some(unit=>unit.id===saved.id)
  ? existing.map(unit=>unit.id===saved.id?saved:unit)
  : [...existing,saved];
}
/** Only attach memberships when the applied inventory still matches the saved expansion plan. */
export function tagScalableUnits(project:Project,hallId:string){
 const plans=project.scalableUnits?.filter(p=>p.hallId===hallId)??[];
 if(plans.length!==1)return;
 const [plan]=plans;
 let layout:ReturnType<typeof scalableUnitLayout>;
 try {
  layout=scalableUnitLayout(project,plan);
 } catch(error) {
  if(error instanceof Error&&error.message.startsWith('su-'))return;
  throw error;
 }
 const racks=project.equipment.filter(e=>e.hallId===hallId&&e.catalogId===plan.platformId),pods=[...new Set(racks.map(e=>e.podId).filter((id):id is string=>!!id))].sort((a,b)=>a.localeCompare(b,undefined,{numeric:true}));
 if(racks.length!==plan.count*plan.computeRacks||pods.length!==layout.pods)return;
 const instanceByPod=new Map(pods.map((id,i)=>[id,1+Math.floor(i/layout.blocksPerUnit)]));
 for(const e of project.equipment.filter(e=>e.hallId===hallId)){
  const shared=e.meta?.sharedService||e.networkRole==='scale-out-spine'||e.networkRole==='scale-out-core';
  if(!shared&&e.podId&&instanceByPod.has(e.podId))e.meta={...e.meta,suDefinitionId:plan.id,suInstance:instanceByPod.get(e.podId)!};
 }
 for(const service of Object.values(plan.services))project.equipment.filter(e=>e.hallId===hallId&&e.catalogId===service.catalogId&&e.meta?.sharedService).sort((a,b)=>a.id.localeCompare(b.id)).forEach((e,i)=>{
  const meta:Record<string,unknown>={...e.meta,suDefinitionId:plan.id};
  if(i<service.perUnit*plan.count){meta.suInstance=1+Math.floor(i/service.perUnit);delete meta.suShared;}
  else{meta.suShared=true;delete meta.suInstance;}
  e.meta=meta as typeof e.meta;
 });
}
