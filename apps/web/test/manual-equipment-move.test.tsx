import {expect,it} from 'vitest';
import {createGpuExampleProject,findCatalogItem,type Project} from '@aidc/core';
import {equipmentMovePosition,equipmentMovePositions} from '../src/view2d/moveEquipment.ts';
function fixture(){const p=createGpuExampleProject('mi355x',2048),hall=p.halls[0];hall.width=20;hall.depth=20;hall.keepouts=[];hall.outline=undefined;hall.holes=undefined;p.halls=[hall];const rack=structuredClone(p.equipment.find(e=>findCatalogItem(e.catalogId)?.category==='gpu-rack')!);rack.hallId=hall.id;rack.position={...rack.position,x:5,y:5};p.equipment=[rack,{...structuredClone(rack),id:'other-rack',position:{...rack.position,x:10,y:10}}];return {p,rack};}
it('accepts a free position without changing the project until the caller commits',()=>{const {p,rack}=fixture(),before=JSON.stringify(p);expect(equipmentMovePosition(p,rack.id,7,7)).toEqual({...rack.position,x:7,y:7});expect(JSON.stringify(p)).toBe(before);});
it('rejects collisions, keepouts, invalid coordinates, and a footprint outside the hall',()=>{const {p,rack}=fixture();expect(equipmentMovePosition(p,rack.id,10,10)).toBeNull();expect(equipmentMovePosition(p,rack.id,0,0)).toBeNull();expect(equipmentMovePosition(p,rack.id,NaN,7)).toBeNull();p.halls[0].keepouts=[{id:'blocked',kind:'column',rect:{x:6,y:6,w:3,d:3}} as Project['halls'][number]['keepouts'][number]];expect(equipmentMovePosition(p,rack.id,7,7)).toBeNull();});
it('checks all destination footprints before allowing a group move',()=>{
 const {p,rack}=fixture();
 const other=p.equipment[1];
 const before=structuredClone(p.equipment);
 const move={id:rack.id,position:other.position};
 expect(equipmentMovePositions(p,[move])).toBeNull();
 expect(equipmentMovePositions(p,[move,{id:other.id,position:{x:15,y:15}}])).toEqual(new Map([
  [rack.id,{...rack.position,x:10,y:10}],
  [other.id,{...other.position,x:15,y:15}],
 ]));
 expect(equipmentMovePositions(p,[move,{id:other.id,position:{x:0,y:0}}])).toBeNull();
 expect(p.equipment).toEqual(before);
});
