import {expect,it} from 'vitest';
import {electricalRoomContents,type PowerRoom} from '../../../packages/core/src/index.ts';
import {electricalRoomEquipmentGeometry} from '../../web/src/viewer/electricalRoomEquipmentGeometry.ts';
it('builds merged closed-front switchboard, UPS and battery cabinet meshes from the room inventory',()=>{
  const room:PowerRoom={id:'room-a',hallId:'h1',side:'A',switchboardId:'swbd-a',wall:'W',rect:{x:-12,y:2,w:12,d:22},upsModules:4,batteryCabinets:16,switchboardSections:8};
  const layout=electricalRoomContents(room),before=JSON.stringify(layout),parts=electricalRoomEquipmentGeometry([{side:'A',units:layout.units}]);
  expect(parts.map(p=>p.kind)).toEqual(expect.arrayContaining(['switchboard','ups','battery','door','trim','control','vent','A']));
  expect(parts.length).toBeLessThan(12);expect(JSON.stringify(layout)).toBe(before);
  for(const p of parts){expect([...p.geometry.attributes.position.array].every(Number.isFinite)).toBe(true);p.geometry.computeBoundingBox();expect(p.geometry.boundingBox!.max.y).toBeLessThanOrEqual(2.31);p.geometry.dispose();}
});
