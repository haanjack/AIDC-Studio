import type {HydraulicFluid,HydraulicGraph,HydraulicLoopResult,HydraulicSolution} from './types.ts';
import {pipePressureDropKPa} from './solver.ts';
/** Adiabatic pipe transport, rack heat addition and perfect junction mixing. CDU outlets are the loop thermal boundary. */
export function transportTemperatures(graph:HydraulicGraph,solution:HydraulicSolution,fluid:HydraulicFluid,loops:HydraulicLoopResult[],rackHeat:Map<string,number>) {
 const componentOf=new Map<number,number>();solution.components.forEach((nodes,i)=>nodes.forEach(node=>componentOf.set(node,i)));
 const loopByComponent=new Map(loops.map(loop=>[Number(loop.id.slice(5)),loop]));
 const rhoG=fluid.densityKgM3*9.80665/1000;
 const temperature:(number|null)[]=graph.nodes.map((_,i)=>loopByComponent.get(componentOf.get(i)!)?.supplyC??null),fixed=new Set<number>();
 graph.edges.forEach((edge,i)=>{if(edge.kind==='pump'&&!edge.disabled&&Math.abs(solution.flowLpm[i])>1e-4)fixed.add(edge.to);});
 const incoming:{from:number;flow:number;rise:number}[][]=Array.from({length:graph.nodes.length},()=>[]);
 graph.edges.forEach((edge,i)=>{
  const q=solution.flowLpm[i];if(Math.abs(q)<1e-4||edge.kind==='pump')return;
  const from=q>0?edge.from:edge.to,to=q>0?edge.to:edge.from;
  const hydro=rhoG*(graph.nodes[edge.to].position.z-graph.nodes[edge.from].position.z);
  const friction=edge.kind==='pipe'?Math.abs(pipePressureDropKPa(q,edge.lengthM!,edge.dnMM!,fluid,edge.minorK)):Math.abs(solution.pressureKPa[edge.from]-solution.pressureKPa[edge.to]-hydro);
  const heat=(edge.kind==='rack'?(rackHeat.get(edge.equipmentId!)??0):0)+Math.abs(q)*friction/60000;
  incoming[to].push({from,flow:Math.abs(q),rise:heat*60/(Math.abs(q)*fluid.densityKgM3/1000*fluid.cpKJkgK)});
 });
 let residualC=Infinity,iterations=0;
 for(;iterations<500;iterations++){
  residualC=0;
  for(let i=0;i<temperature.length;i++){
   if(fixed.has(i)||temperature[i]===null||!incoming[i].length)continue;
   let energy=0,flow=0;for(const edge of incoming[i]){const t=temperature[edge.from];if(t!==null){energy+=edge.flow*(t+edge.rise);flow+=edge.flow;}}
   if(!flow)continue;const next=energy/flow;residualC=Math.max(residualC,Math.abs(next-temperature[i]!));temperature[i]=next;
  }
  if(residualC<1e-7)break;
 }
 return {temperature,residualC,iterations,converged:residualC<1e-6};
}
