import { heliosCapacityFixture } from './fixtures/heliosCapacity.ts';
import {expect,it} from 'vitest';
import {findCatalogItem,layoutOptionsFromProject,generateHallLayout,rowGroupsFromEquipment} from '../src/index.ts';
import {footprintRect,frontVector} from '../src/model/geometry.ts';
it.each([864,3456] as const)('%i GPU logical pods share physical aisles without detached service racks',count=>{
 const project=heliosCapacityFixture(count),hall=project.halls[0];
 const gpu=project.equipment.filter(e=>findCatalogItem(e.catalogId)?.category==='gpu-rack');
 expect(gpu).toHaveLength(count/72);expect(new Set(gpu.map(e=>e.podId)).size).toBe(count/216);
 const rows=rowGroupsFromEquipment(hall.id,project.equipment),gpuRows=new Set(gpu.map(e=>e.rowId));
 const racks=project.equipment.filter(e=>findCatalogItem(e.catalogId)?.category.endsWith('-rack'));
 for(const rack of racks) {
  expect(gpuRows.has(rack.rowId)).toBe(true);
  const row=rows.find(r=>r.id===rack.rowId)!;
  const axis=row.axis==='x'?'y':'x';expect(rack.position[axis]).toBeCloseTo(row.center,5);
  expect(rack.rotationDeg).toBe(project.equipment.find(e=>e.id===row.memberIds[0])!.rotationDeg);
 }
 expect(project.containments.length).toBeGreaterThan(0);
 expect(project.containments).toHaveLength(new Set(gpu.map(e=>e.rowId)).size/2);
 expect((new Set(gpu.map(e=>e.podId)).size) % (2*(hall.layoutPolicy?.grid?.columns??1))).toBe(0);
 for(const cont of project.containments) {
  const axis=hall.layoutPolicy?.orientation==='y'?'x':'y';
  const near=racks.filter(e=>{const r=footprintRect(findCatalogItem(e.catalogId)!.dims,e.position,e.rotationDeg);return axis==='y'?Math.abs(r.y+r.d-cont.rect.y)<1e-5||Math.abs(r.y-(cont.rect.y+cont.rect.d))<1e-5:Math.abs(r.x+r.w-cont.rect.x)<1e-5||Math.abs(r.x-(cont.rect.x+cont.rect.w))<1e-5;});
  const signs=new Set(near.map(e=>frontVector(e.rotationDeg)[axis]));expect([...signs].sort()).toEqual([-1,1]);
  for(const e of near) {const f=frontVector(e.rotationDeg)[axis],center=axis==='y'?cont.rect.y+cont.rect.d/2:cont.rect.x+cont.rect.w/2;expect((center-e.position[axis])*f).toBeLessThan(0);}
 }
 const options=layoutOptionsFromProject(JSON.parse(JSON.stringify(project)),hall);
 expect(options.services).toMatchObject({storageRacks:1,cpuRacks:1,mgmtRacks:1});expect(options.servicesZone).toBe('row-ends');
});
it.each(['hot-aisle','cold-aisle'] as const)('pairs opposing single-row pods using %s facing',kind=>{
 const project=heliosCapacityFixture(),hall=project.halls[0];const options=layoutOptionsFromProject(project,hall);
 const layout=generateHallLayout({...options,hall:{...hall,width:0,depth:0,keepouts:[]},orientation:'x',columns:1,template:{...options.template,containment:kind},pods:4});
 const equipment=new Map(layout.equipment.map(e=>[e.id,e]));
 const rows=layout.rows.filter(r=>r.kind==='compute').sort((a,b)=>a.center-b.center);
 for(let i=0;i+1<rows.length;i++)expect(rows[i].frontSign).toBe(-rows[i+1].frontSign);
 expect(layout.containments).toHaveLength(2);
 for(const c of layout.containments) {
  const above=rows.filter(r=>r.center<c.rect.y).at(-1)!,below=rows.find(r=>r.center>c.rect.y+c.rect.d)!;
  expect([above.frontSign,below.frontSign]).toEqual(kind==='hot-aisle'?[-1,1]:[1,-1]);
  expect(above.memberIds.every(id=>!!equipment.get(id))).toBe(true);
 }
});
