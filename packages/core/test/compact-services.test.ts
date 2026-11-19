import {expect,it} from 'vitest';
import {createNvidiaReferenceProject,generateHallLayout,layoutOptionsFromProject,applyHallLayout} from '../src/index.ts';
it('omits empty service slots and enclosures without changing equipment or aisle clearances',()=>{
 const {project}=createNvidiaReferenceProject({pods:1,calibrate:false});
 const hall={...project.halls[0],width:0,depth:0,keepouts:[]};
 const options={...layoutOptionsFromProject(project,hall),pods:4,columns:2,servicesZone:'center-band' as const,spinePlacement:'central-center' as const,services:{spineRacks:1,storageRacks:1,cpuRacks:0,mgmtRacks:0}};
 const legacy=generateHallLayout({...options,reserveServicePositions:true});
 const compact=generateHallLayout({...options,reserveServicePositions:false});
 expect(compact.equipment.map(e=>e.catalogId).sort()).toEqual(legacy.equipment.map(e=>e.catalogId).sort());
 expect(compact.reservations?.filter(r=>r.rowId?.startsWith('pod-services-'))).toEqual([]);
 expect(legacy.reservations?.some(r=>r.rowId?.startsWith('pod-services-'))).toBe(true);
 expect(compact.requiredDepth).toBeLessThanOrEqual(legacy.requiredDepth);
 for(const c of compact.containments.filter(c=>c.podId==='pod-services')) {
  expect(compact.equipment.some(e=>e.podId==='pod-services'&&e.position.x>=c.rect.x&&e.position.x<=c.rect.x+c.rect.w)).toBe(true);
 }
 expect(compact.grid).toMatchObject({rowLengthM:legacy.grid.rowLengthM});
 applyHallLayout(project,hall.id,compact,{...options,reserveServicePositions:false});
 expect(project.halls[0].layoutPolicy?.reserveServicePositions).toBe(false);
 expect(layoutOptionsFromProject(project,project.halls[0]).reserveServicePositions).toBe(false);
});
