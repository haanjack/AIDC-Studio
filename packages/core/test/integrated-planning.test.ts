import { expect, it } from 'vitest';
import {
  addFacilityEquipment, analyzeEnergy, analyzeProject, buildCableSchedule, buildFacilityView, buildMixedScalableUnitHall, createGpuExampleProject,
  duplicateHall, facilityConnections, findCatalogItem, operationsInventory, saveProjectSpace, saveScalableUnit,
  scalableUnitBom, scalableUnitDraft, rectsOverlap, tagScalableUnits, energySuTarget, reconcileVendorSuBom, resizeSiteSpace,
} from '../src/index.ts';

it('assembles two SU types in one hall and reconciles links and scope quantities after round-trip',()=>{
  const p=createGpuExampleProject('mi355x',2048),hall=p.halls[0],dense=scalableUnitDraft(p,hall.id);
  dense.count=1;
  dense.name='Dense';
  const compact={...structuredClone(dense),id:'compact',name:'Compact',platformId:'amd-mi355x-dlc-4x'};
  compact.services.storage.shared=0;
  saveScalableUnit(p,dense);
  saveScalableUnit(p,compact);
  const previous=JSON.stringify(p);
  const {project,analysis}=buildMixedScalableUnitHall(JSON.parse(previous),hall.id);
  expect(JSON.stringify(p)).toBe(previous);
  expect(project.halls).toHaveLength(1);
  expect(analysis.summary).toMatchObject({gpus:1536,gpuRacks:32,errors:0});
  expect(analysis.network.unconnectedLinks).toBe(0);
  const energy=analyzeEnergy(project,{durationHours:1,loadSource:'workloads',points:[{hour:0,loadPct:30,outdoorC:20}]});
  expect(energy.samples[0].workloadInput?.unservedKW).toBe(0);
  expect(energy.samples[0].workloadInput?.computeKW).toBeCloseTo(analysis.workloads[0].computePowerKW!,5);
  const inventory=scalableUnitBom(project,analysis,hall.id);
  expect(inventory.rows.filter(r=>r.kind==='server').map(r=>[r.scope,r.qty])).toEqual([['Dense · 1',128],['Compact · 1',64]]);
  expect(inventory.boundaries).toContainEqual({from:'Dense · 1',to:'shared',fabric:'scale-out',plane:1,tier:'leaf-spine',links:1200});
  expect(inventory.rows.filter(r=>r.kind==='cable').reduce((n,r)=>n+r.qty,0)).toBe(inventory.boundaries.reduce((n,r)=>n+r.links,0));
  const duplicated=duplicateHall(project,hall.id,{withLayout:true});
  const ids=duplicated.project.scalableUnits!.filter(s=>s.hallId===duplicated.hallId).map(s=>s.id);
  expect(ids).toHaveLength(2);
  expect(duplicated.project.equipment.filter(e=>e.hallId===duplicated.hallId&&e.meta?.suInstance).every(e=>ids.includes(String(e.meta?.suDefinitionId)))).toBe(true);
});
it('uses independent backends and one services network for mixed SU types',()=>{
  const p=createGpuExampleProject('mi355x',128),hall=p.halls[0],first=scalableUnitDraft(p,hall.id);
  hall.itPowerBudgetKW=1000;
  hall.airCoolingBudgetKW=1000;
  saveScalableUnit(p,first);
  const next=structuredClone(first);
  next.id='another';
  next.name='Other fabric';
  next.platformId='nvidia-dgx-b300-4x';
  next.network.switchCatalogId='nvidia-q3400';
  next.network.topology=first.network.topology==='fat-tree'?'rail-optimized':'fat-tree';
  saveScalableUnit(p,next);
  const before=JSON.stringify(p);
  const {project,analysis}=buildMixedScalableUnitHall(p,hall.id);
  expect(analysis.summary.errors).toBe(0);
  expect(analysis.network.unconnectedLinks).toBe(0);
  expect(analysis.network.fabrics.filter(f=>f.name.startsWith('Scale-out')).map(f=>f.switchCatalogId)).toEqual([first.network.switchCatalogId,'nvidia-q3400']);
  expect(analysis.network.fabrics.filter(f=>f.name.startsWith('OOB'))).toHaveLength(1);
  const sections=new Map(project.equipment.map(e=>[e.id,e.meta?.suFabricId]));
  expect(analysis.network.cableRuns.filter(r=>r.fabric.startsWith('Scale-out')).every(r=>sections.get(r.fromId)===sections.get(r.toId))).toBe(true);
  expect(buildCableSchedule(project,analysis).every(r=>r.fromEndpoint&&r.toEndpoint&&r.fromEndpoint.port!=='?'&&r.toEndpoint.port!=='?')).toBe(true);
  expect(JSON.stringify(p)).toBe(before);
});
it('uses workload compute power only while scheduled and adds the network once',()=>{
  const p=createGpuExampleProject('mi355x',128),job=p.workloads[0];
  job.durationDays=1/24;
  const analysis=analyzeProject(p),power=analysis.workloads[0].computePowerKW!;
  expect(power).toBeGreaterThan(0);
  const input={durationHours:3,loadSource:'workloads' as const,workloadStarts:{[job.id]:1},points:[{hour:0,loadPct:0,outdoorC:20}]};
  const result=analyzeEnergy(p,input),[idle,active,finished]=result.samples;
  expect(active.workloadInput?.activeIds).toEqual([job.id]);
  expect(active.workloadInput?.computeKW).toBeCloseTo(power,5);
  expect(active.workloadInput?.unservedKW).toBe(0);
  expect(finished.workloadInput?.activeIds).toEqual([]);
  expect(active.itKW-idle.itKW).toBeCloseTo(power-idle.workloadInput!.computeKW,5);
  expect(active.networkKW).toBe(idle.networkKW);
  expect(finished.itKW).toBe(idle.itKW);
});
it('connects a valid outdoor asset to the water plant and uses its rating and location',()=>{
  const p=createGpuExampleProject('mi355x',128);
  p.cooling.heatRejection='hybrid';
  const space={id:'yard',name:'Yard',kind:'cooling-yard' as const,building:'Building 1',level:'L1',width:30,depth:20,clearHeight:8,origin:{x:300,y:0}};
  saveProjectSpace(p,space);
  const a=analyzeProject(p),inventory=operationsInventory(p,a);
  const {equipment:[cooler]}=addFacilityEquipment(p,inventory,{catalogId:'drycooler-2000',spaceId:space.id,seed:'dry',quantity:1,rotation:0,gap:.5,columns:1});
  expect(facilityConnections(p,a.power.oneLine.nodes)).toContainEqual(expect.objectContaining({connection:{assetId:'facility:'+cooler.id,kind:'fws'}}));
  const result=analyzeEnergy(p,{durationHours:1,dryCoolerUnits:0,points:[{hour:0,loadPct:50,outdoorC:20}]});
  expect(result.linkedPlant).toContainEqual({assetId:'facility:'+cooler.id,catalogId:'drycooler-2000',circuit:'fws',capacityKW:findCatalogItem('drycooler-2000')!.capacity!.coolingKW});
  expect(result.circuits.find(c=>c.kind==='fws')?.graph.edges.find(e=>e.id==='supply-trunk')?.lengthM).toBeGreaterThan(200);
  expect(buildFacilityView(p,'',false,true).objects.some(o=>o.id==='facility:'+cooler.id)).toBe(true);
  const oldRoute=result.circuits.find(c=>c.kind==='fws')?.siteRoute;
  expect(oldRoute?.assetId).toBe('facility:'+cooler.id);
  expect(()=>resizeSiteSpace(p,space,1,1,1)).toThrow('site-placement');
  expect(p.facilitySpaces?.find(s=>s.id===space.id)?.width).toBe(space.width);
  resizeSiteSpace(p,{...space,origin:{x:space.origin.x+10,y:0}},space.width+2,space.depth,space.clearHeight);
  const movedRoute=analyzeEnergy(p,{durationHours:1}).circuits.find(c=>c.kind==='fws')?.siteRoute;
  expect(movedRoute?.roundTripM).toBeCloseTo(oldRoute!.roundTripM+20,8);
  expect(movedRoute?.points[0].x).toBeCloseTo(oldRoute!.points[0].x+10,8);
  const missing='facility:removed-cooler';
  p.facilityThermalBindings={[p.halls[0].id]:{fws:missing}};
  const disconnected=analyzeEnergy(p,{durationHours:1,points:[{hour:0,loadPct:50,outdoorC:20}]});
  expect(disconnected.circuits.filter(c=>c.kind==='fws')).toEqual([
   expect.objectContaining({disconnectedAssetId:missing,flowLpm:0,pumpKW:0}),
  ]);
  expect(disconnected.samples[0].warnings).toContain('disconnected-plant');
  expect(disconnected.samples[0].dryRemovedKW).toBe(0);
  expect(disconnected.samples[0].unremovedKW).toBeGreaterThan(0);
  expect(disconnected.samples[0].heatResidualKW).toBeCloseTo(0,5);
});

