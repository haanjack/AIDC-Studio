import {findCatalogItem} from '../catalog/catalog.ts';
import {resolveCatalog,withCatalog} from '../catalog/registry.ts';
import {pipeVelocityMs} from '../layout/pipes.ts';
import type {CatalogItem,Project} from '../model/types.ts';
import {buildHydraulicGraph,hydraulicFluid,hydraulicSettings,rackReference} from './network.ts';
import {transportTemperatures} from './thermal.ts';
import {pipePressureDropKPa,solveHydraulicGraph} from './solver.ts';
import type {HydraulicResult,HydraulicSettings,HydraulicLoopResult,HydraulicPipeStatus} from './types.ts';
export * from './references.ts';export * from './types.ts';export * from './solver.ts';export {DEFAULT_HYDRAULIC_SETTINGS,hydraulicSettings,hydraulicFluid,buildHydraulicGraph} from './network.ts';
const cduRatedKW = (item: CatalogItem) => item.cdu?.ratedKW ?? item.capacity?.coolingKW ?? 0;
const cduNominalPrimaryLpm = (item: CatalogItem) => item.capacity?.liquidFlowLpm ?? cduRatedKW(item) * 1.5;
const primaryCapacityKWK = (flowLpm: number) => flowLpm * .997 * 4.18 / 60;
const pipeVelocityLimitMs = 2.4;

