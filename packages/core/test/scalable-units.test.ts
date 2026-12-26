import { heliosCapacityFixture } from './fixtures/heliosCapacity.ts';
import {expect,it} from 'vitest';
import {analyzeProject,buildMixedScalableUnitHall,type VendorSuBom,buildSwitchUnits,createGpuExampleProject,DGX_B300_PUBLIC_ONE_SU,scalableUnitDraft,scalableUnitLayout,saveScalableUnit,autoSizeHall,tagScalableUnits,findCatalogItem,duplicateHall,removeHall,unregisteredPlatforms} from '../src/index.ts';
it('sizes a scheduled fabric in whole rail groups and installs its dedicated spine after an SU handoff',()=>{
 const p=createGpuExampleProject('mi355x',512),hall=p.halls[0];
 const plan={...scalableUnitDraft(p,hall.id),count:2};
 plan.network.switchCatalogId='drivenets-5300r';
 const layout=scalableUnitLayout(p,plan);
 saveScalableUnit(p,plan);
 expect(p.network.scaleOut.fabric).toBe('roce-generic-400');
 const result=autoSizeHall(p,hall.id,{...layout,templateId:plan.templateId,crahCatalogId:p.cooling.crahCatalogId,
  marginM:1,podsPerWave:2,autoSize:true,rightSize:true,crahStrategy:'perimeter',crahWalls:'auto',servicesZone:'row-ends',
  grid:{auto:false,orientation:'x',columns:2}});
 expect(result.ok).toBe(true);
 expect(p.network.scaleOut.fabric).toBe('drivenets-fse');
 const a=analyzeProject(p);
 const units=buildSwitchUnits(p,a).filter(u=>u.fabricKey==='scale-out');
 expect(a.network.unconnectedLinks).toBe(0);
 expect(units.filter(u=>u.role==='spine'&&u.catalogId==='drivenets-9300f')).toHaveLength(5);
 for(let rail=0;rail<8;rail++){
  expect(units.filter(u=>u.role==='leaf'&&u.catalogId==='drivenets-5300r'&&u.rail===rail)).toHaveLength(4);
 }
});
it('restores the installed MI355X rack count instead of using a different template default',()=>{
 const p=createGpuExampleProject('mi355x',2048),s=scalableUnitDraft(p,p.halls[0].id),layout=scalableUnitLayout(p,s);
 expect(s).toMatchObject({platformId:'amd-mi355x-dlc-8x',computeRacks:16,count:2});
 expect(s.computeRacks*findCatalogItem(s.platformId)!.compute!.nodesPerRack!).toBe(128);
 expect(layout.template.racksPerRow).toBe(8);expect(layout.pods).toBe(2);
});
it('saves an SU definition without installing equipment, and applies per-unit and shared service quantities',()=>{
 const p=createGpuExampleProject('mi355x',2048),before=JSON.stringify(p.equipment),s=scalableUnitDraft(p,p.halls[0].id);s.services.storage.perUnit=1;s.services.storage.shared=1;
 saveScalableUnit(p,s);expect(JSON.stringify(p.equipment)).toBe(before);expect(scalableUnitLayout(p,s).services.storageRacks).toBe(3);
 const layout=scalableUnitLayout(p,s),result=autoSizeHall(p,p.halls[0].id,{templateId:s.templateId,template:layout.template,pods:layout.pods,services:layout.services,crahCatalogId:p.cooling.crahCatalogId,marginM:1,podsPerWave:2,autoSize:true,rightSize:true,crahStrategy:'perimeter',crahWalls:'auto',servicesZone:'row-ends',grid:{auto:true,orientation:'x',columns:1}});
 expect(result.ok).toBe(true);tagScalableUnits(p,p.halls[0].id);expect(p.equipment.filter(e=>findCatalogItem(e.catalogId)?.category==='storage-rack')).toHaveLength(3);
 const gpus=p.equipment.filter(e=>e.catalogId===s.platformId);expect(new Set(gpus.map(e=>e.meta?.suInstance)).size).toBe(2);expect(gpus.every(e=>e.meta?.suDefinitionId===s.id)).toBe(true);
 const storage=p.equipment.filter(e=>e.catalogId===s.services.storage.catalogId);expect(storage.filter(e=>e.meta?.suInstance)).toHaveLength(2);expect(storage.filter(e=>e.meta?.suShared)).toHaveLength(1);
});
it.each([[864,5000,1],[3456,20000,4]] as const)('groups %i Helios GPUs into 12-rack facility units with separate scale-out switches',(gpus,supplyKW,count)=>{
 const project=heliosCapacityFixture(gpus),hall=project.halls[0];
 const plan=scalableUnitDraft(project,hall.id),layout=scalableUnitLayout(project,plan);
 expect(hall.facilityPowerBudgetKW).toBe(supplyKW);
 expect(plan).toMatchObject({computeRacks:12,count,platformId:'amd-helios-mi455x-2nic',basis:'user-defined'});
 expect(plan.vendorBom).toBeUndefined();
 expect(layout).toMatchObject({pods:count*4,blocksPerUnit:4,networkPodRacks:3});
 expect(layout.template.racksPerRow).toBe(3);
 const compute=project.equipment.filter(e=>e.catalogId===plan.platformId);
 expect(compute).toHaveLength(count*12);
 for(let index=1;index<=count;index++){
  const group=compute.filter(e=>e.meta?.suInstance===index);
  expect(group).toHaveLength(12);
  expect(new Set(group.map(e=>e.podId)).size).toBe(4);
 }
 const analysis=analyzeProject(project),switches=buildSwitchUnits(project,analysis);
 expect(analysis.network.unconnectedLinks).toBe(0);
 expect(analysis.issues.filter(i=>i.severity==='error')).toEqual([]);
 expect(switches.filter(sw=>sw.fabricKey==='scale-out').every(sw=>!compute.some(rack=>rack.id===sw.rackId))).toBe(true);
});
it('preserves AMD–Arista pod size when editing a Helios reference SU',()=>{
 const project=createGpuExampleProject('helios-mi455x',1008),hall=project.halls[0],plan=scalableUnitDraft(project,hall.id);
 expect(scalableUnitLayout(project,plan)).toMatchObject({pods:2,blocksPerUnit:2,networkPodRacks:14,cdusPerUnit:4,
  template:{rowsPerPod:2,racksPerRow:4,shortSecondRow:true}});
 expect(()=>scalableUnitLayout(project,{...plan,computeRacks:12})).toThrow('su-helios-pod');
});
it('rejects invalid component categories and fractional quantities before storing a plan',()=>{
 const p=createGpuExampleProject('mi355x',2048),s=scalableUnitDraft(p,p.halls[0].id);s.services.cpu.catalogId=s.platformId;expect(()=>saveScalableUnit(p,s)).toThrow('su-service');expect(p.scalableUnits).toBeUndefined();
 const fractional=scalableUnitDraft(p,p.halls[0].id);fractional.count=1.5;expect(()=>saveScalableUnit(p,fractional)).toThrow('su-count');
});

