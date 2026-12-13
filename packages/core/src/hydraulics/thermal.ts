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
 const n=temperature.length;
 // Kahn topological ordering solves acyclic flow chains of any length in a single sweep;
 // cyclic components fall back to alternating forward/backward Gauss-Seidel sweeps.
 const inDeg=new Int32Array(n);
 const outgoing:number[][]=Array.from({length:n},()=>[]);
 for(let i=0;i<n;i++){
  if(fixed.has(i)||temperature[i]===null)continue;
  for(const edge of incoming[i]){
   inDeg[i]++;
   outgoing[edge.from].push(i);
  }
 }
 const topoOrder:number[]=[];
 for(let i=0;i<n;i++)if(inDeg[i]===0)topoOrder.push(i);
 for(let h=0;h<topoOrder.length;h++){
  const u=topoOrder[h];
  for(const v of outgoing[u])if(--inDeg[v]===0)topoOrder.push(v);
 }
 const cyclicNodes:number[]=[];
 if(topoOrder.length<n){for(let i=0;i<n;i++)if(inDeg[i]>0)cyclicNodes.push(i);}
 const relax=(i:number)=>{
  if(fixed.has(i)||temperature[i]===null||!incoming[i].length)return 0;
  let energy=0,flow=0;for(const edge of incoming[i]){const t=temperature[edge.from];if(t!==null){energy+=edge.flow*(t+edge.rise);flow+=edge.flow;}}
  if(!flow)return 0;const next=energy/flow;const diff=Math.abs(next-temperature[i]!);temperature[i]=next;return diff;
 };
 // Single exact pass along the DAG portion
 for(const i of topoOrder)relax(i);
 let residualC=0,iterations=1;
 if(cyclicNodes.length){
  residualC=Infinity;
  for(iterations=0;iterations<500;iterations++){
   residualC=0;
   const forward=iterations%2===0;
   for(let k=0;k<cyclicNodes.length;k++){
    const i=cyclicNodes[forward?k:cyclicNodes.length-1-k];
    const diff=relax(i);
    if(diff>residualC)residualC=diff;
   }
   // Propagate updated cyclic temperatures into any downstream DAG nodes
   if(residualC<1e-7){for(const i of topoOrder)relax(i);break;}
  }
 }
 return {temperature,residualC,iterations,converged:residualC<1e-6};
}
