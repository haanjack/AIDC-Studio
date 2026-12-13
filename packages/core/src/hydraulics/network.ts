import {findCatalogItem,interpCurve} from '../catalog/catalog.ts';
import {buildHallPipes,TCS_FLUIDS} from '../layout/pipes.ts';
import {rowGroupsFromEquipment} from '../layout/rows.ts';
import {cduWorldPorts} from '../layout/cduPorts.ts';
import {planRackCoolantNetwork} from '../layout/rackCoolantConnections.ts';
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
 const deltaTK=Number.isFinite(project.cooling.tcsDeltaTK)&&(project.cooling.tcsDeltaTK??0)>0?project.cooling.tcsDeltaTK!:10;
 const fallback=heatNominal*60/(fluid.densityKgM3/1000*fluid.cpKJkgK*deltaTK);
 const referenceFlowLpm=interpCurve(item.cooling?.liquidFlowCurve,project.cooling.tcsSupplyC,item.cooling?.liquidFlowLpm||fallback);
 return {equipment:e,item,heatKW,requiredFlowLpm:referenceFlowLpm*(e.loadFactor??1),referenceFlowLpm:Math.max(.01,referenceFlowLpm)};
}
const length=(a:Vec3,b:Vec3)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);
export function buildHydraulicGraph(project:Project,hallId:string,settings:Required<HydraulicSettings>):{graph:HydraulicGraph;network:PipeNetwork;unmappedRackIds:string[]} {
 const hall=project.halls.find(h=>h.id===hallId);if(!hall)throw new Error('Unknown hydraulic hall');
 const equipment=project.equipment.filter(e=>e.hallId===hallId),rows=rowGroupsFromEquipment(hallId,equipment),fluid=hydraulicFluid(settings);
 const base=buildHallPipes(project,hall,rows);
 const hoseMode = hall.tcsRouting?.mode === 'direct-hose' || hall.tcsRouting?.mode === 'header-hose';
 const network = hoseMode ? planRackCoolantNetwork(project,undefined,base) : base;
 if(network.rackConnections?.length){
  const handoffs=new Map(network.rackConnections.map(connection=>[connection.branchRunId,connection.points.slice(1)]));
  for(const run of network.runs)if(run.medium==='hose'&&handoffs.has(run.id))run.points=[...run.points,...handoffs.get(run.id)!];
 }
 const parent=new Map<string,string>();const root=(id:string):string=>{if(!parent.has(id))parent.set(id,id);const p=parent.get(id)!;if(p===id)return id;const r=root(p);parent.set(id,r);return r;};
 for(const run of network.runs)for(const id of run.cduIds)parent.set(root(id),root(run.cduIds[0]));
 const graph:HydraulicGraph={nodes:[],edges:[]},keys=new Map<string,number>(),nodeGroup:string[]=[];
 const group=(run:PipeNetwork['runs'][number])=>run.cduIds.length?root(run.cduIds[0]):`unserved:${run.podId??run.id}`;
 const node=(p:Vec3,g:string,system:string)=>{const key=`${g}|${system}|${p.x.toFixed(5)},${p.y.toFixed(5)},${p.z.toFixed(5)}`;let index=keys.get(key);if(index===undefined){index=graph.nodes.length;keys.set(key,index);graph.nodes.push({id:key,position:p});nodeGroup.push(`${g}|${system}`);}return index;};
 const sharedRuns=network.runs.filter(run=>run.medium!=='hose');
 const hoseGroup=(run:PipeNetwork['runs'][number])=>JSON.stringify([group(run),run.id]);
 for(const run of sharedRuns)for(const p of run.points)node(p,group(run),run.system);
 // Register flexible branch takeoffs before subdividing the shared header spans.
 for(const run of network.runs)if(run.medium==='hose'&&!run.cduPort)node(run.points[0],group(run),run.system);
  const grouped = new Map<string, number[]>();
  nodeGroup.forEach((g, i) => {
    let list = grouped.get(g);
    if (!list) {
      list = [];
      grouped.set(g, list);
    }
    list.push(i);
  });
  const BIN = 1e-3;
  const binOf = (v: number) => Math.floor(v / BIN);
  const addBin = (map: Map<string, number[]>, key: string, idx: number) => {
    let list = map.get(key);
    if (!list) {
      list = [];
      map.set(key, list);
    }
    list.push(idx);
  };
  interface GroupSpatialIndex {
    sortedX: { index: number; x: number; y: number; z: number }[];
    byYZ: Map<string, number[]>;
    byXZ: Map<string, number[]>;
    byXY: Map<string, number[]>;
  }
  const spatialByGroup = new Map<string, GroupSpatialIndex>();
  for (const [gKey, indices] of grouped) {
    const sortedX: { index: number; x: number; y: number; z: number }[] = [];
    const byYZ = new Map<string, number[]>();
    const byXZ = new Map<string, number[]>();
    const byXY = new Map<string, number[]>();
    for (const index of indices) {
      const p = graph.nodes[index].position;
      sortedX.push({ index, x: p.x, y: p.y, z: p.z });
      const bx = binOf(p.x), by = binOf(p.y), bz = binOf(p.z);
      addBin(byYZ, `${by}|${bz}`, index);
      addBin(byXZ, `${bx}|${bz}`, index);
      addBin(byXY, `${bx}|${by}`, index);
    }
    sortedX.sort((u, v) => u.x - v.x);
    spatialByGroup.set(gKey, { sortedX, byYZ, byXZ, byXY });
  }
  const lowerBoundX = (arr: { x: number }[], target: number) => {
    let lo = 0, hi = arr.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (arr[mid].x < target) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  };
  const duplicate = new Map<string, HydraulicEdge>();
  for (const run of sharedRuns) {
    const g = group(run), dn = run.kind === 'branch' ? (settings.branchDnMM || run.dnMM) : (settings.headerDnMM || run.dnMM);
    run.dnMM = dn;
    const sp = spatialByGroup.get(`${g}|${run.system}`);
    if (!sp) continue;
    for (let i = 1; i < run.points.length; i++) {
      const a = run.points[i - 1], b = run.points[i], span = length(a, b);
      if (span < 1e-7) continue;
      const dx = (b.x - a.x) / span, dy = (b.y - a.y) / span, dz = (b.z - a.z) / span;
      const tolerance = 1e-5;
      const minX = Math.min(a.x, b.x) - tolerance, maxX = Math.max(a.x, b.x) + tolerance;
      const minY = Math.min(a.y, b.y) - tolerance, maxY = Math.max(a.y, b.y) + tolerance;
      const minZ = Math.min(a.z, b.z) - tolerance, maxZ = Math.max(a.z, b.z) + tolerance;
      const hits: { index: number; along: number }[] = [];
      const testNode = (index: number) => {
        const p = graph.nodes[index].position;
        if (p.x < minX || p.x > maxX || p.y < minY || p.y > maxY || p.z < minZ || p.z > maxZ) return;
        const x = p.x - a.x, y = p.y - a.y, z = p.z - a.z;
        const along = x * dx + y * dy + z * dz;
        if (along >= -tolerance && along <= span + tolerance && Math.hypot(x - along * dx, y - along * dy, z - along * dz) < tolerance) {
          hits.push({ index, along });
        }
      };
      const constX = Math.abs(b.x - a.x) < 1e-6;
      const constY = Math.abs(b.y - a.y) < 1e-6;
      const constZ = Math.abs(b.z - a.z) < 1e-6;
      if (constY && constZ) {
        const by0 = binOf(minY), by1 = binOf(maxY), bz0 = binOf(minZ), bz1 = binOf(maxZ);
        for (let by = by0; by <= by1; by++) for (let bz = bz0; bz <= bz1; bz++) {
          const bucket = sp.byYZ.get(`${by}|${bz}`);
          if (bucket) for (const idx of bucket) testNode(idx);
        }
      } else if (constX && constZ) {
        const bx0 = binOf(minX), bx1 = binOf(maxX), bz0 = binOf(minZ), bz1 = binOf(maxZ);
        for (let bx = bx0; bx <= bx1; bx++) for (let bz = bz0; bz <= bz1; bz++) {
          const bucket = sp.byXZ.get(`${bx}|${bz}`);
          if (bucket) for (const idx of bucket) testNode(idx);
        }
      } else if (constX && constY) {
        const bx0 = binOf(minX), bx1 = binOf(maxX), by0 = binOf(minY), by1 = binOf(maxY);
        for (let bx = bx0; bx <= bx1; bx++) for (let by = by0; by <= by1; by++) {
          const bucket = sp.byXY.get(`${bx}|${by}`);
          if (bucket) for (const idx of bucket) testNode(idx);
        }
      } else {
        for (let k = lowerBoundX(sp.sortedX, minX); k < sp.sortedX.length && sp.sortedX[k].x <= maxX; k++) {
          testNode(sp.sortedX[k].index);
        }
      }
      hits.sort((u, v) => u.along - v.along);
      const candidates = hits;
      for (let j = 1; j < candidates.length; j++) {
        const from = candidates[j - 1].index, to = candidates[j].index, segment = length(graph.nodes[from].position, graph.nodes[to].position);
        if (segment < 1e-6) continue;
        const key = `${Math.min(from, to)}|${Math.max(from, to)}`;
        // The scene's CDU link can retrace a header at a different nominal diameter.
        // These are the same physical span, not two parallel pipes. Use the larger bore.
        const old = duplicate.get(key);
        if (old) {
          if (!old.runIds!.includes(run.id)) old.runIds!.push(run.id);
          old.dnMM = Math.max(old.dnMM!, dn);
          old.minorK = Math.max(old.minorK ?? 0, settings.minorLossK / (Math.max(1, run.points.length - 1) * Math.max(1, candidates.length - 1)));
          continue;
        }
        const edge: HydraulicEdge = { id: `pipe:${run.id}:${i}:${j}`, from, to, kind: 'pipe', lengthM: segment, dnMM: dn, minorK: settings.minorLossK / (Math.max(1, run.points.length - 1) * Math.max(1, candidates.length - 1)), runIds: [run.id] };
        graph.edges.push(edge);
        duplicate.set(key, edge);
      }
    }
  }
 // Dedicated hose spans stay separate even where their planned centerlines cross or overlap.
 for(const run of network.runs.filter(run=>run.medium==='hose')){
  const dn=settings.branchDnMM||run.dnMM;
  run.dnMM=dn;
  let from=node(run.points[0],run.cduPort?hoseGroup(run):group(run),run.system);
  if(run.cduPort){
   const feed=node(run.cduPort,group(run),run.system);
   graph.edges.push({id:`feed:${run.id}`,from:feed,to:from,kind:'pipe',
    lengthM:length(run.cduPort,run.points[0]),dnMM:dn,minorK:settings.minorLossK});
  }
  for(let i=1;i<run.points.length;i++){
   const span=length(run.points[i-1],run.points[i]);
   if(span<1e-7)continue;
   const to=node(run.points[i],hoseGroup(run),run.system);
   graph.edges.push({id:`hose:${run.id}:${i}`,from,to,kind:'pipe',lengthM:span,dnMM:dn,
    minorK:settings.minorLossK/Math.max(1,run.points.length-1),runIds:[run.id]});
   from=to;
  }
 }
 const rackEnd=(run:PipeNetwork['runs'][number])=>node(run.points.at(-1)!,run.medium==='hose'?hoseGroup(run):group(run),run.system);
 const supplyBranchByRack=new Map<string,PipeNetwork['runs'][number]>(),returnBranchByRack=new Map<string,PipeNetwork['runs'][number]>();
 const cduRunsById=new Map<string,PipeNetwork['runs'][number][]>();
 for(const r of network.runs){
  if(r.kind==='branch'&&r.equipmentId){
   if(r.system==='tcs-supply'&&!supplyBranchByRack.has(r.equipmentId))supplyBranchByRack.set(r.equipmentId,r);
   else if(r.system==='tcs-return'&&!returnBranchByRack.has(r.equipmentId))returnBranchByRack.set(r.equipmentId,r);
  }
  const cduOwner=r.cduPort?r.cduIds[0]:(r.kind==='riser'||r.kind==='drop')?r.equipmentId:undefined;
  if(cduOwner){
   let list=cduRunsById.get(cduOwner);
   if(!list){list=[];cduRunsById.set(cduOwner,list);}
   list.push(r);
  }
 }
 const closedRackSet=new Set(settings.closedRackIds),offlineCduSet=new Set(settings.offlineCduIds);
 const connected=new Set<string>();
 for(const e of equipment){const item=findCatalogItem(e.catalogId);if(!item)continue;
  if((item.cooling?.liquidFraction??0)>0 && item.category.endsWith('-rack')){
   const supply=supplyBranchByRack.get(e.id),ret=returnBranchByRack.get(e.id);
   if(!supply||!ret)continue;connected.add(e.id);const ref=rackReference(project,e.id,fluid,e);
   const declared=Number(item.meta?.rackDpKPa);
   graph.edges.push({id:`rack:${e.id}`,from:rackEnd(supply),to:rackEnd(ret),kind:'rack',equipmentId:e.id,referenceFlowLpm:ref.referenceFlowLpm,referenceDpKPa:Number.isFinite(declared)&&declared>0?declared:settings.rackDpKPa,disabled:closedRackSet.has(e.id)});
  }else if(item.category==='cdu'&&parent.has(e.id)){
   const ports=cduWorldPorts(e,item.dims,item.cdu?.pipeConnections),sPort=ports.find(p=>p.id==='tcs-supply')!,rPort=ports.find(p=>p.id==='tcs-return')!;
   const cduRuns=cduRunsById.get(e.id)??[];
   const connectedAt=(port:typeof sPort)=>cduRuns.some(run=>
    run.system===port.id&&length(run.cduPort??run.points[0],port.tip)<1e-5);
   const blocked=!connectedAt(sPort)||!connectedAt(rPort);
   const nominalFlow=item.capacity?.liquidFlowLpm??(item.cdu?.ratedKW??item.capacity?.coolingKW??1000)*1.5,head=item.cdu?.availableDpKPa??100;
   const loop=root(e.id);
   graph.edges.push({id:`pump:${e.id}`,from:node(rPort.tip,loop,rPort.id),to:node(sPort.tip,loop,sPort.id),kind:'pump',equipmentId:e.id,referenceFlowLpm:nominalFlow,referenceDpKPa:head,shutoffKPa:head*settings.shutoffRatio,speed:settings.pumpSpeedPct/100,disabled:blocked||offlineCduSet.has(e.id)||settings.pumpSpeedPct===0});
  }
 }
 const unmappedRackIds=equipment.filter(e=>(findCatalogItem(e.catalogId)?.cooling?.liquidFraction??0)>0&&findCatalogItem(e.catalogId)?.category.endsWith('-rack')&&!connected.has(e.id)).map(e=>e.id);
 return {graph,network,unmappedRackIds};
}
