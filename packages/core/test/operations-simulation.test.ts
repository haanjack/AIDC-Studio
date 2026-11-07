import {describe,it,expect} from 'vitest';
import {simulateOperations,validateOperationsScenario,type OperationsScenario} from '../src/index.ts';
const baseline=():OperationsScenario=>({name:'Test',durationMin:120,requestedITKW:1000,overheadKW:100,gridLimitKW:1500,coolingLimitKW:1200,battery:{capacityKWh:100,maxChargeKW:100,maxDischargeKW:200,initialSoc:.8,reserveSoc:.2,efficiency:.9},events:[]});
describe('deterministic aggregate operations model',()=>{
 it('respects half-open event boundaries and keeps cooling caps independent of battery support',()=>{
  const s=baseline();s.events=[{id:'cooling',kind:'cooling-limit',startMin:10,endMin:20,valueKW:500},{id:'grid',kind:'grid-limit',startMin:30,endMin:90,valueKW:700}];
  const r=simulateOperations(s);expect(r.samples[9].admittedITKW).toBe(1000);expect(r.samples[10].admittedITKW).toBe(500);expect(r.samples[20].admittedITKW).toBe(1000);
  expect(r.samples[30].admittedITKW).toBe(800);expect(r.samples[89].admittedITKW).toBeCloseTo(600);expect(r.samples[90].admittedITKW).toBe(1000);
  expect(r.samples.every(x=>x.gridKW<=x.gridLimitKW+1e-7&&x.admittedITKW<=x.coolingLimitKW+1e-7)).toBe(true);
  expect(r.samples.every(x=>x.soc>=s.battery.reserveSoc-1e-7&&x.soc<=1+1e-7)).toBe(true);
  expect(simulateOperations(s)).toEqual(r);
 });
 it('conserves battery energy at every step with charging, discharge loss and reserve clipping',()=>{
  const s=baseline();s.events=[{id:'grid',kind:'grid-limit',startMin:25,endMin:70,valueKW:700}];
  const r=simulateOperations(s);let energy=s.battery.capacityKWh*s.battery.initialSoc;
  for(const x of r.samples){
   const delta=x.batteryKW>=0?-x.batteryKW/60/s.battery.efficiency:-x.batteryKW/60*s.battery.efficiency;
   expect(x.energyKWh).toBeCloseTo(energy+delta,8);
   expect(x.gridKW+x.batteryKW).toBeCloseTo(x.facilityServedKW,8);energy=x.energyKWh;
  }
  expect(r.summary.requestedITKWh).toBeCloseTo(r.summary.admittedITKWh+r.summary.curtailedITKWh,8);
 });
 it('reports impossible fixed overhead instead of implying an operational site',()=>{
  const s=baseline();s.battery.capacityKWh=0;s.gridLimitKW=50;
  const r=simulateOperations(s);expect(r.samples[0].admittedITKW).toBe(0);expect(r.samples[0].unservedFacilityKW).toBe(50);expect(r.summary.unservedFacilityKWh).toBeCloseTo(100);
 });
 it('rejects non-finite values, invalid state and ambiguous demand traces',()=>{
  const s=baseline();s.battery.initialSoc=.1;expect(()=>validateOperationsScenario(s)).toThrow();s.battery.initialSoc=.8;s.overheadKW=NaN;expect(()=>simulateOperations(s)).toThrow();s.overheadKW=100;
  s.events=[{id:'a',kind:'it-demand',startMin:0,endMin:20,valueKW:500},{id:'b',kind:'it-demand',startMin:10,endMin:25,valueKW:900}];expect(()=>simulateOperations(s)).toThrow('operations-demand-overlap');
 });
});
