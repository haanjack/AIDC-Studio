import { findCatalogItem } from '../../catalog/catalog.ts';
import { groupBy } from '../../engines/context.ts';
import { regionContainsRect } from '../../facility/geometry.ts';
import { buildHydraulicGraph, hydraulicSettings, prepareHydraulics, evaluateHydraulics, solveHydraulicGraph, type HydraulicResult } from '../../hydraulics/index.ts';
import { clearanceRect, instanceRect, rectsOverlap, round6 } from '../../model/geometry.ts';
import type { CatalogItem, EquipmentInstance, Project, Vec3 } from '../../model/types.ts';
import { pipeOdM, TCS_PIPE_CLEARANCE_M } from '../pipes.ts';
import { rowGroupsFromEquipment } from '../rows.ts';

type Placement = Pick<EquipmentInstance, 'position' | 'rotationDeg' | 'rowId' | 'podId'>;
type Span = { low: Vec3; high: Vec3; radius: number };
const clearance = TCS_PIPE_CLEARANCE_M.value - 1e-5;

/** Exact closest distance for the axis-aligned segments generated for hard TCS piping. */
function pipesClash(a: Span,b: Span) {
  const limit=a.radius+b.radius+clearance;
  const dx=Math.max(a.low.x-b.high.x,b.low.x-a.high.x,0);
  if(dx>=limit)return false;
  const dy=Math.max(a.low.y-b.high.y,b.low.y-a.high.y,0);
  const dz=Math.max(a.low.z-b.high.z,b.low.z-a.high.z,0);
  return dx*dx+dy*dy+dz*dz<limit*limit;
}

function verifyPlacement(project: Project, hallId: string, rackCount: number, cdus: EquipmentInstance[]) {
  const prepared=prepareHydraulics(project,hallId);
  const healthy=(r: HydraulicResult)=>r.converged && !r.warnings.length
    && r.racks.every(rack=>rack.flowLpm>=rack.requiredFlowLpm);
  const normal=evaluateHydraulics(project,prepared);
  if(normal.racks.length!==rackCount || !healthy(normal))return false;
  const standby=new Set(prepared.settings.offlineCduIds);
  // A blocked or disconnected standby may also appear disabled in the
  // normal graph. Confirm that it can actually be enabled before a swap.
  const pumpCandidates=buildHydraulicGraph(project,hallId,{...prepared.settings,offlineCduIds:[]}).graph.edges;
  const availablePumps=new Set(pumpCandidates.filter(edge=>edge.kind==='pump'&&!edge.disabled).map(edge=>edge.equipmentId));
  if(cdus.some(unit=>!availablePumps.has(unit.id)))return false;
  const pumpNodes=new Map(prepared.graph.edges.filter(edge=>edge.kind==='pump').map(edge=>[edge.equipmentId!,edge.from]));
  const componentOf=new Map(prepared.solution.components.flatMap(component=>component.map(node=>[node,component] as const)));
  // Keep the hall's solved topology and recompute only the affected hydraulic
  // component during each CDU transfer. Other zones retain their normal duty.
  for(const spare of cdus.filter(unit=>standby.has(unit.id))){
    const component=componentOf.get(pumpNodes.get(spare.id)!);
    if(!component)return false;
    const index=new Map(component.map((node,i)=>[node,i]));
    const edges=prepared.graph.edges.filter(edge=>index.has(edge.from)&&index.has(edge.to))
      .map(edge=>({...edge,from:index.get(edge.from)!,to:index.get(edge.to)!}));
    const rackEdges=edges.filter(edge=>edge.kind==='rack').length;
    if(!rackEdges)return false;
    const ids=new Set(edges.flatMap(edge=>edge.runIds??[]));
    const network={...prepared.network,runs:prepared.network.runs.filter(run=>ids.has(run.id))};
    const nodes=component.map(node=>prepared.graph.nodes[node]);
    for(const unit of cdus.filter(unit=>unit.meta?.coolingZone===spare.meta?.coolingZone&&!standby.has(unit.id))){
      if(componentOf.get(pumpNodes.get(unit.id)!)!==component)return false;
      const graph={nodes,edges:edges.map(edge=>edge.kind!=='pump'?edge:{...edge,
        disabled:edge.equipmentId===spare.id?false:edge.equipmentId===unit.id||edge.disabled})};
      const solution=solveHydraulicGraph(graph,prepared.fluid);
      const result=evaluateHydraulics(project,{...prepared,graph,network,solution,unmappedRackIds:[]});
      if(result.racks.length!==rackEdges||!healthy(result))return false;
    }
  }
  return true;
}

