import {findCatalogItem} from '../catalog/catalog.ts';
import {hydraulicFluid,hydraulicSettings} from '../hydraulics/network.ts';
import {pipePressureDropKPa,solveHydraulicGraph} from '../hydraulics/solver.ts';
import {DN_BORE_MM,pipeVelocityMs,sizePipeDn} from '../layout/pipes.ts';
import {cduWorldPorts} from '../layout/cduPorts.ts';
import type {EquipmentInstance,Project} from '../model/types.ts';
import type {EnergySettings,PrimaryCircuit} from './types.ts';
import type {HydraulicFluid,HydraulicGraph,HydraulicSolution} from '../hydraulics/types.ts';
/** Bracketed fallback for this one-pump/parallel-branch topology near pump shutoff. Same pressure laws as the nodal solver. */
function bracketedPrimary(graph:HydraulicGraph,fluid:HydraulicFluid):HydraulicSolution {
 const pump=graph.edges.find(e=>e.kind==='pump')!,trunks=graph.edges.filter(e=>e.id.endsWith('-trunk'));
 const branches=graph.edges.filter(e=>e.kind==='heat-exchanger').map(hx=>({hx,supply:graph.edges.find(e=>e.to===hx.from&&e.kind==='pipe')!,ret:graph.edges.find(e=>e.from===hx.to&&e.kind==='pipe')!}));
 const drop=(q:number,e:typeof trunks[number])=>pipePressureDropKPa(q,e.lengthM!,e.dnMM!,fluid,e.minorK);
 const h0=pump.shutoffKPa!*(pump.speed??1)**2,k=(pump.shutoffKPa!-pump.referenceDpKPa!)/pump.referenceFlowLpm!**2;
 const branchQ=(dp:number,b:typeof branches[number])=>{
  if(b.hx.disabled||dp<=0)return 0;let lo=0,hi=pump.referenceFlowLpm!*4;
  for(let i=0;i<42;i++){const q=(lo+hi)/2,loss=drop(q,b.supply)+drop(q,b.ret)+b.hx.referenceDpKPa!*(q/b.hx.referenceFlowLpm!)**2;if(loss>dp)hi=q;else lo=q;}
  return (lo+hi)/2;
 };
 let lo=0,hi=Math.sqrt(h0/k),q=0,qs:number[]=branches.map(()=>0);
 for(let i=0;i<60;i++){q=(lo+hi)/2;const available=h0-k*q*q-trunks.reduce((s,e)=>s+drop(q,e),0);qs=branches.map(b=>branchQ(available,b));if(qs.reduce((a,b)=>a+b,0)>q)lo=q;else hi=q;}
 const pressureKPa=graph.nodes.map(()=>0),flowLpm=graph.edges.map(()=>0);pressureKPa[1]=h0-k*q*q;pressureKPa[2]=pressureKPa[1]-drop(q,trunks[0]);pressureKPa[3]=drop(q,trunks[1]);
 for(const [i,b] of branches.entries()){pressureKPa[b.hx.from]=pressureKPa[2]-drop(qs[i],b.supply);pressureKPa[b.hx.to]=pressureKPa[3]+drop(qs[i],b.ret);for(const e of [b.supply,b.hx,b.ret])flowLpm[graph.edges.indexOf(e)]=qs[i];}
 flowLpm[graph.edges.indexOf(pump)]=q;for(const e of trunks)flowLpm[graph.edges.indexOf(e)]=q;
 graph.nodes.forEach(({position},i)=>{pressureKPa[i]-=fluid.densityKgM3*9.80665*position.z/1000;});
 const residual=graph.nodes.map(()=>0);graph.edges.forEach((e,i)=>{residual[e.from]+=flowLpm[i];residual[e.to]-=flowLpm[i];});const maxMassResidualLpm=Math.max(...residual.map(Math.abs));
 return {flowLpm,pressureKPa,components:[graph.nodes.map((_,i)=>i)],activeNodes:graph.nodes.map(()=>true),converged:maxMassResidualLpm<.005,iterations:60,maxMassResidualLpm};
}
function primaryEquipment(project:Project,hallId:string,kind:'fws'|'chw') {
 return project.equipment.filter(e=>e.hallId===hallId&&(kind==='fws'?findCatalogItem(e.catalogId)?.category==='cdu':['crah','fan-wall'].includes(findCatalogItem(e.catalogId)?.category??'')));
}

function referenceFlow(project:Project,equipment:EquipmentInstance,kind:'fws'|'chw') {
 const capacity=findCatalogItem(equipment.catalogId)?.capacity;
 const delta=kind==='fws'?Math.max(2,project.cooling.fwsReturnC-project.cooling.fwsSupplyC):6;
 return capacity?.liquidFlowLpm??(capacity?.coolingKW??0)*60/(.997*4.18*delta);
}

