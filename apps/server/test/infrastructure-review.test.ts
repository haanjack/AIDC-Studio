import {expect,it} from 'vitest';
import {analyzeProject,buildHallPrims,createGpuExampleProject,createReferenceProject,resolveCatalog,scalableUnitDraft,withCatalog} from '../../../packages/core/src/index.ts';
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

it('groups cooled racks by applied SU membership, including SUs spanning several layout pods', () => {
 const project = createGpuExampleProject('mi355x', 128);
 const hallId = project.halls[0].id;
 const prims = buildHallPrims(project, analyzeProject(project), { hallId, detail: 'pod' });
 const rackIds = [...new Set(prims.pipes?.rackConnections?.map(connection => connection.equipmentId))];
 expect(rackIds).toHaveLength(2);
 expect(infrastructureReview(prims, project)?.coolingUnits).toEqual([
  { id: 'layout:pod-01', label: 'SU01', rackIds },
 ]);
 const plan = { ...scalableUnitDraft(project, hallId), name: 'Compute' };
 project.scalableUnits = [plan];
 rackIds.forEach((id, index) => {
  const rack = project.equipment.find(e => e.id === id)!;
  rack.podId = `pod-${index + 1}`;
  rack.meta = { ...rack.meta, suDefinitionId: plan.id, suInstance: 1 };
 });
 expect(infrastructureReview(prims, project)?.coolingUnits).toEqual([
  { id: `instance:${plan.id}:1`, label: 'Compute · 1', rackIds },
 ]);
});

it('transfers catalog service volumes and identifies footprint obstructions without editing the project',()=>{
 const {project}=createReferenceProject({pods:1,racksPerRow:1,calibrate:false}),hallId=project.halls[0].id;
 const catalog=resolveCatalog(project),rack=project.equipment.find(e=>catalog.items.get(e.catalogId)?.category==='gpu-rack')!;
 const prims=withCatalog(catalog,()=>buildHallPrims(project,analyzeProject(project),{hallId,detail:'pod'}));
 const before=JSON.stringify(project),record=infrastructureReview(prims,project)!;
 const rear=record.items.find(i=>i.kind==='service'&&i.sourceId===rack.id&&i.meta.kind==='rear')!;
 expect(rear).toBeDefined();expect(rear.envelope.max.z).toBeGreaterThan(rear.envelope.min.z);
 expect(rear.meta.source).toBe('catalog-planning-clearance');
 const changed=structuredClone(project);
 changed.equipment.push({...structuredClone(rack),id:'service-blocker',position:{x:(rear.a.x+rear.b.x)/2,y:(rear.a.y+rear.b.y)/2}});
 const obstructed=infrastructureReview(prims,changed)!.items.find(i=>i.id===rear.id)!;
 expect(obstructed.meta.status).toBe('obstructed');expect(obstructed.meta.blockedBy).toContain('service-blocker');
 expect(JSON.stringify(project)).toBe(before);
});
