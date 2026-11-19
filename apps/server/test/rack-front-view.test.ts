import {expect,it} from 'vitest';
import {rackFrontView} from '../../web/src/viewer/rackFrontView.ts';
import {inspectorWidth} from '../../web/src/inspector/useInspectorWidth.ts';
import {frontVector,type EquipmentInstance} from '../../../packages/core/src/index.ts';
it('frames the rack straight from its rotated front and honors rack elevation',()=>{
 for(const rotationDeg of [0,90,180,270] as const){const e:EquipmentInstance={id:'rack',tag:'R1',catalogId:'test',hallId:'H1',rotationDeg,position:{x:12,y:9},elevation:1.5},dims={w:.8,d:1.4,h:2.3},pose=rackFrontView(e,dims,.5),f=frontVector(rotationDeg),dx=pose.position.x-e.position.x,dy=pose.position.y-e.position.y;
 expect(dx*f.y-dy*f.x).toBeCloseTo(0);expect(dx*f.x+dy*f.y).toBeGreaterThan(dims.d/2);expect(pose.position.z).toBeCloseTo(pose.target.z);expect(pose.target.z).toBeCloseTo(2.65);
 const frontDistance=Math.hypot(dx,dy)-dims.d/2;expect(frontDistance*Math.tan(Math.PI/8)).toBeGreaterThan(dims.h/2);expect(pose.near).toBeLessThan(frontDistance);
 expect(pose.near).toBeLessThanOrEqual(frontDistance-.45);
 }
});
it('fits a wide rack in a narrow view and bounds panel resizing while reserving scene space',()=>{
 const e={rotationDeg:0,position:{x:0,y:0}} as EquipmentInstance,dims={w:1.2,h:2,d:1.4},wide=rackFrontView(e,dims,2),narrow=rackFrontView(e,dims,.15);expect(narrow.position.y).toBeGreaterThan(wide.position.y);
 expect(inspectorWidth(900,1000)).toBe(400);expect(inspectorWidth(100,1400)).toBe(280);expect(inspectorWidth(2000,1800)).toBe(640);expect(inspectorWidth(NaN,1200)).toBe(360);
});