/** Reuse free in-row space while keeping the cooling zone and N+1 group intact. */
export function optimizeHeliosCduPlacement(project: Project, rack: CatalogItem, cdu: CatalogItem) {
  const hall = project.halls[0];
  const equipment = project.equipment.filter(unit => unit.hallId === hall.id);
  const cdus = equipment.filter(unit => unit.catalogId === cdu.id);
  const compute = equipment.filter(unit => unit.catalogId === rack.id);
  if (!cdus.length || !compute.length) return;
  const rows = rowGroupsFromEquipment(hall.id, compute);
  const pairs = groupBy(rows, row => row.podId ?? '');
  const rowById = new Map(rows.map(row=>[row.id,row]));
  const zoneUnits=groupBy(cdus,unit=>String(unit.meta?.coolingZone??unit.podId));
  const treeZones=new Set([...zoneUnits].flatMap(([zone,units])=>{
    const pods=String(units[0].meta?.pods??'').split(',');
    return pods.length===4 && pods.every(pod=>pairs.get(pod)?.length===1) ? [zone] : [];
  }));
  if (!treeZones.size && [...pairs.values()].every(group => group.length < 2)) return;
  const originalMeta=cdus.map(unit=>unit.meta);
  const resetRouting=()=>cdus.forEach((unit,index)=>{unit.meta=originalMeta[index];});
  const enableTrunks=()=>{
    for(const [zone,units] of zoneUnits)if(treeZones.has(zone)){
      for(const unit of units)unit.meta={...unit.meta,headerRouting:'zone-tree'};
    }
  };
  const settings = hydraulicSettings(project.cooling.hydraulics);
  const obstacles = equipment.flatMap(unit => {
    const model = findCatalogItem(unit.catalogId);
    return model && model.category !== 'switch' ? [{ unit, model }] : [];
  });
  const free = (unit: EquipmentInstance, slot: Placement, ignored: ReadonlySet<EquipmentInstance>) => {
    const candidate = {...unit,...slot};
    const body = instanceRect(candidate,cdu);
    const service = clearanceRect(candidate,cdu);
    return regionContainsRect(hall,service)
      && !hall.keepouts.some(k => rectsOverlap(service,k.rect))
      && !project.containments.some(k => k.hallId === hall.id && rectsOverlap(body,k.rect))
      && !obstacles.some(({unit: other, model}) => !ignored.has(other) && other !== unit
        && (rectsOverlap(service,instanceRect(other,model),.002)
          || rectsOverlap(body,clearanceRect(other,model),.002)));
  };
  const slots: Placement[] = rows.flatMap(row => {
    const along = row.axis;
    const placed = obstacles.filter(({unit}) => unit.rowId === row.id && unit.catalogId !== cdu.id);
    const edges = placed.flatMap(({unit,model}) => {
      const body = instanceRect(unit,model);
      const half = cdu.dims.w / 2;
      return [body[along]-half,body[along]+(along==='x'?body.w:body.d)+half];
    });
    const rotationDeg = compute.find(unit => unit.rowId===row.id)!.rotationDeg;
    return [...new Set(edges.map(round6))].map(a => ({
      position: along==='x' ? {x:a,y:row.center} : {x:row.center,y:a},
      rowId:row.id,podId:row.podId,rotationDeg,
    }));
  });
  const containments = project.containments.filter(containment=>containment.hallId===hall.id
    && containment.kind==='hot-aisle' && (pairs.get(containment.podId ?? '')?.length??0)>1);
  const originalContainments = containments.map(containment=>containment.rect);
  const fitContainments = () => {
    for(const [index,containment] of containments.entries()){
      const axis=pairs.get(containment.podId ?? '')![0].axis;
      const extent=axis==='x'?'w':'d';
      const members=obstacles.filter(({unit})=>unit.podId===containment.podId&&unit.rowId);
      const footprints=members.map(({unit,model})=>instanceRect(unit,model));
      const original=originalContainments[index];
      const start=Math.max(original[axis],Math.min(...footprints.map(body=>body[axis])));
      const end=Math.min(original[axis]+original[extent],Math.max(...footprints.map(body=>body[axis]+body[extent])));
      if(end<=start)continue;
      containment.rect={...containment.rect,[axis]:round6(start),[extent]:round6(end-start)};
    }
  };
  const measure = () => {
    const {graph,network} = buildHydraulicGraph(project,hall.id,settings);
    const spans = network.runs.flatMap(run => run.points.slice(1).map((b,index) => {
      const a=run.points[index];
      return {low:{x:Math.min(a.x,b.x),y:Math.min(a.y,b.y),z:Math.min(a.z,b.z)},
        high:{x:Math.max(a.x,b.x),y:Math.max(a.y,b.y),z:Math.max(a.z,b.z)},
        radius:pipeOdM(run.dnMM)/2,system:run.system,riser:run.kind==='riser'||run.kind==='drop'};
    }));
    const risers = spans.filter(span=>span.riser);
    const supply=spans.filter(span=>span.system==='tcs-supply');
    const returns=spans.filter(span=>span.system==='tcs-return');
    let interference=0;
    for(const a of supply)for(const b of returns){
      if(pipesClash(a,b))interference++;
    }
    const length = graph.edges.reduce((sum,edge)=>sum+(edge.kind==='pipe'?edge.lengthM??0:0),0);
    const clustering = cdus.reduce((sum,unit)=>sum+cdus.filter(other=>other.id>unit.id
      && other.rowId===unit.rowId && Math.hypot(other.position.x-unit.position.x,other.position.y-unit.position.y) < cdu.dims.w*1.25).length,0);
    const trunks=network.runs.filter(run=>run.part==='zone-trunk').length;
    return { interference,length,clustering,trunks,staggerM:Math.max(0,...risers.map(span=>span.radius))*2+2*TCS_PIPE_CLEARANCE_M.value };
  };
  const snapshot = (): Placement[] => cdus.map(({position,rotationDeg,rowId,podId})=>({position,rotationDeg,rowId,podId}));
  const restore = (placements: Placement[]) => cdus.forEach((unit,index)=>Object.assign(unit,placements[index]));
  const original = snapshot(), before = measure();
  const improves = (candidate: ReturnType<typeof measure>, current: ReturnType<typeof measure>) =>
    candidate.interference===0 && candidate.length<current.length-.001 && candidate.clustering<=current.clustering;
  const finalists: { placements: Placement[]; length: number; clustering: number }[] = [];
  const accept = () => {
    const score=measure();
    if(score.trunks===before.trunks+2*treeZones.size && improves(score,before)) finalists.push({...score,placements:snapshot()});
  };
  enableTrunks();
  if(treeZones.size)accept();
  // Move the zone as a group: shifting a single CDU can lengthen the header
  // until the other units move and the containment end shifts with them.
  for (const position of (treeZones.size?['inner','near','far'] as const:['near','far'] as const)) {
   for (const stagger of [0,1,2]) {
    restore(original);
    containments.forEach((item,i)=>item.rect=originalContainments[i]);
    for (const [zone,units] of zoneUnits) {
      const served = new Set(String(units[0].meta?.pods ?? units[0].podId).split(','));
      const tree = treeZones.has(zone);
      const occupiedRows = new Set<string>();
      const displaced = new Set(units);
      const assigned: EquipmentInstance[] = [];
      const centers=rows.filter(row=>row.podId&&served.has(row.podId)).map(row=>(row.a0+row.a1)/2);
      const center=centers.reduce((sum,axis)=>sum+axis,0)/centers.length;
      for (const unit of units) {
        const towardEnd=position==='inner'
          ? unit.position[rowById.get(unit.rowId!)!.axis]<center : position==='far';
        const choices = slots.filter(slot => {
          const row=rowById.get(slot.rowId!)!;
          const a=slot.position[row.axis];
          return slot.podId && served.has(slot.podId) && (!tree || unit.rowId===slot.rowId)
            && (towardEnd ? a>row.a1 : a<row.a0);
        });
        choices.sort((a,b) => {
          const rowA=rowById.get(a.rowId!)!,rowB=rowById.get(b.rowId!)!;
          return Number(occupiedRows.has(a.rowId!))-Number(occupiedRows.has(b.rowId!))
            || Number(a.podId!==unit.podId)-Number(b.podId!==unit.podId)
            || (towardEnd ? a.position[rowA.axis]-b.position[rowB.axis] : b.position[rowB.axis]-a.position[rowA.axis]);
        });
        const choice = choices.map(candidate=>{
          const siblings=pairs.get(candidate.podId ?? '')!;
          const row=siblings.find(row=>row.id===candidate.rowId)!;
          const parallel=tree?rows.filter(item=>item.podId&&served.has(item.podId)&&item.axis===row.axis):siblings;
          const centers=[...new Set(parallel.map(item=>item.center))].sort((a,b)=>a-b);
          if (stagger===0 || centers.indexOf(row.center)%2!==stagger-1) return candidate;
          return {...candidate,position:{...candidate.position,[row.axis]:round6(candidate.position[row.axis]+(towardEnd?1:-1)*before.staggerM)}};
        }).find(candidate => free(unit,candidate,displaced));
        if (!choice) break;
        Object.assign(unit,choice);
        assigned.push(unit);
        displaced.delete(unit);
        occupiedRows.add(choice.rowId!);
      }
      if (assigned.length!==units.length) {
        for (const unit of units) Object.assign(unit,original[cdus.indexOf(unit)]);
      }
    }
    fitContainments();
    if(cdus.some((unit,index)=>unit.rowId!==original[index].rowId
      || unit.position.x!==original[index].position.x || unit.position.y!==original[index].position.y))accept();
   }
  }
  restore(original);
  containments.forEach((item,i)=>item.rect=originalContainments[i]);
  if (!finalists.length) { resetRouting(); return; }
  finalists.sort((a,b)=>a.length-b.length||a.clustering-b.clustering);
  for (const candidate of finalists) {
    restore(candidate.placements);
    fitContainments();
    if (verifyPlacement(project,hall.id,compute.length,cdus)) {
      for (const [rowId, units] of groupBy(cdus,unit=>unit.rowId ?? '')) {
        const rackTag=compute.find(unit=>unit.rowId===rowId)?.tag;
        if (!rackTag) continue;
        const prefix=rackTag.replace(/-\d+$/,'');
        units.forEach((unit,index)=>unit.tag=`${prefix}-CDU${index+1}`);
      }
      return { beforeM:before.length, afterM:candidate.length };
    }
  }
  restore(original);
  containments.forEach((item,i)=>item.rect=originalContainments[i]);
  resetRouting();
}
