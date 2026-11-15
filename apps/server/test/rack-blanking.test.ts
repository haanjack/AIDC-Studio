import {expect,it} from 'vitest';import * as T from 'three';
import {findCatalogItem,rackSlotMap,rackMountingFrame,type EquipmentInstance} from '../../../packages/core/src/index.ts';
import {rackBlankingLayout} from '../../web/src/viewer/rackBlanking.ts';
import {rackDetailModel} from '../../web/src/viewer/rackDetailModel.ts';
import {equipmentModelGroups} from '../../web/src/viewer/equipmentModelGroups.ts';

it.each(['network-rack-48u','ubb8-oam-dlc-hpr-5x','amd-mi355x-air-4x'])('closes exactly the empty/reserved units of %s at its actual U/OU pitch',id=>{
 const item=findCatalogItem(id)!,map=rackSlotMap(item,undefined,findCatalogItem),before=JSON.stringify({item,map}),spec=rackBlankingLayout(item,map,findCatalogItem),frame=rackMountingFrame(item,map);
 const empty=map.slots.filter(s=>s.category==='blank'||s.category==='reserved').flatMap(s=>Array.from({length:s.units},(_,i)=>s.uStart+i));
 expect(spec.panels.map(p=>p.unit)).toEqual(empty);expect(spec.panels.length).toBeGreaterThan(0);expect(spec.panelCount).toBe(empty.length);
 for(const p of spec.panels){expect(p.heightM).toBe(frame.pitchM);expect(p.centerM).toBeCloseTo(frame.baseM+(p.unit-.5)*frame.pitchM,10);expect(p.widthM).toBeLessThan(item.dims.w);}
 expect(rackBlankingLayout(item,map,findCatalogItem,false)).toMatchObject({installed:false,panelCount:0,panels:[],eligibleUnits:empty});
 expect(JSON.stringify({item,map})).toBe(before);
});

it.each([false,true])('uses actual opaque plates and sealed joints without hiding populated devices (detail %s)',detailed=>{
 const item=findCatalogItem('amd-mi355x-air-4x')!,map=rackSlotMap(item,undefined,findCatalogItem),model=rackDetailModel(item,map,findCatalogItem,detailed),open=rackDetailModel(item,map,findCatalogItem,detailed,undefined,false),material=new T.MeshBasicMaterial({side:T.DoubleSide}),ray=new T.Raycaster();
 const parts=model.parts.filter(p=>String(p.geometry.userData.component).startsWith('blanking-')),objects=parts.map(p=>{const m=new T.Mesh(p.geometry,material);m.updateMatrixWorld();return m;});
 expect(parts.length).toBeGreaterThan(3);expect(open.parts.some(p=>String(p.geometry.userData.component).startsWith('blanking-'))).toBe(false);
 for(const p of model.rackBlanking!.panels){ray.set(new T.Vector3(0,p.centerM,-p.frontM-.1),new T.Vector3(0,0,1));ray.far=.115;expect(ray.intersectObjects(objects).length).toBeGreaterThan(0);}
 const panels=model.rackBlanking!.panels;for(const p of panels)if(panels.some(q=>q.unit===p.unit+1)){ray.set(new T.Vector3(0,p.centerM+p.heightM/2,-p.frontM-.1),new T.Vector3(0,0,1));ray.far=.115;expect(ray.intersectObjects(objects).length).toBeGreaterThan(0);}
 const frame=rackMountingFrame(item,map);for(const slot of map.slots.filter(s=>s.category==='gpu-node')){ray.set(new T.Vector3(0,frame.baseM+(slot.uStart-1+slot.units/2)*frame.pitchM,-item.dims.d/2),new T.Vector3(0,0,1));ray.far=item.dims.d;expect(ray.intersectObjects(objects)).toHaveLength(0);}
 for(const m of [model,open])for(const p of m.parts){p.geometry.dispose();for(const mat of Array.isArray(p.material)?p.material:[p.material])mat.dispose();}material.dispose();
});

it('splits installed/missing rack instances and applies an analysis override without mutating project data',()=>{
 const items=[{id:'on',catalogId:'network-rack-48u',position:{x:0,y:0},rotationDeg:0},{id:'off',catalogId:'network-rack-48u',position:{x:1,y:0},rotationDeg:0,blanking:false}] as EquipmentInstance[],before=JSON.stringify(items);
 const groups=equipmentModelGroups(items,null);expect(groups).toHaveLength(2);expect(groups.find(g=>g.instances[0].id==='off')!.blanking).toBe(false);expect(groups.find(g=>g.instances[0].id==='on')!.blanking).toBe(true);
 for(const override of [false,true]){const all=equipmentModelGroups(items,null,override);expect(all).toHaveLength(1);expect(all[0].blanking).toBe(override);expect(all[0].instances).toHaveLength(2);}
 expect(JSON.stringify(items)).toBe(before);
});
