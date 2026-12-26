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

export interface ScalableUnitPlan {
 id:string;hallId:string;name:string;count:number;templateId:string;platformId:string;computeRacks:number;
 services:{storage:{catalogId:string;perUnit:number;shared:number};cpu:{catalogId:string;perUnit:number;shared:number};management:{catalogId:string;perUnit:number;shared:number}};
 cooling:{catalogId:string;unitsPerSU:number|'auto'};
 network:{switchCatalogId:string;topology:Project['network']['scaleOut']['topology']};
 basis:'user-defined';
 vendorBom?:VendorSuBom;
}

export const SU_LIMITS = {
 count: {min: 1, max: 400},
 computeRacks: {min: 1, max: 4000},
 serviceRacks: {min: 0, max: 100},
 cdus: {min: 0, max: 100},
 pods: 400,
} as const;

export function validSuQuantity(value: number, limits: {min: number; max: number}) {
 return Number.isInteger(value) && value >= limits.min && value <= limits.max;
}

export function serviceRackCount(plan: ScalableUnitPlan, role: keyof ScalableUnitPlan['services']) {
 const {perUnit,shared}=plan.services[role];
 return perUnit*plan.count+shared;
}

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
/** A user-defined expansion set. Internal layout blocks and vendor networking units retain their own boundaries. */
export function scalableUnitLayout(project:Project,plan:ScalableUnitPlan){
 return withCatalog(resolveCatalog(project),()=>scalableUnitLayoutInner(project,plan));
}
function scalableUnitLayoutInner(project:Project,plan:ScalableUnitPlan){
 const hall=project.halls.find(h=>h.id===plan.hallId);if(!hall)throw Error('su-hall');
 if(!validSuQuantity(plan.count,SU_LIMITS.count)||!validSuQuantity(plan.computeRacks,SU_LIMITS.computeRacks)
  ||Object.values(plan.services).some(s=>!validSuQuantity(s.perUnit,SU_LIMITS.serviceRacks)||!validSuQuantity(s.shared,SU_LIMITS.serviceRacks)))throw Error('su-count');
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
 const installed=project.equipment.filter(e=>e.hallId===hall.id&&e.meta?.suDefinitionId===plan.id&&typeof e.meta.suInstance==='number');
 const observed=installed.length?{...project,equipment:installed}:project;
 const baseOpts=layoutOptionsFromProject(observed,hall,{templateId:plan.templateId,interHallCoreRacks:0});
 const base=baseOpts.template;
 const referencePlanes=project.network.scaleOut.planes;
 const heliosReference=hasHeliosRackLayout(computeRack)&&project.network.scaleOut.accessPlacement==='reference'&&plan.network.topology==='rail-optimized';
 const networkPodRacks=heliosReference?(referencePlanes===8?14:referencePlanes===2?3:undefined):undefined;
 const standalone=networkPodRacks===3&&plan.computeRacks===1&&plan.count===1;
 if(networkPodRacks&&!standalone&&plan.computeRacks%networkPodRacks!==0)throw Error('su-helios-pod');
 const splitAisles=networkPodRacks===14&&project.network.scaleOut.closWiring?.racksPerLeafGroup===networkPodRacks;
 const blockRacks=standalone?1:splitAisles?networkPodRacks/2:networkPodRacks??podSizing(base).racks;
 const blocks=plan.computeRacks%blockRacks===0?plan.computeRacks/blockRacks:1;
 const template:PodTemplate={...base,endServiceRacks:0,gpuRackCatalogId:plan.platformId,cduCatalogId:plan.cooling.catalogId,scaleOutSwitchCatalogId:plan.network.switchCatalogId,
  accelerators:compatibleAccelerators(plan.templateId,plan.platformId,base.accelerators,{project}),
  storageRackCatalogId:plan.services.storage.catalogId,cpuRackCatalogId:plan.services.cpu.catalogId,mgmtRackCatalogId:plan.services.management.catalogId};
 if(plan.computeRacks%blockRacks!==0||networkPodRacks&&blockRacks!==podSizing(base).racks){
  const racks=networkPodRacks?blockRacks:plan.computeRacks;
  const rows=standalone?1:template.rowsPerPod??2;
  if(rows===2&&racks===1)throw Error('su-row-pair');
  template.rowsPerPod=rows;
  template.racksPerRow=Math.ceil(racks/rows);
  template.shortSecondRow=rows===2&&racks%2===1;
 }
 if(plan.count*blocks>SU_LIMITS.pods)throw Error('su-layout-size');
 const hallCdu=hall.coolingPlacement?.cduPerPod??'auto';
 template.cduRedundancy=hall.coolingPlacement?.cduRedundancy??template.cduRedundancy;
 if(plan.cooling.unitsPerSU!=='auto'){
  if(!validSuQuantity(plan.cooling.unitsPerSU,SU_LIMITS.cdus)||plan.cooling.unitsPerSU%blocks!==0)throw Error('su-cdu-count');
  if(hallCdu!=='auto'&&hallCdu*blocks!==plan.cooling.unitsPerSU)throw Error('su-cdu-conflict');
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
