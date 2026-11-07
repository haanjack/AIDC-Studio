import {expect,it} from 'vitest';
import {analyzeProject,createShowcaseProject,electricalRoomContents,ELECTRICAL_ROOM_FOOTPRINT,resolveCatalog,type PowerRoom} from '../src/index.ts';
const F=ELECTRICAL_ROOM_FOOTPRINT;
const room=(wall:PowerRoom['wall']):PowerRoom=>({id:'room-a',hallId:'h1',side:'A',switchboardId:'swbd-a',wall,rect:wall==='W'||wall==='E'?{x:-20,y:5,w:12,d:22}:{x:5,y:-20,w:22,d:12},upsModules:4,batteryCabinets:16,switchboardSections:8});
const overlap=(a:{x:number;y:number;w:number;d:number},b:typeof a)=>Math.min(a.x+a.w,b.x+b.w)-Math.max(a.x,b.x)>1e-6&&Math.min(a.y+a.d,b.y+b.d)-Math.max(a.y,b.y)>1e-6;
it('fills all four room orientations with the computed quantities, inside the reserved footprint, without overlaps',()=>{
  for(const wall of ['W','E','S','N'] as const){
    const r=room(wall),layout=electricalRoomContents(r);expect(layout.missing).toBe(0);
    expect(layout.units.filter(u=>u.kind==='switchboard')).toHaveLength(8);expect(layout.units.filter(u=>u.kind==='ups')).toHaveLength(4);expect(layout.units.filter(u=>u.kind==='battery')).toHaveLength(16);
    expect(layout.units[0].section).toBe('incoming');expect(layout.units[1].section).toBe('tie');
    for(const [i,u] of layout.units.entries()){
      expect(u.rect.x).toBeGreaterThanOrEqual(r.rect.x-1e-6);expect(u.rect.y).toBeGreaterThanOrEqual(r.rect.y-1e-6);
      expect(u.rect.x+u.rect.w).toBeLessThanOrEqual(r.rect.x+r.rect.w+1e-6);expect(u.rect.y+u.rect.d).toBeLessThanOrEqual(r.rect.y+r.rect.d+1e-6);
      expect(layout.units.slice(0,i).some(v=>overlap(u.rect,v.rect))).toBe(false);
    }
  }
});
it('uses selected UPS dimensions and keeps undersized rooms reviewable rather than shrinking cabinets into them',()=>{
  const p=createShowcaseProject(),ups=resolveCatalog(p).items.get(p.power.upsCatalogId)!,r=room('W'),layout=electricalRoomContents(r,ups);
  for(const unit of layout.units.filter(u=>u.kind==='ups'))expect(unit.dims).toEqual(ups.dims);
  const narrow={...r,rect:{...r.rect,d:2.5}},failed=electricalRoomContents(narrow,ups);expect(failed.missing).toBeGreaterThan(0);
  expect(failed.units.every(u=>u.kind==='switchboard')).toBe(true);
  const shallow=electricalRoomContents({...r,rect:{...r.rect,w:1.9}},ups);expect(shallow.units).toHaveLength(0);expect(shallow.missing).toBe(28);
});
it('shows the actual computed A/B room inventories without changing project, capacity or costs',()=>{
  const p=createShowcaseProject(),a=analyzeProject(p),before=JSON.stringify({p,a}),ups=resolveCatalog(p).items.get(p.power.upsCatalogId);
  expect(a.power.rooms!.length).toBeGreaterThan(0);
  for(const r of a.power.rooms!){const layout=electricalRoomContents(r,ups);expect(layout.missing,`${r.id}: ${layout.reason}`).toBe(0);expect(layout.units).toHaveLength(r.upsModules!+r.batteryCabinets!+r.switchboardSections!);expect(layout.requiredDepthM).toBeCloseTo(r.depthM!,6);}
  expect(JSON.stringify({p,a})).toBe(before);
});
it('wraps indivisible switchboard sections at row boundaries and preserves the front working aisle',()=>{
  // 10.3 usable metres fit 12 whole 0.8 m sections, so 25 sections need 3 rows.
  const r={...room('W'),rect:{x:-20,y:0,w:12,d:12.3},upsModules:0,batteryCabinets:0,switchboardSections:25},layout=electricalRoomContents(r);
  expect(layout.missing).toBe(0);expect(layout.requiredDepthM).toBeCloseTo(3*(F.switchboard.d+F.frontClearanceM)+F.farWallM);
  const rows=new Map<number,number>();for(const u of layout.units)rows.set(u.position.x,(rows.get(u.position.x)??0)+1);
  expect([...rows.values()]).toEqual([12,12,1]);
});
it('does not invent an inventory when the room has not been sized',()=>{
  const r=room('W');delete r.upsModules;delete r.batteryCabinets;delete r.switchboardSections;
  expect(electricalRoomContents(r).units).toHaveLength(0);
});
