import {expect,it} from 'vitest';
import {buildFacilityView,createShowcaseProject,projectFacilityPoint,regionArea} from '../src/index.ts';

const p=createShowcaseProject({nodesPerRack:4});
it('uses the stored minimum-corner, rotated dimensions and height without changing engineering design',()=>{
 const input=structuredClone(p),pl=input.facilityPlacements!.find(p=>p.assetId==='facility:showcase-mmr-1')!;
 pl.rotation=90;pl.position={x:2,y:3};pl.height=2.7;
 const before=JSON.stringify(input),scene=buildFacilityView(input,'mmr',true),o=scene.objects.find(o=>o.id===pl.assetId)!;
 const room=scene.spaces[0];
 expect(o.rect).toEqual({x:room.origin.x+2,y:room.origin.y+3,w:pl.depth,d:pl.width});expect(o.height).toBe(2.7);
 expect(o.kind).toBe('catalog');expect(JSON.stringify(input)).toBe(before);
});
it('preserves courtyard voids and selects only the requested building and floor',()=>{
 const input=structuredClone(p),room=input.facilitySpaces!.find(s=>s.id==='mmr')!;
 room.holes=[[{x:4,y:4},{x:6,y:4},{x:6,y:6},{x:4,y:6}]];
 input.facilitySpaces!.push({...room,id:'upper',level:'L2'});
 const scene=buildFacilityView(input,'mmr',false);
 expect(scene.spaces.some(s=>s.id==='upper')).toBe(false);
 expect(scene.floors.filter(f=>f.spaceId==='mmr').reduce((sum,f)=>sum+f.rect.w*f.rect.d,0)).toBe(regionArea(room));
 expect(buildFacilityView(input,'unknown',false).objects).toEqual([]);
});
it('includes hall equipment at site coordinates and keeps aggregate envelopes distinct',()=>{
 const all=buildFacilityView(p,'mmr',false),focused=buildFacilityView(p,'electrical-a',true);
 expect(all.objects.filter(o=>o.kind==='catalog')).toHaveLength(7);
 expect(all.objects.filter(o=>o.kind==='envelope')).toHaveLength(12);
 expect(all.objects.some(o=>o.kind==='hall')).toBe(true);
 expect(focused.objects.every(o=>o.spaceId==='electrical-a')).toBe(true);
});
it('rejects unusable dimensions and flags an envelope outside its room',()=>{
 const input=structuredClone(p),pl=input.facilityPlacements!.find(p=>p.spaceId==='mmr')!;
 pl.height=NaN;
 expect(buildFacilityView(input,'mmr',true).skipped).toBe(1);
 pl.height=2;pl.position.x=-10;
 expect(buildFacilityView(input,'mmr',true).objects.find(o=>o.id===pl.assetId)?.invalid).toBe(true);
});
it('projects vertical dimensions upward and maintains orientation through a full revolution',()=>{
 const a=projectFacilityPoint(4,7,0,35,30),b=projectFacilityPoint(4,7,3,35,30);
 expect(b.y).toBeLessThan(a.y);expect(b.x).toBe(a.x);
 const full=projectFacilityPoint(4,7,3,395,30);
 expect(full.x).toBeCloseTo(b.x);expect(full.y).toBeCloseTo(b.y);expect(full.depth).toBeCloseTo(b.depth);
});
