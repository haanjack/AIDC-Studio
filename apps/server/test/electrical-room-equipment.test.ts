import {expect,it} from 'vitest';
import {electricalRoomContents,type PowerRoom} from '../../../packages/core/src/index.ts';
import {electricalRoomEquipmentGeometry} from '../../web/src/viewer/electricalRoomEquipmentGeometry.ts';
it('builds merged closed-front switchboard, UPS and battery cabinet meshes from the room inventory',()=>{
  const room:PowerRoom={id:'room-a',hallId:'h1',side:'A',switchboardId:'swbd-a',wall:'W',rect:{x:-12,y:2,w:12,d:22},upsModules:4,batteryCabinets:16,switchboardSections:8};
  const layout=electricalRoomContents(room),before=JSON.stringify(layout),parts=electricalRoomEquipmentGeometry([{side:'A',units:layout.units}]);
  expect(parts.map(p=>p.kind)).toEqual(expect.arrayContaining(['switchboard','ups','battery','door-switchboard','door-ups','door-battery','trim','control','vent','A']));
  expect(parts.length).toBeLessThan(12);expect(JSON.stringify(layout)).toBe(before);
  for(const p of parts){expect([...p.geometry.attributes.position.array].every(Number.isFinite)).toBe(true);p.geometry.computeBoundingBox();expect(p.geometry.boundingBox!.max.y).toBeLessThanOrEqual(2.31);p.geometry.dispose();}
});
it('renders protected floor zones and conceptual AC/DC links without per-cabinet draw calls',()=>{
  const room:PowerRoom={id:'room-b',hallId:'h1',side:'B',switchboardId:'swbd-b',wall:'N',rect:{x:0,y:0,w:22,d:12},upsModules:4,batteryCabinets:16,switchboardSections:8};
  const layout=electricalRoomContents(room),parts=electricalRoomEquipmentGeometry([{side:'B',...layout}]);
  expect(parts.map(p=>p.kind)).toEqual(expect.arrayContaining(['work','access','dc','B','door-switchboard','door-ups','door-battery']));
  expect(parts.length).toBeLessThanOrEqual(14);
  for(const part of parts){part.geometry.computeBoundingBox();expect(part.geometry.boundingBox!.max.y).toBeLessThan(2.9);expect([...part.geometry.attributes.position.array].every(Number.isFinite)).toBe(true);part.geometry.dispose();}
});
it('grounds populated rooms on a neutral slab whose top stays below work markings and cabinet bases',()=>{
  const r:PowerRoom={id:'floor-a',hallId:'h1',side:'A',switchboardId:'swbd-a',wall:'S',rect:{x:2,y:-12,w:22,d:12},upsModules:2,batteryCabinets:8,switchboardSections:5};
  const layout=electricalRoomContents(r),parts=electricalRoomEquipmentGeometry([{side:'A',rect:r.rect,...layout}]);
  const floor=parts.find(p=>p.kind==='floor')!;expect(floor).toBeDefined();floor.geometry.computeBoundingBox();const b=floor.geometry.boundingBox!;
  expect(b.min.x).toBeCloseTo(r.rect.x);expect(b.max.x).toBeCloseTo(r.rect.x+r.rect.w);
  expect(b.min.z).toBeCloseTo(-r.rect.y-r.rect.d);expect(b.max.z).toBeCloseTo(-r.rect.y);
  expect(b.max.y).toBeCloseTo(0);expect(b.min.y).toBeLessThan(0);
  parts.forEach(p=>p.geometry.dispose());
});
