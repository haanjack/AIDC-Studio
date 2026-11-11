import { describe,it,expect } from 'vitest';
import { analyzeProject, applySpaceBundle, createReferenceProject, exportSpaceBundle, importSpaceDxf, regionArea, regionCells, regionContainsPoint, regionContainsRect, regionContainsPolyline, shellPrims, validateRegion, validateSpaceBundle } from '../src/index.ts';
const outline=[{x:0,y:0},{x:20,y:0},{x:20,y:10},{x:10,y:10},{x:10,y:20},{x:0,y:20}];
const region={width:20,depth:20,outline};
describe('shared rectilinear spatial model',()=>{
 it('uses the same exact area for decomposition, placement and analysis',()=>{
  expect(validateRegion(region)).toEqual([]);expect(regionArea(region)).toBe(300);
  expect(regionCells(region).reduce((a,c)=>a+c.w*c.d,0)).toBe(300);
  expect(regionContainsRect(region,{x:9,y:9,w:2,d:2})).toBe(false);
  expect(regionContainsRect(region,{x:1,y:1,w:18,d:8})).toBe(true);
  expect(regionContainsPolyline(region,[{x:5,y:18},{x:18,y:5}])).toBe(false);
  const p=createReferenceProject({pods:1}).project,h=p.halls[0];Object.assign(h,region);p.halls=[h];h.keepouts=[];p.equipment=[];p.containments=[];
  expect(analyzeProject(p).space[0].areaM2).toBe(300);
  const floors=shellPrims(h,p).filter(pr=>pr.layer==='hall-outline');
  expect(floors.reduce((a,c)=>a+(c.b.x-c.a.x)*(c.b.y-c.a.y),0)).toBe(300);
  expect(shellPrims(h,p).filter(pr=>pr.emitter==='wall')).toHaveLength(6);
 });
 it('excludes courtyards and never accepts a rectangle spanning a void',()=>{
  const r={width:20,depth:20,holes:[[{x:8,y:8},{x:12,y:8},{x:12,y:12},{x:8,y:12}]]};
  expect(validateRegion(r)).toEqual([]);expect(regionArea(r)).toBe(384);
  expect(regionCells(r).reduce((a,c)=>a+c.w*c.d,0)).toBe(384);
  expect(regionContainsPoint(r,{x:10,y:10})).toBe(false);
  expect(regionContainsRect(r,{x:6,y:6,w:8,d:8})).toBe(false);
  r.holes[0][1].x=13;expect(regionCells(r)).toEqual([]); // invalid diagonal after an in-place external edit must not use stale geometry
 });
 it('validates an import atomically, updates linked halls and preserves equipment',()=>{
  const p=createReferenceProject({pods:1}).project, count=p.equipment.length,b=exportSpaceBundle(p),id=b.spaces[0].hallId!;
  Object.assign(b.spaces[0],region);applySpaceBundle(p,b);
  expect(p.halls.find(h=>h.id===id)?.outline).toEqual(outline);expect(p.equipment).toHaveLength(count);
  const copy=structuredClone(p);b.spaces[0].outline![1].x=1.5;b.spaces[0].outline![1].y=2;
  expect(()=>applySpaceBundle(p,b)).toThrow();expect(p).toEqual(copy);
  expect(()=>validateSpaceBundle({schema:'aidc.spaces/1',units:'mm',spaces:[]})).toThrow();
 });
 it('imports explicit DXF units and rejects curves / unclosed footprints',()=>{
  const dxf=['0','SECTION','2','HEADER','9','$INSUNITS','70','4','0','ENDSEC','0','SECTION','2','ENTITIES','0','LWPOLYLINE','8','Electrical','70','1','10','1000','20','2000','10','13000','20','2000','10','13000','20','10000','10','1000','20','10000','0','ENDSEC','0','EOF'].join('\n');
  const s=importSpaceDxf(dxf).spaces[0];expect(s.origin).toEqual({x:1,y:2});expect(s.width).toBe(12);expect(regionArea(s)).toBe(96);
  expect(()=>importSpaceDxf(dxf.replace('70\n1\n10','70\n0\n10'))).toThrow('space-dxf-open');
  expect(()=>importSpaceDxf(dxf.replace('8\nElectrical','42\n1\n8\nElectrical'))).toThrow('space-dxf-curve');
 });
});

it('keeps linked-space metadata consistent when halls are duplicated and removed',async()=>{
 const {duplicateHall,removeHall}=await import('../src/index.ts');
 const p=createReferenceProject({pods:1}).project;applySpaceBundle(p,exportSpaceBundle(p));p.facilitySpaces![0].building='Test building';
 const copy=duplicateHall(p,p.halls[0].id,{withLayout:false});
 expect(copy.project.facilitySpaces!.find(s=>s.hallId===copy.hallId)?.building).toBe('Test building');
 const removed=removeHall(copy.project,p.halls[0].id);expect(removed.facilitySpaces!.some(s=>s.hallId===p.halls[0].id)).toBe(false);
 expect(()=>validateSpaceBundle(exportSpaceBundle(removed))).not.toThrow();
});
