import {findCatalogItem,interpCurve} from '../catalog/catalog.ts';
import {buildHallPipes,TCS_FLUIDS} from '../layout/pipes.ts';
import {rowGroupsFromEquipment} from '../layout/rows.ts';
import {cduWorldPorts} from '../layout/cduPorts.ts';
import type {EquipmentInstance,PipeNetwork,Project,Vec3} from '../model/types.ts';
import type {HydraulicEdge,HydraulicFluid,HydraulicGraph,HydraulicSettings} from './types.ts';
export const DEFAULT_HYDRAULIC_SETTINGS:Required<HydraulicSettings>={fluid:'treated-water',viscosityMPaS:.8,roughnessMM:.015,headerDnMM:0,branchDnMM:0,rackDpKPa:40,minorLossK:2,pumpSpeedPct:40,pumpEfficiency:.65,shutoffRatio:1.33,offlineCduIds:[],closedRackIds:[]};
export function hydraulicSettings(input:HydraulicSettings={}):Required<HydraulicSettings> {
 const s={...DEFAULT_HYDRAULIC_SETTINGS,...(input.fluid==='pg25'?{viscosityMPaS:2.3}:{}),...input};
 const limits:Record<string,[number,number]>={viscosityMPaS:[.1,100],roughnessMM:[0,5],headerDnMM:[0,600],branchDnMM:[0,600],rackDpKPa:[.1,5000],minorLossK:[0,100],pumpSpeedPct:[0,120],pumpEfficiency:[.05,1],shutoffRatio:[1.01,3]};
 for(const [key,[lo,hi]] of Object.entries(limits)){const value=s[key as keyof typeof s];if(typeof value!=='number'||!Number.isFinite(value)||value<lo||value>hi)throw new Error(`Invalid hydraulic input: ${key}`);}
 if(!['treated-water','pg25'].includes(s.fluid)||!Array.isArray(s.offlineCduIds)||!Array.isArray(s.closedRackIds))throw new Error('Invalid hydraulic scenario');
 return s;
}
export function hydraulicFluid(settings:Required<HydraulicSettings>):HydraulicFluid {
 const fluid=TCS_FLUIDS[settings.fluid];return {densityKgM3:fluid.rhoKgL*1000,cpKJkgK:fluid.cpKJkgK,viscosityPaS:settings.viscosityMPaS/1000,roughnessM:settings.roughnessMM/1000};
}
export function rackReference(project:Project,equipmentId:string,fluid:HydraulicFluid,equipment?:EquipmentInstance){
 const e=equipment??project.equipment.find(e=>e.id===equipmentId)!,item=findCatalogItem(e.catalogId)!;
 const heatNominal=(item.power?.nameplateKW??0)*(item.cooling?.liquidFraction??0),heatKW=heatNominal*(e.loadFactor??1);
 const fallback=heatNominal*60/(fluid.densityKgM3/1000*fluid.cpKJkgK*(project.cooling.tcsDeltaTK??10));
 const referenceFlowLpm=interpCurve(item.cooling?.liquidFlowCurve,project.cooling.tcsSupplyC,item.cooling?.liquidFlowLpm||fallback);
 return {equipment:e,item,heatKW,requiredFlowLpm:referenceFlowLpm*(e.loadFactor??1),referenceFlowLpm:Math.max(.01,referenceFlowLpm)};
}
const length=(a:Vec3,b:Vec3)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);
export function buildHydraulicGraph(project:Project,hallId:string,settings:Required<HydraulicSettings>):{graph:HydraulicGraph;network:PipeNetwork;unmappedRackIds:string[]} {
 const hall=project.halls.find(h=>h.id===hallId);if(!hall)throw new Error('Unknown hydraulic hall');
 const equipment=project.equipment.filter(e=>e.hallId===hallId),rows=rowGroupsFromEquipment(hallId,equipment),network=buildHallPipes(project,hall,rows),fluid=hydraulicFluid(settings);
 const parent=new Map<string,string>();const root=(id:string):string=>{if(!parent.has(id))parent.set(id,id);const p=parent.get(id)!;if(p===id)return id;const r=root(p);parent.set(id,r);return r;};
 for(const run of network.runs)for(const id of run.cduIds)parent.set(root(id),root(run.cduIds[0]));
 const graph:HydraulicGraph={nodes:[],edges:[]},keys=new Map<string,number>(),nodeGroup:string[]=[];
 const group=(run:PipeNetwork['runs'][number])=>run.cduIds.length?root(run.cduIds[0]):`unserved:${run.podId??run.id}`;
 const node=(p:Vec3,g:string,system:string)=>{const key=`${g}|${system}|${p.x.toFixed(5)},${p.y.toFixed(5)},${p.z.toFixed(5)}`;let index=keys.get(key);if(index===undefined){index=graph.nodes.length;keys.set(key,index);graph.nodes.push({id:key,position:p});nodeGroup.push(`${g}|${system}`);}return index;};
 for(const run of network.runs)for(const p of run.points)node(p,group(run),run.system);
 const grouped=new Map<string,number[]>();nodeGroup.forEach((g,i)=>grouped.set(g,[...(grouped.get(g)??[]),i]));
 const duplicate=new Map<string,HydraulicEdge>();
 for(const run of network.runs){
  const g=group(run),dn=run.kind==='branch'?(settings.branchDnMM||run.dnMM):(settings.headerDnMM||run.dnMM);
  run.dnMM=dn;
  for(let i=1;i<run.points.length;i++){
   const a=run.points[i-1],b=run.points[i],span=length(a,b);if(span<1e-7)continue;
   const candidates=(grouped.get(`${g}|${run.system}`)??[]).filter(index=>Math.abs(length(a,graph.nodes[index].position)+length(graph.nodes[index].position,b)-span)<1e-5).sort((x,y)=>length(a,graph.nodes[x].position)-length(a,graph.nodes[y].position));
   for(let j=1;j<candidates.length;j++){
    const from=candidates[j-1],to=candidates[j],segment=length(graph.nodes[from].position,graph.nodes[to].position);if(segment<1e-6)continue;
    const key=`${Math.min(from,to)}|${Math.max(from,to)}`;
    // The scene's CDU link can retrace a header at a different nominal diameter.
    // These are the same physical span, not two parallel pipes. Use the larger bore.
    const old=duplicate.get(key);if(old){if(!old.runIds!.includes(run.id))old.runIds!.push(run.id);old.dnMM=Math.max(old.dnMM!,dn);old.minorK=Math.max(old.minorK??0,settings.minorLossK/(Math.max(1,run.points.length-1)*Math.max(1,candidates.length-1)));continue;}
    const edge:HydraulicEdge={id:`pipe:${run.id}:${i}:${j}`,from,to,kind:'pipe',lengthM:segment,dnMM:dn,minorK:settings.minorLossK/(Math.max(1,run.points.length-1)*Math.max(1,candidates.length-1)),runIds:[run.id]};
    graph.edges.push(edge);duplicate.set(key,edge);
   }
  }
 }
 const connected=new Set<string>();
 for(const e of equipment){const item=findCatalogItem(e.catalogId);if(!item)continue;
  if((item.cooling?.liquidFraction??0)>0 && item.category.endsWith('-rack')){
   const supply=network.runs.find(r=>r.kind==='branch'&&r.system==='tcs-supply'&&r.equipmentId===e.id),ret=network.runs.find(r=>r.kind==='branch'&&r.system==='tcs-return'&&r.equipmentId===e.id);
   if(!supply||!ret)continue;connected.add(e.id);const ref=rackReference(project,e.id,fluid);
   const declared=Number(item.meta?.rackDpKPa);
   graph.edges.push({id:`rack:${e.id}`,from:node(supply.points.at(-1)!,group(supply),supply.system),to:node(ret.points.at(-1)!,group(ret),ret.system),kind:'rack',equipmentId:e.id,referenceFlowLpm:ref.referenceFlowLpm,referenceDpKPa:Number.isFinite(declared)&&declared>0?declared:settings.rackDpKPa,disabled:settings.closedRackIds.includes(e.id)});
  }else if(item.category==='cdu'){
   const supply=network.runs.find(r=>r.kind==='riser'&&r.system==='tcs-supply'&&r.cduIds.includes(e.id)),ret=network.runs.find(r=>r.kind==='riser'&&r.system==='tcs-return'&&r.cduIds.includes(e.id));
   if(!supply||!ret)continue;
   const ports=cduWorldPorts(e,item.dims),sPort=ports.find(p=>p.id==='tcs-supply')!,rPort=ports.find(p=>p.id==='tcs-return')!;
   const atPort=(run:typeof supply,tip:Vec3)=>length(run.points[0],tip)<1e-5;
   if(!atPort(supply,sPort.tip)||!atPort(ret,rPort.tip))continue;
   const nominalFlow=item.capacity?.liquidFlowLpm??(item.cdu?.ratedKW??item.capacity?.coolingKW??1000)*1.5,head=item.cdu?.availableDpKPa??100;
   graph.edges.push({id:`pump:${e.id}`,from:node(ret.points[0],group(ret),ret.system),to:node(supply.points[0],group(supply),supply.system),kind:'pump',equipmentId:e.id,referenceFlowLpm:nominalFlow,referenceDpKPa:head,shutoffKPa:head*settings.shutoffRatio,speed:settings.pumpSpeedPct/100,disabled:settings.offlineCduIds.includes(e.id)||settings.pumpSpeedPct===0});
  }
 }
 const unmappedRackIds=equipment.filter(e=>(findCatalogItem(e.catalogId)?.cooling?.liquidFraction??0)>0&&findCatalogItem(e.catalogId)?.category.endsWith('-rack')&&!connected.has(e.id)).map(e=>e.id);
 return {graph,network,unmappedRackIds};
}
