import {expect,it} from 'vitest';
import {analyzeProject,buildHallPrims,createReferenceProject,resolveCatalog,withCatalog} from '../../../packages/core/src/index.ts';
import {infrastructureReview} from '../../web/src/viewer/infrastructureReview.ts';

it('retains exact planning roles, extents, pipe sizing and loop/CDU identifiers without mutating the geometry source',()=>{
 const {project}=createReferenceProject(),catalog=resolveCatalog(project);
 withCatalog(catalog,()=>{
  const prims=buildHallPrims(project,analyzeProject(project),{hallId:project.halls[0].id,detail:'pod'}),before=JSON.stringify(prims),record=infrastructureReview(prims)!;
  expect(record.axes).toBe('hall-z-up');expect(record.units).toBe('m');expect(record.hallId).toBe(prims.hallId);
  const source=prims.prims.filter(p=>['tray','drop','busway','tapoff','pipe','fitting'].includes(p.emitter)&&!(p.emitter==='tapoff'&&p.shape!=='box'));
  expect(record.items.map(p=>p.id)).toEqual(source.map(p=>p.id));expect(new Set(record.items.map(p=>p.id)).size).toBe(record.items.length);
  for(const [i,p]of source.entries())expect(record.items[i]).toMatchObject({a:p.a,b:p.b,kind:p.emitter,system:p.system??'unassigned',meta:{...p.meta}});
  expect(record.pipeRuns).toEqual(prims.pipes?.runs??[]);expect(record.fittings).toEqual(prims.pipes?.fittings??[]);
  expect(record.items.some(p=>p.system==='busway-a')).toBe(true);expect(record.items.some(p=>p.system==='busway-b')).toBe(true);
  expect(record.pipeRuns.length).toBeGreaterThan(0);expect(record.pipeRuns.every(p=>p.cduIds.length&&p.dnMM>0&&p.flowLpm!>0)).toBe(true);
  expect(record.limits).toMatchObject({rackManifoldHandoff:'not-verified',cablePopulation:'representative-samples'});
  if(record.pipeRuns[0])record.pipeRuns[0].cduIds.push('test-only');record.items[0].a.z+=1;
  expect(JSON.stringify(prims)).toBe(before);
 });
});

it('omits unavailable records instead of manufacturing an installed network',()=>{
 expect(infrastructureReview(null)).toBeUndefined();
});
