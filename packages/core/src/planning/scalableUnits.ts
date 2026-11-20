import {validateVendorSuBom,type VendorSuBom} from './vendorSuBom.ts';
import type {Project} from '../model/types.ts';
import {findCatalogItem} from '../catalog/catalog.ts';
import {layoutOptionsFromProject} from '../layout/fit.ts';
import {compatibleAccelerators,resolveLayoutTemplate} from '../layout/templates/index.ts';
import {podSizing,type PodTemplate} from '../layout/generate.ts';

export interface ScalableUnitPlan {
 id:string;hallId:string;name:string;count:number;templateId:string;platformId:string;computeRacks:number;
 services:{storage:{catalogId:string;perUnit:number;shared:number};cpu:{catalogId:string;perUnit:number;shared:number};management:{catalogId:string;perUnit:number;shared:number}};
 cooling:{catalogId:string;unitsPerSU:number|'auto'};
 network:{switchCatalogId:string;topology:Project['network']['scaleOut']['topology']};
 basis:'user-defined';
 vendorBom?:VendorSuBom;
}

export function scalableUnitFabric(project:Project,plan:ScalableUnitPlan):Project['network']['scaleOut'] {
 const current=project.network.scaleOut;
 const fabric=findCatalogItem(plan.network.switchCatalogId)!.switch!.fabric;
 return {...current,...(current.switchCatalogId===plan.network.switchCatalogId?{}:{spineSwitchCatalogId:undefined,planes:undefined,planesPerNic:undefined}),
  ...plan.network,fabric,spinePlacement:'distributed',separateRoom:false};
}
export function scalableUnitDraft(project:Project,hallId:string):ScalableUnitPlan {
 const saved=project.scalableUnits?.find(s=>s.hallId===hallId);if(saved)return structuredClone(saved);
 const hall=project.halls.find(h=>h.id===hallId)!;const o=layoutOptionsFromProject(project,hall),t=o.template;
 const service=(category:string,fallback:string)=>{const eq=project.equipment.filter(e=>e.hallId===hallId&&findCatalogItem(e.catalogId)?.category===category),local=eq.filter(e=>!e.meta?.sharedService&&!e.podId?.startsWith('pod-services'));const count=Math.max(1,o.pods),perUnit=Math.floor(local.length/count);return {catalogId:eq[0]?.catalogId??fallback,perUnit,shared:eq.length-perUnit*count};};
 return {id:`su-${hallId}`,hallId,name:'SU 1',count:Math.max(1,o.pods),templateId:o.templateId??'custom',platformId:t.gpuRackCatalogId,computeRacks:podSizing(t).racks,basis:'user-defined',
  services:{storage:service('storage-rack',t.storageRackCatalogId??'storage-rack-afa'),cpu:service('cpu-rack',t.cpuRackCatalogId??'cpu-rack-2s-20'),management:service('mgmt-rack',t.mgmtRackCatalogId??'mgmt-rack-42u')},
  cooling:{catalogId:project.cooling.cduCatalogId,unitsPerSU:'auto'},network:{switchCatalogId:project.network.scaleOut.switchCatalogId,topology:project.network.scaleOut.topology}};
}
/** A user-defined expansion set. Internal layout blocks and vendor networking units retain their own boundaries. */
export function scalableUnitLayout(project:Project,plan:ScalableUnitPlan){
 const hall=project.halls.find(h=>h.id===plan.hallId);if(!hall)throw Error('su-hall');
 const integers=[plan.count,plan.computeRacks,...Object.values(plan.services).flatMap(s=>[s.perUnit,s.shared])];
 if(integers.some(n=>!Number.isInteger(n)||n<0)||plan.count<1||plan.count>400||plan.computeRacks<1)throw Error('su-count');
 if(findCatalogItem(plan.platformId)?.category!=='gpu-rack'||findCatalogItem(plan.cooling.catalogId)?.category!=='cdu'||findCatalogItem(plan.network.switchCatalogId)?.category!=='switch')throw Error('su-catalog');
 for(const [role,service] of Object.entries(plan.services))if(findCatalogItem(service.catalogId)?.category!==({storage:'storage-rack',cpu:'cpu-rack',management:'mgmt-rack'}[role]))throw Error('su-service');
 if(!resolveLayoutTemplate(plan.templateId,{project}))throw Error('su-template');
 if(!['rail-optimized','fat-tree','leaf-spine'].includes(plan.network.topology))throw Error('su-network');
 const installed=project.equipment.filter(e=>e.hallId===hall.id&&e.meta?.suDefinitionId===plan.id&&typeof e.meta.suInstance==='number');
 const observed=installed.length?{...project,equipment:installed}:project;
 const base=layoutOptionsFromProject(observed,hall,{templateId:plan.templateId,interHallCoreRacks:0}).template;
 const blockRacks=podSizing(base).racks;
 let blocks=plan.computeRacks%blockRacks===0?plan.computeRacks/blockRacks:1;
 const template:PodTemplate={...base,endServiceRacks:0,gpuRackCatalogId:plan.platformId,cduCatalogId:plan.cooling.catalogId,scaleOutSwitchCatalogId:plan.network.switchCatalogId,
  accelerators:compatibleAccelerators(plan.templateId,plan.platformId,base.accelerators,{project}),
  storageRackCatalogId:plan.services.storage.catalogId,cpuRackCatalogId:plan.services.cpu.catalogId,mgmtRackCatalogId:plan.services.management.catalogId};
 if(plan.computeRacks%blockRacks!==0){
  const rows=template.rowsPerPod??2;
  if(rows===2&&plan.computeRacks===1)throw Error('su-row-pair');
  template.racksPerRow=Math.ceil(plan.computeRacks/rows);
  template.shortSecondRow=rows===2&&plan.computeRacks%2===1;
 }
 if(plan.count*blocks>400)throw Error('su-layout-size');
 if(plan.cooling.unitsPerSU!=='auto'){
  if(!Number.isInteger(plan.cooling.unitsPerSU)||plan.cooling.unitsPerSU<0||plan.cooling.unitsPerSU%blocks!==0)throw Error('su-cdu-count');
  template.cdusPerPod=plan.cooling.unitsPerSU/blocks;template.cdusExact=true;
 }else{template.cdusPerPod='auto';template.cdusExact=false;}
 const n=podSizing(template),total=(key:keyof ScalableUnitPlan['services'])=>plan.services[key].perUnit*plan.count+plan.services[key].shared;
 return {template,pods:plan.count*blocks,blocksPerUnit:blocks,cdusPerUnit:n.cdus*blocks,networkRacksPerUnit:n.netRacks*blocks,scaleOutTopology:plan.network.topology,
  services:{spineRacks:'auto' as const,storageRacks:total('storage'),cpuRacks:total('cpu'),mgmtRacks:total('management')}};
}
export function saveScalableUnit(project:Project,plan:ScalableUnitPlan){
 scalableUnitLayout(project,plan);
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
 const layout=scalableUnitLayout(project,plan),racks=project.equipment.filter(e=>e.hallId===hallId&&e.catalogId===plan.platformId),pods=[...new Set(racks.map(e=>e.podId).filter((id):id is string=>!!id))].sort((a,b)=>a.localeCompare(b,undefined,{numeric:true}));
 if(racks.length!==plan.count*plan.computeRacks||pods.length!==layout.pods)return;
 const instanceByPod=new Map(pods.map((id,i)=>[id,1+Math.floor(i/layout.blocksPerUnit)]));
 for(const e of project.equipment.filter(e=>e.hallId===hallId)){
  const shared=e.meta?.sharedService||e.networkRole==='scale-out-spine'||e.networkRole==='scale-out-core';
  if(!shared&&e.podId&&instanceByPod.has(e.podId))e.meta={...e.meta,suDefinitionId:plan.id,suInstance:instanceByPod.get(e.podId)!};
 }
 for(const service of Object.values(plan.services))project.equipment.filter(e=>e.hallId===hallId&&e.catalogId===service.catalogId&&e.meta?.sharedService).sort((a,b)=>a.id.localeCompare(b.id)).forEach((e,i)=>{e.meta={...e.meta,suDefinitionId:plan.id,...(i<service.perUnit*plan.count?{suInstance:1+Math.floor(i/service.perUnit)}:{suShared:true})};});
}
