import { findCatalogItem } from '../catalog/catalog.ts';
import { resolveCatalog, withCatalog } from '../catalog/registry.ts';
import { analyzeProject } from '../engines/index.ts';
import { regionCells, regionContainsRect } from '../facility/geometry.ts';
import { rectsOverlap } from '../model/geometry.ts';
import { projectSpaces, spaceOverlapIds } from '../facility/spaces.ts';
import { autoSizeHall } from '../layout/autosize.ts';
import type { Hall, Project, Rect, Vec2 } from '../model/types.ts';
import { scalableUnitFabric, scalableUnitLayout, tagScalableUnits } from './scalableUnits.ts';

/** Fit complete aisle blocks without removing racks or reflowing existing keepouts. */
function placeSections(project:Project,hall:Hall,sections:readonly {width:number;depth:number}[]):Rect[]{
  const gap=Math.max(2,hall.layoutPolicy?.corridors.transportM??0);
  const cells=regionCells(hall),plot=project.site.plot;
  const spaces=projectSpaces(project),space=spaces.find(s=>s.hallId===hall.id)!;
  const occupied:Rect[]=[];
  let width=hall.width,depth=hall.depth;
  const legal=(w:number,d:number)=>{
    if(plot&&(hall.origin.x<plot.x||hall.origin.y<plot.y||hall.origin.x+w>plot.x+plot.widthM||hall.origin.y+d>plot.y+plot.depthM))return false;
    return spaceOverlapIds({...space,width:w,depth:d},spaces).length===0;
  };
  for(const {width:w,depth:d} of sections){
    const xs=new Set([0,hall.width-w]),ys=new Set([0,hall.depth-d]);
    for(const cell of cells){xs.add(cell.x);xs.add(cell.x+cell.w-w);ys.add(cell.y);ys.add(cell.y+cell.d-d);}
    for(const block of [...occupied,...hall.keepouts.map(k=>k.rect)]){
      xs.add(block.x+block.w+gap);xs.add(block.x-w-gap);
      ys.add(block.y+block.d+gap);ys.add(block.y-d-gap);
    }
    let best:Rect|undefined,bestArea=Infinity,bestDistance=Infinity;
    for(const x of xs)for(const y of ys){
      if(x<0||y<0)continue;
      const candidate={x,y,w,d},rw=Math.max(width,x+w),rd=Math.max(depth,y+d);
      if(hall.outline?!regionContainsRect(hall,candidate):hall.holes?.length&&!regionContainsRect({...hall,width:rw,depth:rd},candidate))continue;
      if(hall.keepouts.some(k=>rectsOverlap(k.rect,candidate)))continue;
      if(occupied.some(b=>rectsOverlap({x:b.x-gap,y:b.y-gap,w:b.w+2*gap,d:b.d+2*gap},candidate)))continue;
      const area=rw*rd,distance=x+y;
      if(area>bestArea||(area===bestArea&&distance>=bestDistance)||!legal(rw,rd))continue;
      best=candidate;bestArea=area;bestDistance=distance;
    }
    if(!best)throw Error('mixed-obstacles');
    occupied.push(best);width=Math.max(width,best.x+w);depth=Math.max(depth,best.y+d);
  }
  return occupied;
}

/** Build each rack-row pattern, then assemble complete sections in a continuous hall. */
export function buildMixedScalableUnitHall(project: Project, hallId: string) {
  return withCatalog(resolveCatalog(project), () => buildMixedScalableUnitHallInner(project, hallId));
}