/** Separate trunks when the sum of design branch flows exceeds the available pipe sizes. */
export function primaryCircuits(project:Project,hallId:string,kind:'fws'|'chw',settings:EnergySettings):PrimaryCircuit[] {
 const equipment=primaryEquipment(project,hallId,kind).sort((a,b)=>a.position.x-b.position.x||a.position.y-b.position.y||a.id.localeCompare(b.id));
 if(settings.primaryDnMM) return [primaryCircuit(project,hallId,kind,settings,equipment)];
 const largestDn=DN_BORE_MM.at(-1)![0];
 const limitLpm=2/pipeVelocityMs(1,largestDn);
 const groups:EquipmentInstance[][]=[[]];
 let flow=0;
 for(const item of equipment){
  const next=referenceFlow(project,item,kind);
  if(flow+next>limitLpm&&groups.at(-1)!.length){groups.push([]);flow=0;}
  groups.at(-1)!.push(item);flow+=next;
 }
 return groups.map((group,i)=>primaryCircuit(project,hallId,kind,settings,group,groups.length>1?i+1:undefined));
}

/** Equivalent supply/return trunk and parallel equipment branches. */
export function primaryCircuit(project:Project,hallId:string,kind:'fws'|'chw',settings:EnergySettings,equipment=primaryEquipment(project,hallId,kind),group?:number):PrimaryCircuit {
 const hall=project.halls.find(h=>h.id===hallId)!;
 const fluid=hydraulicFluid(hydraulicSettings()),graph:PrimaryCircuit['graph']={nodes:[],edges:[]};
 const node=(id:string,x:number,y:number,z=0)=>{graph.nodes.push({id,position:{x,y,z}});return graph.nodes.length-1;};
 node('plant-return',0,1);node('plant-supply',0,0);node('hall-supply',1,0);node('hall-return',1,1);
 const refs=equipment.map(e=>({e,q:referenceFlow(project,e,kind)}));
 const nominal=refs.reduce((s,r)=>s+r.q,0),dn=settings.primaryDnMM||sizePipeDn(nominal);
 if(equipment.length)graph.edges.push({id:'plant-pump',from:0,to:1,kind:'pump',referenceFlowLpm:Math.max(1,nominal),referenceDpKPa:settings.primaryPumpDpKPa,shutoffKPa:settings.primaryPumpDpKPa*1.33,speed:settings.primaryPumpSpeedPct/100,disabled:settings.primaryPumpSpeedPct===0});
 for(const [id,from,to] of [['supply-trunk',1,2],['return-trunk',3,0]] as const)graph.edges.push({id,kind:'pipe',from,to,lengthM:Math.max(.01,settings.primaryLengthM/2),dnMM:dn,minorK:settings.primaryMinorK/2});
 for(const [i,{e,q}] of refs.entries()){
  const item=findCatalogItem(e.catalogId);
  const connections=kind==='fws'?item?.cdu?.pipeConnections:undefined;
  const ports=connections&&item?cduWorldPorts(e,item.dims,connections):[];
  const supply=ports.find(port=>port.id==='fws-supply')?.tip,ret=ports.find(port=>port.id==='fws-return')?.tip;
  const inlet=node(`${e.id}:in`,supply?.x??2+i,supply?.y??0,supply?.z);
  const outlet=node(`${e.id}:out`,ret?.x??2+i,ret?.y??1,ret?.z);
  // Manhattan length from a hall-side plant connection; no claimed wall/roof penetrations or construction clearances.
  const length=(point:{x:number;y:number;z?:number})=>Math.max(2,Math.abs(hall.width-point.x)+Math.abs(hall.depth/2-point.y)+(point.z??0));
  const branch=settings.primaryBranchDnMM||sizePipeDn(q);
  graph.edges.push({id:`${e.id}:supply`,from:2,to:inlet,kind:'pipe',lengthM:length(supply??e.position),dnMM:branch,minorK:2},
   {id:`${e.id}:hx`,from:inlet,to:outlet,kind:'heat-exchanger',equipmentId:e.id,referenceFlowLpm:Math.max(.01,q),referenceDpKPa:settings.hxDpKPa,disabled:kind==='fws'&&(project.cooling.hydraulics?.offlineCduIds??[]).includes(e.id)},
   {id:`${e.id}:return`,from:outlet,to:3,kind:'pipe',lengthM:length(ret??e.position),dnMM:branch,minorK:2});
 }
 let solution=solveHydraulicGraph(graph,fluid);
 if(!solution.converged&&graph.edges.some(e=>e.kind==='pump'&&!e.disabled))solution=bracketedPrimary(graph,fluid);
 const pump=graph.edges.findIndex(e=>e.kind==='pump'),flowLpm=pump<0?0:Math.max(0,solution.flowLpm[pump]),dpKPa=pump<0?0:Math.max(0,solution.pressureKPa[1]-solution.pressureKPa[0]);
 return {id:`${hallId}:${kind}${group?`:${group}`:''}`,hallId,kind,group,graph,solution,flowLpm,dpKPa,pumpKW:flowLpm*dpKPa/60000/settings.primaryEfficiency,
  branches:graph.edges.flatMap((e,i)=>e.kind==='heat-exchanger'?[{equipmentId:e.equipmentId!,flowLpm:Math.abs(solution.flowLpm[i]),referenceFlowLpm:e.referenceFlowLpm!,dpKPa:Math.abs(solution.pressureKPa[e.from]-solution.pressureKPa[e.to])}]:[])};
}