it('requires an explicit electrical path when multiple same-category nodes are available',()=>{
  const p=createGpuExampleProject('mi355x',128);
  const room={id:'electrical',name:'Electrical',kind:'electrical' as const,building:'Building 1',level:'L1',width:30,depth:20,clearHeight:5,origin:{x:120,y:0}};
  saveProjectSpace(p,room);
  const analysis=analyzeProject(p);
  const inventory=operationsInventory(p,analysis),model=findCatalogItem(p.power.upsCatalogId)!;
  const {equipment:[ups]}=addFacilityEquipment(p,inventory,{catalogId:model.id,spaceId:room.id,seed:'ups',quantity:1,rotation:0,gap:.5,columns:1});
  const nodes=[{id:'a',kind:'ups' as const,label:'UPS A'},{id:'b',kind:'ups' as const,label:'UPS B'}];
  const assetId='facility:'+ups.id;
  expect(facilityConnections(p,nodes)[0]?.reason).toBe('review');
  p.facilityPowerBindings={[assetId]:'a'};
  expect(facilityConnections(p,nodes)[0]?.connection).toEqual({assetId,kind:'power',nodeId:'a'});
  expect(facilityConnections(p,nodes.slice(1))[0]?.reason).toBe('review');
  expect(facilityConnections(p,[{...nodes[0],ratingKVA:1}])[0]?.reason).toBe('rating');
});

