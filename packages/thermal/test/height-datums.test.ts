import { expect, it } from 'vitest';
import { buildHallPrims, createReferenceProject, hallHeightProfile, primAabb } from '../../core/src/index.ts';
import { containmentPrims, fixtureHeight } from '../../core/src/scene/shell.ts';
import { buildThermalCase, ThermalSolver } from '../src/index.ts';

it('keeps equipment, the raised-floor surface and CFD on FFL 0 while the structural slab moves below it', () => {
  const project = createReferenceProject({pods:1,racksPerRow:1,calibrate:false}).project, hall = project.halls[0];
  Object.assign(hall,{clearHeight:3.2,ceilingPlenumHeight:.4,raisedFloorHeight:.6,verticals:{slabThicknessM:.3,upperSlabThicknessM:.25,structuralFloorToFloorM:4.2}});
  const scene = buildHallPrims(project,null,{hallId:hall.id}), profile = hallHeightProfile(hall,scene.prims);
  const floor = scene.prims.find(p=>p.id===`slab:${hall.id}#raised-floor`)!;
  const slab = primAabb(scene.prims.find(p=>p.id===`slab:${hall.id}`)!);
  expect(floor.a.z).toBe(0); expect(floor.b.z).toBe(0);
  expect(slab.min.z).toBeCloseTo(-.9); expect(slab.max.z).toBe(-.6);
  expect(scene.datums.find(d=>d.id==='ffl')!.z).toBe(0);
  expect(scene.datums.find(d=>d.id==='structural-floor')!.z).toBe(-.6);
  expect(profile.requiredStructuralHeightM).toBeCloseTo(4.45);
  expect(profile.structuralMarginM).toBeCloseTo(-.25);
  expect(profile.serviceDeficitM).toBeGreaterThan(0);
  const field = buildThermalCase(project,{hallId:hall.id,cellSize:.2,loadFactor:1});
  expect(field.grid.origin.z).toBe(0);
  expect(field.grid.nz*field.grid.cellSize).toBeCloseTo(3.6);
  const firstRack = field.racks.find(r=>r.inlet.cells.length)!;
  expect(Math.min(...firstRack.inlet.cells.map(cell=>Math.floor(cell/(field.grid.nx*field.grid.ny))))).toBe(0);
  expect(field.warnings.some(w=>w.includes('underfloor supply flow is not solved'))).toBe(true);
  expect(new ThermalSolver(field).snapshot().warnings).toEqual(field.warnings);
  const noPlenum = buildThermalCase(project,{hallId:hall.id,cellSize:.2,loadFactor:1,includePlenum:false});
  expect(noPlenum.grid.nz*noPlenum.grid.cellSize).toBeCloseTo(3.2);
  expect(noPlenum.ceilingK).toBe(-1);
});

it('bounds fixtures and duct extensions by the declared low ceiling without scaling a rack or hiding a conflict', () => {
  const project = createReferenceProject({pods:1,racksPerRow:1,calibrate:false}).project, hall = project.halls[0];
  const before = buildHallPrims(project,null,{hallId:hall.id}).prims.filter(p=>p.emitter==='rack').map(primAabb);
  hall.clearHeight=2.3; hall.ceilingPlenumHeight=0;
  expect(fixtureHeight(hall)).toBeCloseTo(2.1);
  const duct = containmentPrims({...project.containments[0],height:2.2,ductedToPlenum:true},hall).filter(p=>p.meta?.part==='chimney');
  expect(duct).toHaveLength(2);
  expect(duct.every(p=>primAabb(p).max.z===2.3)).toBe(true);
  const scene = buildHallPrims(project,null,{hallId:hall.id});
  expect(scene.prims.filter(p=>p.emitter==='rack').map(primAabb)).toEqual(before);
  expect(hallHeightProfile(hall,scene.prims).serviceDeficitM).toBeGreaterThan(0);
  hall.clearHeight=1.9;
  const field = buildThermalCase(project,{hallId:hall.id,cellSize:.5,loadFactor:1});
  expect(field.warnings.some(w=>w.includes('equipment top') && w.includes('exceeds room clear height'))).toBe(true);
  expect(field.warnings.some(w=>w.includes('Vertical grid top'))).toBe(true);
});
