import { heliosCapacityFixture } from './fixtures/heliosCapacity.ts';
import {describe,expect,it} from 'vitest';
import {analyzeHydraulics,buildHydraulicGraph,createGpuExampleProject,DEFAULT_HYDRAULIC_SETTINGS,heatExchangerConductance,hydraulicFluid,hydraulicSettings,pipePressureDropKPa,solveHydraulicGraph,type HydraulicGraph} from '../src/index.ts';
import {transportTemperatures} from '../src/hydraulics/thermal.ts';
const fluid=hydraulicFluid(hydraulicSettings());
const simple=(resistances=[100]):HydraulicGraph=>({nodes:[{id:'return',position:{x:0,y:0,z:0}},{id:'supply',position:{x:1,y:0,z:0}}],edges:[
 {id:'pump',kind:'pump',from:0,to:1,referenceFlowLpm:1000,referenceDpKPa:100,shutoffKPa:133,speed:1},
 ...resistances.map((dp,i)=>({id:`rack-${i}`,equipmentId:`rack-${i}`,kind:'rack' as const,from:1,to:0,referenceFlowLpm:1000,referenceDpKPa:dp})),
]});
describe('hydraulic network physics',()=>{
 it('matches the independent quadratic pump / rack operating point',()=>{
  const graph=simple([40]),solved=solveHydraulicGraph(graph,fluid);
  const q=Math.sqrt(133/(33/1000**2+40/1000**2));
  expect(solved.converged).toBe(true);expect(solved.flowLpm[0]).toBeCloseTo(q,2);
  expect(solved.pressureKPa[1]).toBeCloseTo(40*(q/1000)**2,3);expect(solved.maxMassResidualLpm).toBeLessThan(.005);
 });
 it('balances unequal parallel branches, including their nonlinear flow ratio',()=>{
  const solved=solveHydraulicGraph(simple([100,400]),fluid);
  expect(solved.converged).toBe(true);expect(solved.flowLpm[1]/solved.flowLpm[2]).toBeCloseTo(2,6);
  expect(Math.abs(solved.flowLpm[0]-solved.flowLpm[1]-solved.flowLpm[2])).toBeLessThan(.005);
 });
 it('agrees with Hagen–Poiseuille in laminar flow and preserves signed losses',()=>{
  const f={...fluid,viscosityPaS:.01},q=.1/60000,d=.01,L=3;
  const expected=128*f.viscosityPaS*L*q/(Math.PI*d**4)/1000;
  expect(pipePressureDropKPa(.1,L,10,f)).toBeCloseTo(expected,9);
  expect(pipePressureDropKPa(-.1,L,10,f)).toBeCloseTo(-expected,9);
  expect(pipePressureDropKPa(100,10,50,fluid)).toBeGreaterThan(pipePressureDropKPa(100,10,100,fluid));
 });
 it('has no circulation with all pumps offline and no circulation through a closed valve',()=>{
  const offline=simple();offline.edges[0].disabled=true;
  const solved=solveHydraulicGraph(offline,fluid);expect(solved.flowLpm).toEqual([0,0]);expect(solved.converged).toBe(true);
  const closed=simple();closed.edges[1].disabled=true;const stopped=solveHydraulicGraph(closed,fluid);
  expect(stopped.converged).toBe(true);expect(stopped.flowLpm[0]).toBeLessThan(.005);expect(stopped.flowLpm[1]).toBe(0);
 });
 it('handles elevation head without changing a closed loop operating point',()=>{
  const graph=simple();graph.nodes.push({id:'upper',position:{x:1,y:0,z:3}});
  graph.edges[1].from=2;graph.nodes[0].position.z=3;
  graph.edges.push({id:'riser',from:1,to:2,kind:'pipe',lengthM:3,dnMM:100});
  // Pump ports have equal elevation; return node is set back to ground via a second pipe.
  graph.nodes[0].position.z=0;graph.nodes.push({id:'upper-return',position:{x:0,y:0,z:3}});graph.edges[1].to=3;
  graph.edges.push({id:'return-drop',from:3,to:0,kind:'pipe',lengthM:3,dnMM:100});
  const elevated=solveHydraulicGraph(graph,fluid),flat=structuredClone(graph);flat.nodes.forEach(n=>n.position.z=0);
  const ground=solveHydraulicGraph(flat,fluid);
  expect(elevated.converged).toBe(true);expect(elevated.flowLpm[0]).toBeCloseTo(ground.flowLpm[0],2);
  expect(ground.pressureKPa[2]-elevated.pressureKPa[2]).toBeCloseTo(fluid.densityKgM3*9.80665*3/1000,3);
 });
 it('cancels hydrostatic head across vertically offset rack and pump ports and avoids spread stack limits on large graphs',()=>{
  const offsetGraph:HydraulicGraph={
   nodes:[{id:'r-ret',position:{x:0,y:0,z:0.5}},{id:'r-sup',position:{x:1,y:0,z:2.5}}],
   edges:[
    {id:'pump',kind:'pump',from:0,to:1,referenceFlowLpm:1000,referenceDpKPa:100,shutoffKPa:133,speed:0},
    {id:'rack',equipmentId:'rack-0',kind:'rack',from:1,to:0,referenceFlowLpm:1000,referenceDpKPa:40},
   ],
  };
  const stopped=solveHydraulicGraph(offsetGraph,fluid);
  expect(stopped.converged).toBe(true);
  expect(stopped.flowLpm[0]).toBe(0);
  expect(stopped.flowLpm[1]).toBe(0);
  offsetGraph.edges[0].speed=1;
  const running=solveHydraulicGraph(offsetGraph,fluid);
  const flat=solveHydraulicGraph(simple([40]),fluid);
  expect(running.converged).toBe(true);
  expect(running.flowLpm[0]).toBeCloseTo(flat.flowLpm[0],4);
 });
 it('mixes branch heat by mass flow and includes dissipated pump work',()=>{
  const graph=simple([100,400]),solved=solveHydraulicGraph(graph,fluid);
  const thermal=transportTemperatures(graph,solved,fluid,[{id:'loop-0',supplyC:30} as any],new Map([['rack-0',100],['rack-1',200]]));
  const q=solved.flowLpm[0],dp=solved.pressureKPa[1],capacity=q*fluid.densityKgM3/1000*fluid.cpKJkgK/60;
  expect(thermal.converged).toBe(true);expect(thermal.temperature[0]).toBeCloseTo(30+(300+q*dp/60000)/capacity,5);
 });
 it('bounds heat exchanger conductance and handles equal capacity rates',()=>{
  expect(heatExchangerConductance(100,100,100)).toBeCloseTo(50,9);
  expect(heatExchangerConductance(1e6,50,100)).toBeCloseTo(50,9);
  expect(heatExchangerConductance(0,50,100)).toBe(0);
 });
 it('rejects nonfinite / nonphysical inputs and sets explicit glycol viscosity',()=>{
  expect(()=>hydraulicSettings({pumpSpeedPct:NaN})).toThrow();expect(()=>hydraulicSettings({pumpEfficiency:0})).toThrow();
  expect(hydraulicSettings({fluid:'pg25'}).viscosityMPaS).toBe(2.3);
 });
});
describe('routed Helios study',()=>{
 const project=()=>heliosCapacityFixture();
 it('uses real branches and conserves flow and heat in every independent CDU loop',()=>{
  const p=project(),result=analyzeHydraulics(p,p.halls[0].id);
  expect(result.racks).toHaveLength(12);expect(result.loops).toHaveLength(4);expect(result.converged).toBe(true);
  expect(result.maxMassResidualLpm).toBeLessThan(.005);
  expect(result.racks.every(r=>r.flowLpm>0&&r.returnC!>r.supplyC!)).toBe(true);
  expect(result.totalFlowLpm).toBeCloseTo(result.racks.reduce((s,r)=>s+r.flowLpm,0),1);
  for(const loop of result.loops){expect(Math.abs(loop.heatBalanceResidualKW!)).toBeLessThan(1e-8);expect(loop.uncooledHeatKW).toBe(0);}
  expect(result.pipes.every(pipe=>pipe.segments.length>0)).toBe(true);
  const row=result.pipes.find(pipe=>pipe.runId.endsWith(':row'))!;
  expect(new Set(row.segments.map(s=>Math.round(s.flowLpm))).size).toBeGreaterThan(1);
 });
 it('flags a rack coolant supply above the catalog ceiling while return remains below its ceiling',()=>{
  const p=project();
  p.cooling.tcsSupplyC=41;
  const result=analyzeHydraulics(p,p.halls[0].id);
  expect(result.racks.every(rack=>rack.maxSupplyC===40 && rack.supplyC!>40 && rack.returnC!<65)).toBe(true);
  expect(result.racks.every(rack=>rack.status==='thermal-limit')).toBe(true);
  expect(result.warnings.find(warning=>warning.code==='temperature')?.count).toBe(result.racks.length);
  expect(result.pipes.flatMap(pipe=>pipe.segments).filter(segment=>segment.flowLpm>1e-4)
   .every(segment=>segment.status==='check')).toBe(true);
 });
 it('isolates a failed CDU group without affecting other groups',()=>{
  const p=project(),hall=p.halls[0].id,normal=analyzeHydraulics(p,hall),first=normal.loops[0];
  const failed=analyzeHydraulics(p,hall,{offlineCduIds:first.cduIds});
  expect(failed.converged).toBe(true);
  for(const rack of failed.racks){if(first.rackIds.includes(rack.equipmentId)){expect(rack.status).toBe('isolated');expect(rack.returnC).toBeNull();}
   else expect(rack.flowLpm).toBeCloseTo(normal.racks.find(r=>r.equipmentId===rack.equipmentId)!.flowLpm,1);}
  expect(failed.loops.find(l=>l.rackIds.includes(first.rackIds[0]))!.uncooledHeatKW).toBeCloseTo(first.heatKW,5);
 });
 it('does not invent a safe temperature for stopped circulation or insufficient CDU capacity',()=>{
  const p=project(),hall=p.halls[0].id,normal=analyzeHydraulics(p,hall);
  const off=analyzeHydraulics(p,hall,{offlineCduIds:normal.pumps.map(p=>p.equipmentId)});
  expect(off.totalFlowLpm).toBe(0);expect(off.racks.every(r=>r.supplyC===null&&r.returnC===null)).toBe(true);
  expect(new Set(off.pipes.flatMap(pipe=>pipe.segments.map(segment=>segment.status)))).toEqual(new Set(['no-flow']));
  p.cooling.fwsReturnC=p.cooling.fwsSupplyC+.01;const limited=analyzeHydraulics(p,hall);
  expect(limited.loops.every(l=>l.thermalStatus==='over-capacity'&&l.returnC===null&&l.uncooledHeatKW>0)).toBe(true);
 });
 it('redistributes flow after a rack valve closes and detects unconnected liquid racks',()=>{
  const p=project(),hall=p.halls[0].id,normal=analyzeHydraulics(p,hall),rack=normal.racks[0];
  const closed=analyzeHydraulics(p,hall,{closedRackIds:[rack.equipmentId]});
  expect(closed.converged).toBe(true);expect(closed.racks[0]).toMatchObject({status:'closed',flowLpm:0,returnC:null});
  expect(closed.racks[1].flowLpm).toBeGreaterThan(normal.racks[1].flowLpm);
  p.equipment=p.equipment.filter(e=>!normal.pumps.some(p=>p.equipmentId===e.id));const unconnected=analyzeHydraulics(p,hall);
  expect(unconnected.racks).toHaveLength(12);expect(unconnected.racks.every(r=>r.status==='isolated')).toBe(true);
 });
 it('uses study diameter overrides without mutating the physical design',()=>{
  const p=project(),before=JSON.stringify(p),hall=p.halls[0].id;
  const narrow=analyzeHydraulics(p,hall,{headerDnMM:40,branchDnMM:20}),wide=analyzeHydraulics(p,hall,{headerDnMM:100,branchDnMM:50});
  expect(narrow.converged).toBe(true);expect(wide.converged).toBe(true);expect(wide.totalFlowLpm).toBeGreaterThan(narrow.totalFlowLpm);
  expect(JSON.stringify(p)).toBe(before);
  const {graph}=buildHydraulicGraph(p,hall,{...DEFAULT_HYDRAULIC_SETTINGS});expect(graph.edges.filter(e=>e.kind==='rack')).toHaveLength(12);
  const spans=graph.edges.filter(e=>e.kind==='pipe').map(e=>[e.from,e.to].sort((a,b)=>a-b).join('|'));
  expect(new Set(spans).size).toBe(spans.length); // retraced CDU links must not add parallel hydraulic capacity
 });
});

