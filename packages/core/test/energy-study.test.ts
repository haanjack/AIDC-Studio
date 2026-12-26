import { heliosCapacityFixture } from './fixtures/heliosCapacity.ts';
import {ELECTRICAL_ROOM_COOLING_SHARE} from '../src/engines/context.ts';
import {describe,expect,it} from 'vitest';
import {analyzeEnergy,analyzeProject,createGpuExampleProject,createEmptyProject,createNvidiaReferenceProject,findCatalogItem,defaultEnergySettings,energyConditionAtHour,energySettings,itPowerAtLoad,prepareEnergy,energySnapshot,runEnergy,energyCsv,primaryCircuit,dryCoil,chillerPlant,DRY_CHW_APPROACH_ISSUE_ID} from '../src/index.ts';
const base=heliosCapacityFixture(),project=()=>structuredClone(base);
const settings=(p=base)=>({...defaultEnergySettings(p),durationHours:1,points:[{hour:0,loadPct:100,outdoorC:20}]});
const prepare=(p=project(),overrides:Partial<ReturnType<typeof settings>>={})=>prepareEnergy(p,{...settings(p),...overrides},{kwByHall:{[p.halls[0].id]:40},supplyLimitKW:5000});
describe('coupled electrical and heat balance',()=>{
 it('uses the same held conditions for preview and solver, including the change hour',()=>{
  const points=[{hour:0,loadPct:20,outdoorC:12},{hour:7,loadPct:76,outdoorC:29}];
  const run=prepare(project(),{durationHours:24,points});
  for(const hour of [0,6,7,23]){
   const condition=energyConditionAtHour(run.settings,hour);
   expect(condition).toEqual(points[hour<7?0:1]);
   expect(energySnapshot(run,hour).sample).toMatchObject({loadPct:condition.loadPct,outdoorC:condition.outdoorC});
  }
 });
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
  const components=s.itKW+s.tcsPumpKW+s.primaryPumpKW+s.crahFanKW+s.dryFanKW+s.chillerKW+s.electricalRoomCoolingKW+s.upsLossKW+s.distributionLossKW+s.transformerLossKW+s.auxiliaryKW;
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
 it('cools the hall with what is made in it: the UPS and transformer losses are the electrical rooms\', taken out by the rooms\' cooling',()=>{
  const prepared=prepare(),s=energySnapshot(prepared,0).sample;
  // the hall's air — IT air heat, the CDU pumps' motor losses, the distribution losses, the auxiliary load, the CRAH fans' own heat — and all of it taken out
  expect(s.unremovedKW).toBe(0);
  expect(s.airCollectedKW).toBeCloseTo(s.airITKW+Math.max(0,s.tcsPumpKW-s.tcsHydraulicKW)+s.distributionLossKW+s.auxiliaryKW+s.crahFanKW,5);
  expect(s.upsLossKW+s.transformerLossKW).toBeGreaterThan(0);
  expect(s.electricalRoomCoolingKW).toBeCloseTo((s.upsLossKW+s.transformerLossKW)/prepared.settings.electricalRoomCop,8);
  // the design's figure by default: 30 % of the losses as cooling power
  expect(prepared.settings.electricalRoomCop).toBeCloseTo(1/ELECTRICAL_ROOM_COOLING_SHARE,12);
  // the rooms' cooling is in the facility's input, and the rooms' heat goes out with its power
  expect(s.directHeatKW).toBeCloseTo(s.dryFanKW+Math.max(0,s.primaryPumpKW-s.primaryHydraulicKW)+s.upsLossKW+s.transformerLossKW+s.electricalRoomCoolingKW,8);
  expect(s.externalHeatKW).toBeCloseTo(s.directHeatKW+s.plantHeatKW,8);
  // a rooms' cooling that works harder costs more — and is counted
  const hard=energySnapshot(prepare(project(),{electricalRoomCop:1}),0).sample;
  expect(hard.electricalRoomCoolingKW).toBeCloseTo(hard.upsLossKW+hard.transformerLossKW,8);
  expect(hard.facilityKW).toBeGreaterThan(s.facilityKW);expect(hard.unremovedKW).toBe(0);
  expect(hard.externalHeatKW).toBeCloseTo(hard.facilityKW,5);
  expect(()=>energySettings(base,{...settings(),electricalRoomCop:0})).toThrow('energy-input:electricalRoomCop');
 });
 it('has a PUE at full load on the GB300 reference, whose CRAHs take the hall\'s heat',()=>{
  // They used to be given the electrical rooms' losses too: 697 kW over what they take at full load, so the heat went "unremoved" and no hour at full load had a PUE
  const r=analyzeEnergy(createNvidiaReferenceProject().project);
  expect(r.samples.length).toBeGreaterThan(12);
  expect(r.samples.filter(s=>s.loadPct===100).length).toBeGreaterThan(0);
  expect(r.samples.every(s=>s.unremovedKW<1e-4&&s.pue!==null)).toBe(true);
  expect(r.summary.pue).toBeGreaterThan(1.1);expect(r.summary.pue).toBeLessThan(1.3);
  expect(r.summary.thermalIssueHours).toBe(0);
  expect(r.assumptions).toContain('ups-and-transformer-heat-to-electrical-rooms');expect(r.assumptions).not.toContain('electrical-losses-to-indoor-air');
 });
 it('keeps heat balance when the plant is undersized, and does not present a valid operating PUE',()=>{
  const s=energySnapshot(prepare(project(),{chillerUnits:0,dryCoolerUnits:0}),0).sample;
  expect(s.unremovedKW).toBeGreaterThan(0);expect(s.pue).toBeNull();expect(s.warnings).toContain('unremoved');
  expect(s.warnings).toContain('no-active-chiller');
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
   if(mode==='dry-cooler'){
    expect(s.chillerKW).toBe(0);
    // the chilled loop is dry too: at 40 °C outdoors it cannot hold the setpoint, and none of the hall's air heat is claimed removed; in cold weather it takes it all
    if(outdoorC===40){expect(s.unremovedKW).toBeGreaterThan(0);expect(s.pue).toBeNull();}
    else{expect(s.unremovedKW).toBeLessThan(1e-4);expect(s.pue).not.toBeNull();}
   }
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
 it('flags an impossible dry-only chilled-water target at the design temperature, regardless of installed capacity',()=>{
  const p=createGpuExampleProject('dgx-b300',1152);
  p.cooling.heatRejection='dry-cooler';
  p.site.climate.designDryBulbC=33.5;
  p.power.energyStudy={durationHours:2,points:[{hour:0,loadPct:100,outdoorC:8},{hour:1,loadPct:100,outdoorC:33.5}],dryCoolerUnits:12};
  const analysis=analyzeProject(p);
  expect(analysis.cooling.dryChwTemperatureLimit).toEqual({outdoorC:33.5,minSupplyC:39.5,targetC:18});
  expect(analysis.issues).toContainEqual(expect.objectContaining({id:DRY_CHW_APPROACH_ISSUE_ID,severity:'error'}));
  const result=analyzeEnergy(p);
  expect(result.samples[0].pue).not.toBeNull();
  expect(result.samples[0].warnings).not.toContain('dry-chw-approach');
  expect(result.samples[1].warnings).toContain('dry-chw-approach');
  expect(result.samples[1].unremovedKW).toBeCloseTo(2515.8,1);
  expect(result.summary.pue).toBeNull();

  p.site.climate.designDryBulbC=8;
  expect(analyzeProject(p).cooling.dryChwTemperatureLimit).toBeUndefined();
  p.site.climate.designDryBulbC=33.5;
  p.cooling.heatRejection='air-cooled-chiller';
  expect(analyzeProject(p).cooling.dryChwTemperatureLimit).toBeUndefined();
  const withOutage=analyzeEnergy(p,{...p.power.energyStudy,chillerUnits:3,chillerOutageUnits:1});
  expect(withOutage.samples[1].chillerCapacityKW).toBe(3000);
  expect(withOutage.samples[1].unremovedKW).toBeLessThan(1e-4);
  expect(withOutage.summary.pue).toBeGreaterThan(1);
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