function buildMixedScalableUnitHallInner(project: Project, hallId: string) {
  const sourceHall = project.halls.find(hall => hall.id === hallId);
  const plans = project.scalableUnits?.filter(plan => plan.hallId === hallId) ?? [];
  if (!sourceHall || plans.length < 2) throw Error('mixed-plans');
  const fabric = plans[0].network;
  const independent=plans.some(plan=>plan.network.switchCatalogId!==fabric.switchCatalogId||plan.network.topology!==fabric.topology);
  if(independent&&(project.network.directCompute?.hallId===hallId||project.clusters?.some(c=>c.hallIds.includes(hallId)&&c.hallIds.length>1)))throw Error('mixed-fabric');
  if (!independent&&project.equipment.some(e => e.hallId !== hallId && findCatalogItem(e.catalogId)?.category === 'gpu-rack')
      && (fabric.switchCatalogId !== project.network.scaleOut.switchCatalogId || fabric.topology !== project.network.scaleOut.topology)) {
    throw Error('mixed-fabric');
  }
  const sections = plans.map(plan => scalableUnitLayout(project, plan));
  if (sections.reduce((sum, section) => sum + section.pods, 0) > 400) throw Error('su-layout-size');
  const next = structuredClone(project);
  const hall = next.halls.find(h => h.id === hallId)!;
  const previous = new Set(next.equipment.filter(e => e.hallId === hallId).map(e => e.id));
  next.equipment = next.equipment.filter(e => e.hallId !== hallId);
  next.containments = next.containments.filter(item => item.hallId !== hallId);
  next.trays = (next.trays ?? []).filter(item => item.hallId !== hallId);
  next.busways = (next.busways ?? []).filter(item => item.hallId !== hallId);
  next.reservations = (next.reservations ?? []).filter(item => item.hallId !== hallId);
  next.servicesZones = (next.servicesZones ?? []).filter(item => item.hallId !== hallId);
  next.thermalSnapshots = next.thermalSnapshots?.filter(item => item.hallId !== hallId);
  const oldPodIds = new Set(project.equipment.filter(e => previous.has(e.id)).map(e => e.podId));
  next.schedule.waves = next.schedule.waves.map(w => ({...w,podIds:w.podIds.filter(id=>!oldPodIds.has(id))})).filter(w=>w.podIds.length);
  // Explicit cable overrides refer to the old stable endpoint identities.
  if (project.network.cableEdits?.some(edit => previous.has(edit.from.equipmentId) || previous.has(edit.to.equipmentId))) throw Error('mixed-cable-edits');
  const usedIds = new Set([...next.equipment.map(e => e.id), ...next.schedule.waves.map(w => w.id)]);
  const nextId = (base: string) => {
    let id = base;
    for (let i = 2; usedIds.has(id); i++) id = base + '-' + i;
    usedIds.add(id);
    return id;
  };
  const parts=plans.map((plan,i)=>{
    const section = sections[i];
    const part: Project = {
      ...structuredClone(project), halls:[{...structuredClone(sourceHall),outline:undefined,holes:undefined,keepouts:[]}], clusters:undefined, facilitySpaces:[],
      scalableUnits:[structuredClone(plan)], equipment:[], containments:[], trays:[], busways:[], servicesZones:[], reservations:[],
      schedule:{...project.schedule,waves:[]}, network:{...structuredClone(project.network),scaleOut:scalableUnitFabric(project,plan),cableEdits:undefined},
    };
    const generated = autoSizeHall(part,hallId,{
      ...section, templateId:plan.templateId, autoSize:true, rightSize:true, budgets:'hold',
      marginM:1.2, podsPerWave:2, crahStrategy:'perimeter', crahWalls:'auto',
      crahCatalogId:project.cooling.crahCatalogId, servicesZone:'row-ends', reserveServicePositions:false,
      grid:{auto:true,orientation:'x',columns:1},
    });
    if (!generated.ok || generated.lost) throw Error('mixed-section');
    tagScalableUnits(part,hallId);
    if (part.equipment.filter(e=>e.meta?.suDefinitionId===plan.id && e.catalogId===plan.platformId).length!==plan.count*plan.computeRacks) throw Error('mixed-section');
    return part;
  });
  const sectionsPlaced=placeSections(project,sourceHall,parts.map(part=>part.halls[0]));
  for(const [i,part] of parts.entries()){
    const plan=plans[i],zone=sectionsPlaced[i];
    const move = <T extends Vec2>(pos:T):T => ({...pos,x:pos.x+zone.x,y:pos.y+zone.y});
    const suffix = '-su' + (i+1);
    const key = (id: string) => id + suffix;
    const ids = new Map(part.equipment.map(e=>[e.id,nextId(key(e.id))]));
    const waveIds = new Map(part.schedule.waves.map(w=>[w.id,nextId(hallId+'-'+key(w.id))]));
    const podKey = (id: string) => hallId+'-'+key(id);
    // Keep the pod prefix used by routing, while namespacing every section membership.
    const pod = (id: string) => id+'-'+hallId+suffix;
    const row = (id: string) => id+'-'+hallId+suffix;
    const name = (tag: string) => 'SU'+(i+1)+'-'+tag;
    next.equipment.push(...part.equipment.map(e=>({...e,id:ids.get(e.id)!,tag:name(e.tag),position:move(e.position),
      ...(independent?{meta:{...e.meta,suFabricId:plan.id}}:{}),
      rowId:e.rowId?row(e.rowId):undefined,podId:e.podId?pod(e.podId):undefined,waveId:e.waveId?waveIds.get(e.waveId):undefined})));
    next.containments.push(...part.containments.map(item=>({...item,id:podKey(item.id),rect:move(item.rect),podId:item.podId?pod(item.podId):undefined})));
    next.trays!.push(...(part.trays??[]).map(item=>({...item,id:podKey(item.id),points:item.points.map(move)})));
    next.busways!.push(...(part.busways??[]).map(item=>({...item,id:podKey(item.id),points:item.points.map(move),tapoffs:item.tapoffs.map(t=>({...move(t),equipmentId:ids.get(t.equipmentId)??t.equipmentId}))})));
    next.reservations!.push(...(part.reservations??[]).map(item=>({...item,id:podKey(item.id),rect:move(item.rect),rowId:item.rowId?row(item.rowId):undefined,waveId:item.waveId?waveIds.get(item.waveId):undefined})));
    next.servicesZones!.push(...(part.servicesZones??[]).map(item=>({...item,rect:move(item.rect)})));
    next.schedule.waves.push(...part.schedule.waves.map(w=>({...w,id:waveIds.get(w.id)!,name:plan.name+' · '+w.name,podIds:w.podIds.map(pod)})));
  }
  hall.mixedScalableUnitLayout = true;
  if(independent)hall.installedSuFabrics=plans.map(plan=>({id:plan.id,name:plan.name,scaleOut:scalableUnitFabric(project,plan)}));
  else delete hall.installedSuFabrics;
  hall.width = Math.max(hall.width,...sectionsPlaced.map(zone=>zone.x+zone.w));
  hall.depth = Math.max(hall.depth,...sectionsPlaced.map(zone=>zone.y+zone.d));
  const spaces = projectSpaces(next);
  const space = spaces.find(item => item.hallId === hallId)!;
  const plot = next.site.plot;
  if (plot && (space.origin.x<plot.x || space.origin.y<plot.y || space.origin.x+space.width>plot.x+plot.widthM || space.origin.y+space.depth>plot.y+plot.depthM)) throw Error('mixed-site');
  if (spaceOverlapIds(space,spaces).length) throw Error('mixed-site');
  if(!independent)next.network.scaleOut=scalableUnitFabric(next,plans[0]);
  const analysis = analyzeProject(next);
  return {project:next,analysis,zones:sectionsPlaced.map((rect,i)=>({name:plans[i].name,rect}))};
}
