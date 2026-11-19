import {expect,it} from 'vitest';
import {createGpuExampleProject,scalableUnitDraft,scalableUnitLayout,saveScalableUnit,autoSizeHall,tagScalableUnits,findCatalogItem,duplicateHall,removeHall} from '../src/index.ts';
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
it('preserves logical network groups when grouping multiple blocks into one expansion set',()=>{
 const p=createGpuExampleProject('helios-mi455x',864),s=scalableUnitDraft(p,p.halls[0].id);s.computeRacks=12;s.count=1;const layout=scalableUnitLayout(p,s);
 expect(layout.pods).toBe(4);expect(layout.template.racksPerRow).toBe(3);expect(layout.blocksPerUnit).toBe(4);
});
it('rejects invalid component categories and fractional quantities before storing a plan',()=>{
 const p=createGpuExampleProject('mi355x',2048),s=scalableUnitDraft(p,p.halls[0].id);s.services.cpu.catalogId=s.platformId;expect(()=>saveScalableUnit(p,s)).toThrow('su-service');expect(p.scalableUnits).toBeUndefined();
 const fractional=scalableUnitDraft(p,p.halls[0].id);fractional.count=1.5;expect(()=>saveScalableUnit(p,fractional)).toThrow('su-count');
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