it('a vendor BOM that does not validate is refused by the save only: layout, hall assembly and tagging do not depend on it',()=>{
 const p=createGpuExampleProject('mi355x',2048),s=scalableUnitDraft(p,p.halls[0].id);
 // as it arrives from an older or a hand-edited project file: a BOM whose item has no valid scope
 const broken=structuredClone({...DGX_B300_PUBLIC_ONE_SU,items:[{sku:'X',name:'No scope',quantity:1,scope:'per-rack'}]}) as unknown as VendorSuBom;
 // the save refuses it and leaves the project untouched. It runs inside the store's update(), which has no handler, so its
 // caller checks the BOM before calling it (the SU workspace does); the layout check alone does not cover it
 expect(()=>saveScalableUnit(p,{...s,vendorBom:broken})).toThrow('su-vendor-bom');expect(p.scalableUnits).toBeUndefined();
 // … the BOM is an attachment for the reports: the layout check does not look at it
 expect(scalableUnitLayout(p,{...s,vendorBom:broken}).pods).toBe(scalableUnitLayout(p,s).pods);
 // … so the equipment of a stored plan that carries one is still tagged
 const layout=scalableUnitLayout(p,{...s,vendorBom:broken});p.scalableUnits=[{...structuredClone(s),vendorBom:structuredClone(broken)}];
 const result=autoSizeHall(p,s.hallId,{...layout,templateId:s.templateId,crahCatalogId:p.cooling.crahCatalogId,marginM:1,podsPerWave:2,autoSize:true,rightSize:true,crahStrategy:'perimeter',crahWalls:'auto',servicesZone:'row-ends',grid:{auto:true,orientation:'x',columns:1}});
 expect(result.ok).toBe(true);tagScalableUnits(p,s.hallId);
 const racks=p.equipment.filter(e=>e.hallId===s.hallId&&e.catalogId===s.platformId);
 expect(racks).toHaveLength(s.count*s.computeRacks);expect(racks.every(e=>e.meta?.suDefinitionId===s.id)).toBe(true);
 // … and a mixed hall is still assembled, and tagged
 const mixed=createGpuExampleProject('vr-nvl72-lpx',288),hall=mixed.halls[0],rubin=scalableUnitDraft(mixed,hall.id);
 mixed.scalableUnits=mixed.scalableUnits!.map(unit=>({...structuredClone(unit),vendorBom:structuredClone(broken)}));
 saveScalableUnit(mixed,{...rubin,id:'su-dell',name:'Dell SU',platformId:'dell-xe9785l-mi355x-8x',templateId:'custom',vendorBom:undefined});
 const lpx=buildMixedScalableUnitHall(mixed,hall.id).project.equipment.filter(e=>e.meta?.computeSlot==='lpx');
 expect(lpx).toHaveLength(2);expect(lpx.every(e=>e.meta?.suDefinitionId===rubin.id)).toBe(true);
});
it('applies the selected topology when generating an SU layout and keeps SU definitions with their hall',()=>{
 const p=createGpuExampleProject('mi355x',2048),s=scalableUnitDraft(p,p.halls[0].id);s.network.topology='leaf-spine';saveScalableUnit(p,s);const layout=scalableUnitLayout(p,s);
 const result=autoSizeHall(p,s.hallId,{...layout,templateId:s.templateId,crahCatalogId:p.cooling.crahCatalogId,marginM:1,podsPerWave:2,autoSize:true,rightSize:true,crahStrategy:'perimeter',crahWalls:'auto',servicesZone:'row-ends',grid:{auto:true,orientation:'x',columns:1}});expect(result.ok).toBe(true);expect(p.network.scaleOut.topology).toBe('leaf-spine');tagScalableUnits(p,s.hallId);
 const copy=duplicateHall(p,s.hallId,{withLayout:true}),unit=copy.project.scalableUnits!.find(u=>u.hallId===copy.hallId)!;expect(unit.id).not.toBe(s.id);expect(copy.project.equipment.filter(e=>e.hallId===copy.hallId&&e.meta?.suInstance).every(e=>e.meta?.suDefinitionId===unit.id)).toBe(true);
 expect(removeHall(copy.project,copy.hallId).scalableUnits?.some(u=>u.hallId===copy.hallId)).toBe(false);
});
it('counts embedded services explicitly instead of silently adding template service racks',()=>{
 const p=createGpuExampleProject('mi355x',2048),s=scalableUnitDraft(p,p.halls[0].id);s.services.storage.perUnit=0;s.services.storage.shared=0;const layout=scalableUnitLayout(p,s);expect(layout.template.endServiceRacks).toBe(0);expect(layout.services.storageRacks).toBe(0);
});