it('keeps complete SU blocks outside an indoor column without deleting the existing keepout',()=>{
  const p=createGpuExampleProject('mi355x',2048),hall=p.halls[0];
  const dense=scalableUnitDraft(p,hall.id);
  dense.count=1;
  saveScalableUnit(p,dense);
  saveScalableUnit(p,{...dense,id:'compact',name:'Compact',platformId:'amd-mi355x-dlc-4x'});
  const obstacle={x:0,y:4,w:hall.width,d:2};
  hall.keepouts=[{id:'column',kind:'column',rect:obstacle}];
  const mixed=buildMixedScalableUnitHall(p,hall.id);
  expect(mixed.analysis.summary).toMatchObject({gpuRacks:32,gpus:1536,errors:0});
  expect(mixed.project.halls[0].keepouts).toEqual(hall.keepouts);
  expect(mixed.zones.every(zone=>!rectsOverlap(zone.rect,obstacle))).toBe(true);
});
it('reserves a specific SU and integrates a half-hour workload at the start of an hour',()=>{
  const p=createGpuExampleProject('mi355x',2048),hall=p.halls[0];
  const plan=scalableUnitDraft(p,hall.id);
  saveScalableUnit(p,plan);
  tagScalableUnits(p,hall.id);
  const job=p.workloads[0];
  job.gpuShare=.5;
  job.durationDays=1/24;
  const selected=energySuTarget(p.equipment.find(e=>e.meta?.suInstance===1)!);
  const other=energySuTarget(p.equipment.find(e=>e.meta?.suInstance===2)!);
  const study=analyzeEnergy(p,{loadSource:'workloads',workloadStarts:{[job.id]:.5},workloadTargets:{[job.id]:selected},durationHours:3,points:[{hour:0,loadPct:0,outdoorC:20}]});
  const [first,second,idle]=study.samples.map(sample=>sample.workloadInput!);
  expect(first.activeIds).toEqual([job.id]);
  expect(first.byUnit!.find(u=>u.target===other)?.kw).toBeCloseTo(idle.byUnit!.find(u=>u.target===other)!.kw,8);
  expect(first.computeKW).toBeGreaterThan(idle.computeKW);
  expect(first.computeKW).toBeCloseTo(second.computeKW,8);
  expect(first.unservedKW).toBeCloseTo(0,7);
});
it('compares manufacturer per-unit quantities for the selected instance only',()=>{
  const p=createGpuExampleProject('mi355x',2048),hall=p.halls[0],plan=scalableUnitDraft(p,hall.id);
  plan.vendorBom={schema:'aidc.su-bom/1',title:'Quote',referenceUrl:'https://example.com/bom',unitsInReference:1,items:[
    {sku:'QA-1',name:'Rack',scope:'per-su',quantity:15,match:{kind:'equipment',modelId:plan.platformId}},
    {sku:'QA-2',name:'Shared',scope:'shared',quantity:4,match:{kind:'switch',modelId:plan.network.switchCatalogId}},
    {sku:'QA-3',name:'Leaf',scope:'per-su',quantity:1,match:{kind:'switch',modelId:'qa-switch',role:'leaf',fabricKey:'scale-out',plane:1}},
  ]};
  saveScalableUnit(p,plan);
  tagScalableUnits(p,hall.id);
  const report=scalableUnitBom(p,analyzeProject(p),hall.id);
  const leaf={kind:'switch' as const,source:'estimate' as const,scope:plan.name+' · 2',unitId:plan.id,model:'QA',modelId:'qa-switch',role:'leaf',qty:1};
  const rows=[...report.rows,{...leaf,fabricKey:'scale-out',plane:1},{...leaf,fabricKey:'scale-out',plane:2},{...leaf,fabricKey:'storage',plane:1}];
  expect(reconcileVendorSuBom(plan,rows,true)).toMatchObject([{expected:30,actual:32},{expected:4,actual:null},{expected:2,actual:1}]);
  expect(reconcileVendorSuBom(plan,rows,true,plan.name+' · 2')).toMatchObject([{expected:15,actual:16},{expected:4,actual:null},{expected:1,actual:1}]);
});