/** Facility-side heat limit at the specified water temperature rise. */
export function cduPrimaryCapacityKW(item: CatalogItem, cooling: Pick<Project['cooling'], 'fwsSupplyC' | 'fwsReturnC'>, flowLpm = cduNominalPrimaryLpm(item)) {
 return Math.min(cduRatedKW(item), primaryCapacityKWK(flowLpm) * Math.max(0, cooling.fwsReturnC - cooling.fwsSupplyC));
}
/** Counter-flow epsilon-NTU conductance (kW/K). UA inferred from catalogue Q / rated approach at equal nominal capacities. */
export function heatExchangerConductance(uaKWK:number,hotCapacityKWK:number,coldCapacityKWK:number):number {
 if(Math.min(uaKWK,hotCapacityKWK,coldCapacityKWK)<=0)return 0;
 const min=Math.min(hotCapacityKWK,coldCapacityKWK),ratio=min/Math.max(hotCapacityKWK,coldCapacityKWK),ntu=uaKWK/min;
 const exp=Math.exp(-ntu*(1-ratio)),epsilon=Math.abs(1-ratio)<1e-8?ntu/(1+ntu):(1-exp)/(1-ratio*exp);
 return epsilon*min;
}
/** Reuses catalogue resolution already active in an analysis worker, including its user library. */
export function simulateHydraulics(project:Project,hallId:string,input:HydraulicSettings=project.cooling.hydraulics??{}):HydraulicResult {
 return evaluateHydraulics(project,prepareHydraulics(project,hallId,input));
}
/** Fixed-speed hydraulic operating point is independent of load and the thermal boundary (constant fluid properties). */
export function prepareHydraulics(project:Project,hallId:string,input:HydraulicSettings={}) {
 const settings=hydraulicSettings({...project.cooling.hydraulics,...input}),fluid=hydraulicFluid(settings),network=buildHydraulicGraph(project,hallId,settings);
 return {hallId,settings,fluid,...network,solution:solveHydraulicGraph(network.graph,fluid)};
}
/** Re-evaluate heat transport at the same operating point; an explicit primary flow replaces the nominal FWS assumption. */
export function evaluateHydraulics(project:Project,prepared:ReturnType<typeof prepareHydraulics>,primaryFlows?:ReadonlyMap<string,number>,options:{includePipes?:boolean}={}):HydraulicResult {
 const {hallId,settings,fluid,graph,network,unmappedRackIds,solution}=prepared;
 const equipment=new Map(project.equipment.map(e=>[e.id,e]));
 const references=new Map<string,ReturnType<typeof rackReference>>();
 const reference=(id:string)=>{let r=references.get(id);if(!r){r=rackReference(project,id,fluid,equipment.get(id));references.set(id,r);}return r;};
 const rhoG=fluid.densityKgM3*9.80665/1000;
 const edgeHydro=(e:typeof graph.edges[number])=>rhoG*(graph.nodes[e.to].position.z-graph.nodes[e.from].position.z);
 const pumps=graph.edges.flatMap((e,i)=>{
  if(e.kind!=='pump')return [];
  const q=Math.max(0,solution.flowLpm[i]),dp=Math.max(0,solution.pressureKPa[e.to]-solution.pressureKPa[e.from]+edgeHydro(e));
  const power=q*dp/60000;
  return [{equipmentId:e.equipmentId!,tag:equipment.get(e.equipmentId!)!.tag,flowLpm:q,externalDpKPa:dp,hydraulicKW:power,estimatedInputKW:power/settings.pumpEfficiency,offline:!!e.disabled}];
 });
 const pumpById=new Map(pumps.map(p=>[p.equipmentId,p]));
 const componentOf=new Map<number,number>();solution.components.forEach((component,i)=>component.forEach(node=>componentOf.set(node,i)));
 const rackEdgesByComp=new Map<number,{e:typeof graph.edges[number];i:number}[]>();
 const pumpEdgesByComp=new Map<number,typeof graph.edges[number][]>();
 graph.edges.forEach((e,i)=>{
  const ci=componentOf.get(e.from);if(ci===undefined)return;
  if(e.kind==='rack'){let list=rackEdgesByComp.get(ci);if(!list){list=[];rackEdgesByComp.set(ci,list);}list.push({e,i});}
  else if(e.kind==='pump'&&!e.disabled){let list=pumpEdgesByComp.get(ci);if(!list){list=[];pumpEdgesByComp.set(ci,list);}list.push(e);}
 });
 const loops:HydraulicLoopResult[]=[];
 const loopByRackId=new Map<string,HydraulicLoopResult>();
 for(const [ci] of solution.components.entries()){
  const compRacks=rackEdgesByComp.get(ci);if(!compRacks?.length)continue;
  const pumpEdges=pumpEdgesByComp.get(ci)??[];
  const rackIds=compRacks.map(({e})=>e.equipmentId!),cduIds=pumpEdges.map(e=>e.equipmentId!),loopPumps=cduIds.flatMap(id=>{const p=pumpById.get(id);return p?[p]:[];});
  const flowing=compRacks.filter(({e,i})=>!e.disabled&&Math.abs(solution.flowLpm[i])>1e-4);
  const rackHeat=flowing.reduce((sum,{e})=>sum+reference(e.equipmentId!).heatKW,0);
  const heatKW=compRacks.reduce((sum,{e})=>sum+reference(e.equipmentId!).heatKW,0);
  const pumpHeatKW=loopPumps.reduce((sum,p)=>sum+p.hydraulicKW,0),transportedHeatKW=rackHeat+pumpHeatKW;
  const flowLpm=loopPumps.reduce((sum,p)=>sum+p.flowLpm,0),capacity=flowLpm*fluid.densityKgM3/1000*fluid.cpKJkgK/60;
  let capacityKW=0,conductance=0;
  for(const pump of loopPumps){if(pump.flowLpm<1e-4)continue;const item=findCatalogItem(equipment.get(pump.equipmentId)!.catalogId)!;
   const rated=cduRatedKW(item),approach=item.cdu?.ratedApproachK??5;
   const primaryFlow=primaryFlows ? primaryFlows.get(pump.equipmentId) ?? 0 : cduNominalPrimaryLpm(item);
   const primary=primaryCapacityKWK(primaryFlow),secondary=pump.flowLpm*fluid.densityKgM3/1000*fluid.cpKJkgK/60;
   capacityKW+=cduPrimaryCapacityKW(item,project.cooling,primaryFlow);conductance+=heatExchangerConductance(rated/Math.max(.1,approach),secondary,primary);
  }
  const noFlow=capacity<1e-8||conductance<1e-8,over=transportedHeatKW>capacityKW+1e-6;
  const minimumSupply=noFlow?null:project.cooling.fwsSupplyC+transportedHeatKW/conductance-transportedHeatKW/capacity;
  const supplyC=noFlow||over?null:Math.max(project.cooling.tcsSupplyC,minimumSupply!),returnC=supplyC===null?null:supplyC+transportedHeatKW/capacity;
  const loop:HydraulicLoopResult={id:`loop-${ci}`,rackIds,cduIds,heatKW,transportedHeatKW,uncooledHeatKW:heatKW-rackHeat+Math.max(0,transportedHeatKW-capacityKW),flowLpm,supplyC,returnC,capacityKW,
   thermalStatus:noFlow?'no-flow':over?'over-capacity':supplyC!>project.cooling.tcsSupplyC+1?'warm-supply':'ok',
   heatBalanceResidualKW:supplyC===null||returnC===null?null:transportedHeatKW-capacity*(returnC-supplyC)};
  loops.push(loop);
  for(const rid of rackIds)loopByRackId.set(rid,loop);
 }
 const transported=transportTemperatures(graph,solution,fluid,loops,new Map(graph.edges.filter(e=>e.kind==='rack').map(e=>[e.equipmentId!,reference(e.equipmentId!).heatKW])));
 const rackEdges=new Map(graph.edges.flatMap((e,i)=>e.kind==='rack'?[[e.equipmentId!,{e,i}] as const]:[]));
 const rackIds=[...rackEdges.keys(),...unmappedRackIds];
 const racks:HydraulicResult['racks']=rackIds.map(id=>{
  const ref=reference(id),entry=rackEdges.get(id),q=entry?Math.abs(solution.flowLpm[entry.i]):0;
  const loop=loopByRackId.get(id),supplyC=q>1e-4&&entry?transported.temperature[entry.e.from]:null;
  const ratio=ref.requiredFlowLpm>0?q/ref.requiredFlowLpm:1;
  const returnC=q>1e-4&&entry?transported.temperature[entry.e.to]:null;
  const maxSupplyC=ref.item.cooling?.maxCoolantSupplyC;
  const maxReturnC=ref.item.liquidInterface?.maxFluidC??65;
  const overTemperature=(supplyC!==null&&maxSupplyC!==undefined&&supplyC>maxSupplyC)
   ||(returnC!==null&&returnC>maxReturnC);
  return {equipmentId:id,tag:ref.equipment.tag,podId:ref.equipment.podId,heatKW:ref.heatKW,requiredFlowLpm:ref.requiredFlowLpm,flowLpm:q,flowRatio:ratio,
   dpKPa:entry?Math.abs(solution.pressureKPa[entry.e.from]-solution.pressureKPa[entry.e.to]-edgeHydro(entry.e)):0,supplyC,
   returnC,maxSupplyC,maxReturnC,
   status:settings.closedRackIds.includes(id)?'closed':!entry||q<1e-4?'isolated':overTemperature||loop?.thermalStatus==='over-capacity'?'thermal-limit':ratio<.95?'low-flow':'ok'};
 });
 const edgeIndexesByRun=new Map<string,number[]>();
 graph.edges.forEach((e,i)=>{for(const id of e.runIds??[]){let list=edgeIndexesByRun.get(id);if(!list){list=[];edgeIndexesByRun.set(id,list);}list.push(i);}});
 // Follow idle branches in a circuit that still has an enabled pump.
 // An entire de-energized circuit is a loss of circulation.
 const offlineConnections=new Set<number>();
 if(options.includePipes!==false&&settings.offlineCduIds.length){
  const incident=new Map<number,number[]>();
  const pumpIds=new Set(settings.offlineCduIds);
  const pending:number[]=[];
  graph.edges.forEach((edge,i)=>{
   if(edge.kind==='pump'&&edge.disabled&&pumpIds.has(edge.equipmentId!))pending.push(edge.from,edge.to);
   if(edge.kind!=='pipe'||!solution.activeNodes[edge.from]||Math.abs(solution.flowLpm[i])>=1e-4)return;
   for(const node of [edge.from,edge.to]){
    const edges=incident.get(node)??[];
    edges.push(i);
    incident.set(node,edges);
   }
  });
  const visited=new Set<number>();
  for(let i=0;i<pending.length;i++){
   const node=pending[i];
   if(visited.has(node))continue;
   visited.add(node);
   for(const edgeId of incident.get(node)??[]){
    offlineConnections.add(edgeId);
    const {from,to}=graph.edges[edgeId];
    pending.push(node===from?to:from);
   }
  }
 }
 const loopByComponent=new Map(loops.map(loop=>[Number(loop.id.slice(5)),loop]));
 const rackById=new Map(racks.map(rack=>[rack.equipmentId,rack]));
 const rackNeedsAttention = (rack: HydraulicResult['racks'][number]) =>
  rack.status !== 'ok' && (rack.status !== 'closed' || rack.heatKW > 0);
 const loopsWithRackIssues = new Set(loops.filter(loop => loop.rackIds.some(id => rackNeedsAttention(rackById.get(id)!))));
 const statusByEdge = new Map<number, HydraulicPipeStatus>();
 for (const run of options.includePipes === false ? [] : network.runs) {
  const rack = run.equipmentId ? rackById.get(run.equipmentId) : undefined;
  for (const i of edgeIndexesByRun.get(run.id) ?? []) {
   const edge = graph.edges[i];
   const flow = Math.abs(solution.flowLpm[i]);
   const loop = loopByComponent.get(componentOf.get(edge.from)!);
   let status: HydraulicPipeStatus = 'normal';
   if (!solution.converged || !transported.converged) status = 'unverified';
   else if (offlineConnections.has(i)) status = 'offline-cdu';
   else if (flow < 1e-4) status = 'no-flow';
   else if (pipeVelocityMs(flow, edge.dnMM!) > pipeVelocityLimitMs
    || (loop && loop.thermalStatus !== 'ok')
    || (rack ? rackNeedsAttention(rack) : loop && loopsWithRackIssues.has(loop))) status = 'check';
   if (statusByEdge.get(i) !== 'check') statusByEdge.set(i, status);
  }
 }
 const pipes:HydraulicResult['pipes']=options.includePipes===false?[]:network.runs.map(run=>{
  const indexes=edgeIndexesByRun.get(run.id)??[];
  const q=indexes.length?Math.max(...indexes.map(i=>Math.abs(solution.flowLpm[i]))):0;
  const loop=indexes.length?loopByComponent.get(componentOf.get(graph.edges[indexes[0]].from)!):undefined;
  const rack=run.equipmentId?rackById.get(run.equipmentId):undefined;
  const segments=indexes.map(i=>{const edge=graph.edges[i],flow=solution.flowLpm[i];return {a:graph.nodes[edge.from].position,b:graph.nodes[edge.to].position,dnMM:edge.dnMM!,flowLpm:Math.abs(flow),flowDirection:Math.sign(flow) as -1|0|1,relativePressureKPa:solution.pressureKPa[edge.from],temperatureC:transported.temperature[flow>=0?edge.from:edge.to],velocityMs:pipeVelocityMs(Math.abs(flow),edge.dnMM!),status:statusByEdge.get(i)!,...(offlineConnections.has(i)?{offlineCduConnection:true as const}:{})};});
  return {runId:run.id,...(run.medium?{medium:run.medium}:{}),segments,flowLpm:q,velocityMs:Math.max(0,...segments.map(s=>s.velocityMs)),frictionDpKPa:indexes.reduce((sum,i)=>{const e=graph.edges[i];return sum+Math.abs(pipePressureDropKPa(solution.flowLpm[i],e.lengthM!,e.dnMM!,fluid,e.minorK));},0),
   relativePressureKPa:indexes.length?solution.pressureKPa[graph.edges[indexes[0]].from]:0,
   temperatureC:run.system==='tcs-supply'?(rack?.supplyC??loop?.supplyC??null):(rack?.returnC??loop?.returnC??null),system:run.system,points:run.points,dnMM:run.dnMM};
 });
 const warnings:HydraulicResult['warnings']=[];
 const add=(code:string,ids:string[])=>{if(ids.length)warnings.push({code,equipmentIds:ids,count:ids.length});};
 add('low-flow',racks.filter(r=>r.status==='low-flow').map(r=>r.equipmentId));add('isolated',racks.filter(r=>r.status==='isolated').map(r=>r.equipmentId));
 add('closed',racks.filter(r=>r.status==='closed'&&r.heatKW>0).map(r=>r.equipmentId));add('thermal-limit',loops.filter(l=>l.thermalStatus==='over-capacity').flatMap(l=>l.rackIds));
 add('warm-supply',loops.filter(l=>l.thermalStatus==='warm-supply').flatMap(l=>l.rackIds));add('velocity',pipes.filter(p=>p.velocityMs>pipeVelocityLimitMs).map(p=>p.runId));
 if(!transported.converged)warnings.push({code:'thermal-not-converged',equipmentIds:[],count:1});
 add('temperature',racks.filter(r=>(r.returnC!==null&&r.maxReturnC!==undefined&&r.returnC>r.maxReturnC)||(r.supplyC!==null&&r.maxSupplyC!==undefined&&r.supplyC>r.maxSupplyC)).map(r=>r.equipmentId));
 if(!solution.converged)warnings.push({code:'not-converged',equipmentIds:[],count:1});
 return {hallId,model:'steady-tcs-1d',settings,fluid,converged:solution.converged,iterations:solution.iterations,maxMassResidualLpm:solution.maxMassResidualLpm,racks,pumps,pipes,loops,warnings,
  assumptions:['derived-pipe-connectivity','coincident-routes-merged-largest-bore','estimated-pump-curve','lumped-rack-resistance',primaryFlows?'solved-primary-flow':'nominal-primary-flow','perfectly-mixed-CDU-group','constant-fluid-properties','steady-state-no-control-transient','no-3d-coldplate-cfd'],
  totalFlowLpm:pumps.reduce((s,p)=>s+p.flowLpm,0),heatKW:racks.reduce((s,r)=>s+r.heatKW,0),estimatedPumpKW:pumps.reduce((s,p)=>s+p.estimatedInputKW,0)};
}
export function analyzeHydraulics(project:Project,hallId:string,settings?:HydraulicSettings):HydraulicResult {
 return withCatalog(resolveCatalog(project),()=>simulateHydraulics(project,hallId,settings));
}