it.each([
 ['dell-xe9785l-mi355x-8x','custom'],
 ['nvidia-gb300-nvl72','rack-scale-liquid-du'],
])('drops the incompatible Groq companion when changing the SU platform to %s',(platformId,templateId)=>{
 const project=createGpuExampleProject('vr-nvl72-lpx',288),hall=project.halls[0];
 const plan=scalableUnitDraft(project,hall.id);
 const original=scalableUnitLayout(project,plan);
 expect(original.template.accelerators).toEqual([{slotId:'lpx',catalogId:'nvidia-groq3-lpx',racksPerDu:2}]);
 const layout=scalableUnitLayout(project,{...plan,platformId,templateId});
 expect(layout.template.accelerators).toEqual([]);
 const result=autoSizeHall(project,hall.id,{
  ...layout,template:{...layout.template,accelerators:original.template.accelerators},templateId,
  crahCatalogId:project.cooling.crahCatalogId,marginM:1,podsPerWave:2,autoSize:true,rightSize:true,
  crahStrategy:'perimeter',crahWalls:'auto',servicesZone:'row-ends',grid:{auto:true,orientation:'x',columns:1},
 });
 expect(result.ok).toBe(true);
 expect(project.equipment.some(e=>e.catalogId==='nvidia-groq3-lpx')).toBe(false);
 expect(unregisteredPlatforms(project)).toEqual([]);
});

