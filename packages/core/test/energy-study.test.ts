import { heliosCapacityFixture } from './fixtures/heliosCapacity.ts';
import {describe,expect,it} from 'vitest';
import {createGpuExampleProject,createEmptyProject,findCatalogItem,defaultEnergySettings,energySettings,itPowerAtLoad,prepareEnergy,energySnapshot,runEnergy,energyCsv,primaryCircuit,dryCoil,chillerPlant} from '../src/index.ts';
const base=heliosCapacityFixture(),project=()=>structuredClone(base);
const settings=(p=base)=>({...defaultEnergySettings(p),durationHours:1,points:[{hour:0,loadPct:100,outdoorC:20}]});
const prepare=(p=project(),overrides:Partial<ReturnType<typeof settings>>={})=>prepareEnergy(p,{...settings(p),...overrides},{kwByHall:{[p.halls[0].id]:40},supplyLimitKW:5000});
describe('coupled electrical and heat balance',()=>{
 it('includes idle draw, load interpolation and equipment load factors without mutating the project',()=>{
  const p=project(),rack=p.equipment.find(e=>findCatalogItem(e.catalogId)?.category==='gpu-rack')!,item=findCatalogItem(rack.catalogId)!;
  expect(itPowerAtLoad(item.id,0)).toBe(item.power!.idleKW);
  expect(itPowerAtLoad(item.id,50)).toBeCloseTo((item.power!.idleKW+item.power!.nameplateKW)/2,8);
  expect(itPowerAtLoad(item.id,100,.5)).toBeCloseTo(item.power!.nameplateKW*.5,8);expect(itPowerAtLoad(item.id,100,0)).toBe(0);
  const before=JSON.stringify(p),r=runEnergy(prepare(p));expect(JSON.stringify(p)).toBe(before);
  const expected=p.equipment.reduce((s,e)=>{const item=findCatalogItem(e.catalogId)!;return s+(['gpu-rack','cpu-rack','storage-rack','mgmt-rack'].includes(item.category)?item.power!.nameplateKW*(e.loadFactor??1):0);},40);
  expect(r.samples[0].itKW).toBeCloseTo(expected,7);expect(r.samples[0].networkKW).toBe(40);
 });
 it('uses solved pump work exactly once and conserves electrical input and rejected heat',()=>{
  const prepared=prepare(),r=runEnergy(prepared),s=r.samples[0];
  expect(s.tcsPumpKW).toBeCloseTo(r.selected.hydraulics.reduce((a,h)=>a+h.estimatedPumpKW,0),8);
  expect(s.primaryPumpKW).toBeCloseTo(prepared.circuits.reduce((a,c)=>a+c.flowLpm*c.dpKPa/60000/prepared.settings.primaryEfficiency,0),8);
  const components=s.itKW+s.tcsPumpKW+s.primaryPumpKW+s.crahFanKW+s.dryFanKW+s.chillerKW+s.upsLossKW+s.distributionLossKW+s.transformerLossKW+s.auxiliaryKW;
  expect(s.facilityKW).toBeCloseTo(components,8);expect(s.externalHeatKW+s.unremovedKW).toBeCloseTo(components,5);
  expect(s.upsLossKW).toBeCloseTo((s.itKW+s.tcsPumpKW+s.crahFanKW)*(1/prepared.settings.upsEfficiency-1),5);
  expect(s.facilityKW-s.transformerLossKW).toBeCloseTo(s.facilityKW*(1-prepared.settings.transformerLossPct/100),6);
  expect(s.pue).toBeCloseTo(s.facilityKW/s.itKW,8);expect(s.hydraulicConverged).toBe(true);
 });
 it('keeps Groq LPX on the scenario load and excludes it from GPU workload power',()=>{
  const p=createGpuExampleProject('vr-nvl72-lpx',288);
  const network={kwByHall:{},supplyLimitKW:null,workloads:[]};
  const options={...settings(p),loadSource:'workloads' as const,points:[{hour:0,loadPct:75,outdoorC:20}]};
  const sample=energySnapshot(prepareEnergy(p,options,network),0).sample;
  const isCompute=(e:typeof p.equipment[number])=>findCatalogItem(e.catalogId)?.category==='gpu-rack'&&typeof e.meta?.computeSlot!=='string';
  const itRacks=p.equipment.filter(e=>['gpu-rack','cpu-rack','storage-rack','mgmt-rack'].includes(findCatalogItem(e.catalogId)?.category??''));
  expect(p.equipment.filter(e=>e.meta?.computeSlot==='lpx')).toHaveLength(2);
  expect(sample.workloadInput?.computeKW).toBeCloseTo(itRacks.filter(isCompute).reduce((sum,e)=>sum+itPowerAtLoad(e.catalogId,0,e.loadFactor),0));
  expect(sample.itKW).toBeCloseTo(itRacks.reduce((sum,e)=>sum+itPowerAtLoad(e.catalogId,isCompute(e)?0:75,e.loadFactor),0));
  expect(sample.externalHeatKW+sample.unremovedKW).toBeCloseTo(sample.facilityKW,5);
 });
 it('keeps heat balance when the plant is undersized, and does not present a valid operating PUE',()=>{
  const s=energySnapshot(prepare(project(),{chillerUnits:0,dryCoolerUnits:0}),0).sample;
  expect(s.unremovedKW).toBeGreaterThan(0);expect(s.pue).toBeNull();expect(s.warnings).toContain('unremoved');
  expect(s.externalHeatKW+s.unremovedKW).toBeCloseTo(s.facilityKW,5);expect(s.tcsSupplyMaxC).toBeNull();
 });
 it('loses heat transport when primary flow stops while IT and secondary pumps still consume power',()=>{
  const s=energySnapshot(prepare(project(),{primaryPumpSpeedPct:0}),0).sample;
  expect(s.itKW).toBeGreaterThan(0);expect(s.tcsPumpKW).toBeGreaterThan(0);expect(s.primaryPumpKW).toBe(0);
  expect(s.fwsFlowLpm).toBe(0);expect(s.chwFlowLpm).toBe(0);expect(s.tcsSupplyMaxC).toBeNull();expect(s.pue).toBeNull();
  expect(s.externalHeatKW+s.unremovedKW).toBeCloseTo(s.facilityKW,5);
 });
 it('propagates warmer facility water into rack coolant and reduces air-cooled chiller performance in hot weather',()=>{
  const mild=energySnapshot(prepare(project(),{points:[{hour:0,loadPct:100,outdoorC:18}]}),0).sample;
  const hot=energySnapshot(prepare(project(),{points:[{hour:0,loadPct:100,outdoorC:40}]}),0).sample;
  expect(hot.fwsSupplyC!).toBeGreaterThan(mild.fwsSupplyC!);expect(hot.tcsSupplyMaxC!).toBeGreaterThan(mild.tcsSupplyMaxC!);
  expect(hot.chillerKW).toBeGreaterThan(mild.chillerKW);expect(hot.warnings).toContain('warm-fws');
  expect(hot.heatResidualKW).toBeCloseTo(0,5);
 });
 it('integrates half-open hourly traces in kWh, preserves export provenance, and reports supply overloads',()=>{
  const prepared=prepare(project(),{durationHours:4,points:[{hour:0,loadPct:0,outdoorC:20},{hour:2,loadPct:100,outdoorC:35}]});prepared.network.supplyLimitKW=100;
  const r=runEnergy(prepared);expect(r.samples.map(s=>s.loadPct)).toEqual([0,0,100,100]);
  expect(r.summary.facilityKWh).toBeCloseTo(2*r.samples[0].facilityKW+2*r.samples[2].facilityKW,7);
  expect(r.summary.facilityKWh).toBeCloseTo(r.summary.itKWh+r.summary.coolingKWh+r.summary.lossKWh+r.summary.auxiliaryKWh,7);
  expect(r.summary.overBudgetHours).toBe(4);expect(energyCsv(r)).toContain('simulated,aidc-energy-thermal/1');
  expect(JSON.parse(JSON.stringify(r)).samples).toEqual(r.samples);
 });
 it('has no phantom load or efficiency value in an empty project',()=>{
  const p=createEmptyProject(),s=energySnapshot(prepareEnergy(p,settings(p),{kwByHall:{},supplyLimitKW:0}),0).sample;
  expect(s.facilityKW).toBe(0);expect(s.externalHeatKW).toBe(0);expect(s.pue).toBeNull();expect(s.unremovedKW).toBe(0);
 });
});
describe('primary loop and external plant physics',()=>{
 it.each(['hybrid','dry-cooler','air-cooled-chiller','water-cooled-chiller'] as const)('accounts for heat in %s mode under cold and hot outdoor conditions',mode=>{
  const p=project();p.cooling.heatRejection=mode;
  for(const outdoorC of [0,40]){
   const s=energySnapshot(prepare(p,{points:[{hour:0,loadPct:100,outdoorC}]}),0).sample;
   expect(s.facilityKW).toBeGreaterThan(s.itKW);
   expect(s.externalHeatKW+s.unremovedKW).toBeCloseTo(s.facilityKW,5);
   if(mode==='dry-cooler'){expect(s.chillerKW).toBe(0);expect(s.unremovedKW).toBeGreaterThan(0);expect(s.pue).toBeNull();}
   if(mode==='water-cooled-chiller')expect(s.warnings).toContain('tower-boundary');
  }
 });
 it('conserves primary flow, obeys equivalent pipe resistance and does not connect primary and secondary fluids',()=>{
  const p=project(),s=settings(p),normal=primaryCircuit(p,p.halls[0].id,'fws',s),narrow=primaryCircuit(p,p.halls[0].id,'fws',{...s,primaryDnMM:50});
  expect(normal.solution.converged).toBe(true);expect(normal.flowLpm).toBeCloseTo(normal.branches.reduce((a,b)=>a+b.flowLpm,0),2);
  expect(narrow.solution.converged).toBe(true);expect(narrow.flowLpm).toBeLessThan(normal.flowLpm);
  expect(normal.graph.edges.filter(e=>e.kind==='heat-exchanger')).toHaveLength(8);expect(normal.graph.edges.some(e=>e.id.includes('tcs'))).toBe(false);
 });
 it('cannot dry-cool below ambient plus approach or exceed the installed dry-bank rating',()=>{
  const s=settings(),dry=dryCoil(5000,100,30,40,1,2000,45,s);
  expect(dry.removedKW).toBe(2000);expect(dry.supplyC).toBeGreaterThanOrEqual(46);expect(dry.fanKW).toBe(45);
  expect(dryCoil(0,100,30,20,1,2000,45,s).fanKW).toBe(0);
 });
 it('derates hot air-cooled chillers and never claims cooling without electrical input',()=>{
  const s=settings(),mild=chillerPlant(1000,25,1,1500,false,s),hot=chillerPlant(1000,45,1,1500,false,s);
  expect(hot.capacityKW).toBeLessThan(mild.capacityKW);expect(hot.powerKW).toBeGreaterThan(mild.powerKW);
  expect(chillerPlant(0,25,1,1500,false,s).powerKW).toBe(0);expect(chillerPlant(1000,25,0,1500,false,s).removedKW).toBe(0);
 });
 it('rejects invalid ratings, trace overlap and nonfinite inputs before producing partial results',()=>{
  expect(()=>energySettings(base,{...settings(),upsEfficiency:0})).toThrow();
  expect(()=>energySettings(base,{...settings(),points:[{hour:0,loadPct:50,outdoorC:20},{hour:0,loadPct:80,outdoorC:20}]})).toThrow();
  expect(()=>energySettings(base,{...settings(),dryRatedSupplyC:20,dryRatedOutdoorC:25})).toThrow();
  expect(()=>energySettings(base,{...settings(),primaryLengthM:NaN})).toThrow();
 });
});