describe('Helios example cooling zones', () => {
 it.each([{gpus: 1008, zones: 1, racksPerZone: 14}, {gpus: 6912, zones: 8, racksPerZone: 12}])(
  'uses the generated operating and reserve layout at $gpus GPUs', ({gpus, zones, racksPerZone}) => {
   const project = createGpuExampleProject('helios-mi455x', gpus);
   const hall = project.halls[0].id;
   const normal = analyzeHydraulics(project, hall);
   expect(normal.loops).toHaveLength(zones);
   expect(normal.settings.offlineCduIds).toHaveLength(zones);
   expect(normal.pumps).toHaveLength(zones * 4);
   const equipment = new Map(project.equipment.map(item => [item.id, item]));
   const zoneByCdu = (id: string) => equipment.get(id)?.meta?.coolingZone;
   for (const loop of normal.loops) {
    expect(loop.rackIds).toHaveLength(racksPerZone);
    expect(loop.cduIds).toHaveLength(3);
    expect(normal.settings.offlineCduIds.filter(id => zoneByCdu(id) === zoneByCdu(loop.cduIds[0]))).toHaveLength(1);
   }
   const stopped = normal.loops[0].cduIds[0];
   const standby = normal.settings.offlineCduIds.find(id => zoneByCdu(id) === zoneByCdu(stopped));
   const transferred = analyzeHydraulics(project, hall, {
    offlineCduIds: [...normal.settings.offlineCduIds.filter(id => id !== standby), stopped],
   });
   for (const study of [normal, transferred]) {
    expect(study.converged).toBe(true);
    expect(study.warnings).toEqual([]);
    expect(study.racks.every(rack => rack.flowRatio >= 1)).toBe(true);
    expect(study.loops.every(loop => loop.uncooledHeatKW === 0)).toBe(true);
   }
   expect(transferred.pumps.find(pump => pump.equipmentId === stopped)?.offline).toBe(true);
   expect(transferred.pumps.find(pump => pump.equipmentId === standby)?.flowLpm).toBeGreaterThan(0);
  }, 20_000,
 );
});