it('retains the original LPX rack count when reapplying a mixed SU hall',()=>{
 const project=createGpuExampleProject('vr-nvl72-lpx',288),hall=project.halls[0];
 const rubin=scalableUnitDraft(project,hall.id);
 saveScalableUnit(project,{...rubin,id:'su-dell',name:'Dell SU',platformId:'dell-xe9785l-mi355x-8x',templateId:'custom'});
 const first=buildMixedScalableUnitHall(project,hall.id).project;
 const repeated=buildMixedScalableUnitHall(first,hall.id).project;
 for(const p of [first,repeated]){
  const lpx=p.equipment.filter(e=>e.meta?.computeSlot==='lpx');
  expect(lpx).toHaveLength(2);
  expect(lpx.every(e=>e.meta?.suDefinitionId===rubin.id)).toBe(true);
 }
});

it('enforces quantity and naming limits at the save boundary as well as in Compute', () => {
 const p=createGpuExampleProject('mi355x-amd',512),s=scalableUnitDraft(p,p.halls[0].id);
 for(const change of [{count:0},{count:401},{computeRacks:4001},{count:1.5}]) {
  expect(()=>saveScalableUnit(p,{...s,...change})).toThrow('su-count');
 }
 expect(()=>saveScalableUnit(p,{...s,name:'  '})).toThrow('su-name');
 expect(()=>saveScalableUnit(p,{...s,cooling:{...s.cooling,unitsPerSU:101}})).toThrow('su-cdu-count');
 saveScalableUnit(p,s);
 expect(()=>saveScalableUnit(p,{...s,id:'duplicate'})).toThrow('su-name');
 for(const role of Object.values(s.services)) {
  for(const value of [-1,0.5,101]) {
   role.shared=value;
   expect(()=>saveScalableUnit(p,s)).toThrow('su-count');
  }
  role.shared=0;
 }
 expect(scalableUnitLayout(p,s).services).toMatchObject({storageRacks:0,cpuRacks:0,mgmtRacks:0});
});

it.each(['ends-center','gallery'] as const)('retains a manual CDU count for automatic hall sizing (%s)', cduPlacement=>{
 const p=createGpuExampleProject('mi355x-amd',512),h=p.halls[0],s=scalableUnitDraft(p,h.id);
 h.coolingPlacement={cduPlacement,cduPerPod:'auto',crahCount:'auto',crahStrategy:'perimeter'};
 s.cooling.unitsPerSU=3;
 s.services.cpu.shared=0;
 s.services.management.perUnit=1;
 s.network.topology='leaf-spine';
 const layout=scalableUnitLayout(p,s);
 expect(layout.totalCdus).toBe(6);
 saveScalableUnit(p,s);
 const result=autoSizeHall(p,h.id,{...layout,templateId:s.templateId,crahCatalogId:p.cooling.crahCatalogId,
  marginM:1,podsPerWave:2,autoSize:true,rightSize:true,crahStrategy:'perimeter',crahWalls:'auto',servicesZone:'row-ends',
  grid:{auto:true,orientation:'x',columns:1}});
 expect(result.ok).toBe(true);
 expect(p.network.scaleOut.topology).toBe('leaf-spine');
 const qty=(id:string)=>p.equipment.filter(e=>e.catalogId===id).length;
 expect(qty(s.cooling.catalogId)).toBe(6);
 expect(qty(s.services.cpu.catalogId)).toBe(0);
 expect(qty(s.services.management.catalogId)).toBe(3);
 h.coolingPlacement.cduPerPod=4;
 p.halls[0].coolingPlacement={...h.coolingPlacement};
 expect(()=>scalableUnitLayout(p,s)).toThrow('su-cdu-conflict');
 s.cooling.unitsPerSU='auto';
 expect(scalableUnitLayout(p,s).totalCdus).toBe(8);
});

it('counts shared Helios duty zones across adjacent three-rack SUs and includes a partial final group',()=>{
 const p=createGpuExampleProject('helios-mi455x',216),s=scalableUnitDraft(p,p.halls[0].id);
 expect(scalableUnitLayout(p,{...s,count:32})).toMatchObject({cdusPerUnit:2,totalCdus:32});
 expect(scalableUnitLayout(p,{...s,count:5}).totalCdus).toBe(6);
});
