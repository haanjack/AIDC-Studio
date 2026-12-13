import { findCatalogItem } from '../../catalog/catalog.ts';
import { groupBy } from '../../engines/context.ts';
import { regionContainsRect } from '../../facility/geometry.ts';
import { buildHydraulicGraph, evaluateHydraulics, hydraulicSettings, hydraulicFluid, solveHydraulicGraph, type HydraulicEdge, type HydraulicResult } from '../../hydraulics/index.ts';
import { clearanceRect, frontVector, instanceRect, rectsOverlap, round6 } from '../../model/geometry.ts';
import type { EquipmentInstance, Hall, PipeRun, Project, Rect, TcsRoutePlan, TcsZoneRouting } from '../../model/types.ts';
import { blockingKeepouts, rowGroupsFromEquipment } from '../rows.ts';
import {clearsGalleryObstacles,galleryDividerObstacle,galleryFeedBends,galleryFeedProfile,gallerySpanDistance} from '../galleryElevation.ts';
import {galleryServiceAccess} from '../galleryServiceAccess.ts';
import {buildHallPipes,hallGalleryObstacles,pipeOdM,TCS_PIPE_CLEARANCE_M} from '../pipes.ts';

export type CduRouteObjective = 'length' | 'bends' | 'aisle';
export type HeliosCduLayout = 'central' | 'perimeter' | 'compact' | 'partitioned';

export function hasHeliosCduEnclosure(project:Project,hallId:string){
  const walls=project.reservations?.filter(r=>r.hallId===hallId&&r.id.startsWith(`cdu-gallery-wall:${hallId}:`))??[];
  return walls.some(wall=>wall.galleryBoundary==='front')&&walls.every(wall=>wall.galleryBoundary==='front');
}

export function heliosCduLayoutFor(project: Project, hallId: string): HeliosCduLayout | undefined {
  const units = project.equipment.filter(e=>e.hallId===hallId && findCatalogItem(e.catalogId)?.category==='cdu');
  const hall=project.halls.find(h=>h.id===hallId);
  if(!hall || hall.tcsRouting?.mode==='direct-hose' || !units.length
    || units.some(unit=>typeof unit.meta?.coolingZone!=='string'||typeof unit.meta?.pods!=='string'))return;
  if(units.every(unit=>unit.meta?.partitionedGallery===true))return 'partitioned';
  if(units.every(unit=>unit.meta?.compactGallery===true))return 'compact';
  return units.every(unit=>unit.meta?.perimeter===true)?'perimeter':'central';
}

/** Fit the hot-aisle doors and chimney to the two occupied rack rows after moving CDUs out. */
export function fitHeliosGalleryHotAisles(project: Project, hallId: string): void {
  const byPod = groupBy(project.equipment.filter(unit => unit.hallId === hallId && unit.podId), unit => unit.podId!);
  const endFrameAllowanceM = 0.075;
  for (const aisle of project.containments) {
    if (aisle.hallId !== hallId || aisle.kind !== 'hot-aisle' || !aisle.podId) continue;
    const { rect } = aisle;
    const along = rect.w >= rect.d ? 'x' : 'y';
    const across = along === 'x' ? 'y' : 'x';
    const span = along === 'x' ? 'w' : 'd';
    const width = across === 'x' ? 'w' : 'd';
    const racks = (byPod.get(aisle.podId) ?? []).flatMap(unit => {
      const item = findCatalogItem(unit.catalogId);
      if (!item?.category.endsWith('-rack')) return [];
      const front = frontVector(unit.rotationDeg)[across];
      if (front === 0) return [];
      const body = instanceRect(unit, item);
      const rear = front < 0 ? body[across] + body[width] : body[across];
      const boundary = front < 0 ? rect[across] : rect[across] + rect[width];
      if (Math.abs(rear - boundary) > endFrameAllowanceM) return [];
      return [{ body, front }];
    });
    if (!racks.some(rack => rack.front < 0) || !racks.some(rack => rack.front > 0)) continue;
    const start = Math.max(rect[along], round6(Math.min(...racks.map(rack => rack.body[along])) - endFrameAllowanceM));
    const end = Math.min(rect[along] + rect[span], round6(Math.max(...racks.map(rack => rack.body[along] + rack.body[span])) + endFrameAllowanceM));
    if (end <= start || end - start >= rect[span] - 1e-6) continue;
    aisle.centralLayoutRect ??= { ...rect };
    aisle.rect = { ...rect, [along]: start, [span]: round6(end - start) };
  }
}

export function withHeliosCduLayout(project: Project, hallId: string, mode: HeliosCduLayout): Project {
  const current=heliosCduLayoutFor(project,hallId);
  if(!current)throw new Error('Shared-zone rack layout is required.');
  const draft=structuredClone(project),hall=draft.halls.find(hall=>hall.id===hallId)!;
  if(mode===current){
    if (mode === 'partitioned') {
      if (!hasHeliosCduEnclosure(draft, hallId)) closeCduGallery(draft, hall);
      fitHeliosGalleryHotAisles(draft, hallId);
      placeGalleryAirHandlers(draft, hall);
    }
    return draft;
  }
  delete hall.tcsZoneRouting;
  draft.equipment=draft.equipment.filter(unit=>unit.hallId!==hallId||unit.meta?.mechanicalGalleryAir!==true);
  const equipment=draft.equipment.filter(e=>e.hallId===hallId);
  const cdus=equipment.filter(e=>findCatalogItem(e.catalogId)?.category==='cdu');
  if(current!=='central'){
    for(const unit of equipment){
      const {galleryOriginalX,galleryOriginalY,galleryOriginalRotation,...meta}=unit.meta??{};
      if(typeof galleryOriginalX!=='number'||typeof galleryOriginalY!=='number')continue;
      unit.position={x:galleryOriginalX,y:galleryOriginalY};
      if(typeof galleryOriginalRotation==='number')unit.rotationDeg=galleryOriginalRotation as EquipmentInstance['rotationDeg'];
      if(Object.keys(meta).length)unit.meta=meta;
      else delete unit.meta;
    }
    for (const aisle of draft.containments) {
      if (aisle.hallId !== hallId || !aisle.centralLayoutRect) continue;
      aisle.rect = aisle.centralLayoutRect;
      delete aisle.centralLayoutRect;
    }
    for(const unit of cdus){
      const {centralX,centralY,centralRotation,centralRow,perimeter,compactGallery,partitionedGallery,centralDepth,centralWidth,galleryAirZone,...meta}=unit.meta!;
      if(typeof centralX!=='number'||typeof centralY!=='number'||typeof centralRotation!=='number')
        throw new Error('The central CDU positions are missing.');
      unit.position={x:centralX,y:centralY};
      unit.rotationDeg=centralRotation as EquipmentInstance['rotationDeg'];
      if(typeof centralRow==='string')unit.rowId=centralRow;
      if(typeof centralDepth==='number')hall.depth=centralDepth;
      if(typeof centralWidth==='number')hall.width=centralWidth;
      unit.meta=meta;
    }
    if(current==='partitioned'&&draft.reservations){
      draft.reservations=draft.reservations.filter(r=>r.hallId!==hall.id||!r.id.startsWith('cdu-gallery-wall:'));
      if(!draft.reservations.length)delete draft.reservations;
    }
    hall.keepouts=hall.keepouts.filter(k=>!k.id.startsWith('cdu-gallery-door:'));
  }
  if(mode==='central')return draft;
  if(mode==='compact'||mode==='partitioned'){
    placeCompactGallery(draft,hall,cdus,mode==='partitioned');
    if (mode === 'partitioned') {
      closeCduGallery(draft, hall);
      fitHeliosGalleryHotAisles(draft, hallId);
      placeGalleryAirHandlers(draft, hall);
    }
    return draft;
  }
  if(cdus.some(unit=>unit.meta?.headerRouting!=='zone-tree'))throw new Error('The original wall banks require an H header.');
  const rows=rowGroupsFromEquipment(hallId,equipment);
  const models=equipment.flatMap(unit=>{
    const item=findCatalogItem(unit.catalogId);
    return item && item.category!=='switch' && !cdus.includes(unit)?[{unit,item}]:[];
  });
  const zones=[...groupBy(cdus,unit=>String(unit.meta!.coolingZone)).values()].map(units=>{
    const ids=new Set(units.map(unit=>unit.rowId));
    const lanes=rows.filter(row=>ids.has(row.id));
    if(lanes.length!==4||lanes.some(row=>row.axis!=='x'))throw new Error('Perimeter CDU slots require four aligned rack rows per zone.');
    const racks=equipment.filter(unit=>ids.has(unit.rowId)&&findCatalogItem(unit.catalogId)?.category==='gpu-rack');
    const x=(Math.min(...racks.map(unit=>unit.position.x))+Math.max(...racks.map(unit=>unit.position.x)))/2;
    const y=lanes.reduce((sum,row)=>sum+row.center,0)/lanes.length;
    return {units,x,y,north:y<hall.depth/2};
  });
  for(const north of [true,false]){
    const bank=zones.filter(zone=>zone.north===north);
    const columns=[...new Set(bank.map(zone=>round6(zone.x)))].sort((a,b)=>a-b);
    for(const center of columns){
      const column=bank.filter(zone=>round6(zone.x)===center).sort((a,b)=>north?a.y-b.y:b.y-a.y);
      const all=column.flatMap(zone=>zone.units);
      const pitch=Math.max(...all.map(unit=>{
        const item=findCatalogItem(unit.catalogId)!;
        return item.dims.w+item.clearance.sides*2;
      }))+.08;
      let slot=0;
      for(const zone of column)for(const unit of zone.units){
        const item=findCatalogItem(unit.catalogId)!;
        const rotationDeg=north?0:180;
        const setback=item.dims.d/2+item.clearance.rear+.15;
        const position={x:round6(center+(slot++-(all.length-1)/2)*pitch),y:round6(north?setback:hall.depth-setback)};
        const candidate:EquipmentInstance={...unit,position,rotationDeg};
        const body=instanceRect(candidate,item),clearance=clearanceRect(candidate,item);
        const blocker=models.find(other=>rectsOverlap(instanceRect(other.unit,other.item),clearance)
          ||rectsOverlap(clearanceRect(other.unit,other.item),body));
        if(!regionContainsRect(hall,clearance)||hall.keepouts.some(k=>rectsOverlap(k.rect,clearance))
          ||draft.containments.some(c=>c.hallId===hallId&&rectsOverlap(c.rect,body))||blocker)
          throw new Error(`Perimeter CDU position blocked for ${unit.tag}${blocker?` by ${blocker.unit.tag}`:''}.`);
        unit.meta={...unit.meta,perimeter:true,centralX:unit.position.x,centralY:unit.position.y,
          centralRotation:unit.rotationDeg,centralRow:unit.rowId!};
        unit.position=position;
        unit.rotationDeg=rotationDeg;
        delete unit.rowId;
        models.push({unit,item});
      }
    }
  }
  return draft;
}

/** Plan separate elevated recirculation air handlers for newly enclosed CDU banks. */
function placeGalleryAirHandlers(project: Project, hall: Hall): void {
  const model = findCatalogItem('crah-gallery-100')!;
  const maxAirflow = model.capacity!.airflowM3s!;
  const airflowPerCduM3s = 1.4;
  const units = project.equipment.filter(unit => unit.hallId === hall.id &&
    unit.meta?.partitionedGallery === true && findCatalogItem(unit.catalogId)?.category === 'cdu');
  for (const wall of project.reservations ?? []) {
    if (wall.hallId !== hall.id || wall.galleryBoundary !== 'front') continue;
    const along = wall.axis;
    const normal = along === 'x' ? 'y' : 'x';
    const low = wall.id.endsWith(':0:front');
    const outer = normal === 'x' ? hall.width : hall.depth;
    const edge = wall.rect[normal] + (low ? 0 : wall.rect[normal === 'x' ? 'w' : 'd']);
    const start = wall.rect[along];
    const end = start + wall.rect[along === 'x' ? 'w' : 'd'];
    const inside = (unit: EquipmentInstance) => unit.position[along] >= start && unit.position[along] <= end &&
      (low ? unit.position[normal] < edge : unit.position[normal] > edge);
    if (project.equipment.some(unit => unit.hallId === hall.id && unit.meta?.airReturn === 'room-top' && inside(unit) &&
      findCatalogItem(unit.catalogId)?.category === 'crah')) continue;
    const bank = units.filter(inside)
      .sort((a, b) => a.position[along] - b.position[along]);
    if (!bank.length) continue;
    // Reserve a return-air layer above the terminal and keep the tray/header layers below it.
    const elevation = hall.clearHeight - model.dims.h - .6;
    if (elevation < Math.max(...bank.map(unit =>
      (unit.elevation ?? 0) + findCatalogItem(unit.catalogId)!.dims.h)) + .5 || end - start < model.dims.w + .2 ||
      Math.abs(edge - (low ? 0 : outer)) < model.dims.d + .65) {
      throw new Error('The enclosed CDU bank has insufficient room for its independent air handlers.');
    }
    const cdusPerHandler = Math.floor(maxAirflow / airflowPerCduM3s);
    const count = Math.ceil(bank.length / cdusPerHandler);
    for (let i = 0; i < count; i++) {
      const group = bank.slice(Math.floor(i * bank.length / count), Math.floor((i + 1) * bank.length / count));
      const midpoint = (group[0].position[along] + group.at(-1)!.position[along]) / 2;
      const clearance = model.dims.w / 2 + .1;
      const station = Math.max(start + clearance, Math.min(end - clearance, midpoint));
      const setback = model.dims.d / 2 + .15;
      const position = along === 'x' ? { x: station, y: low ? setback : outer - setback }
        : { x: low ? setback : outer - setback, y: station };
      const rotationDeg = normal === 'x' ? low ? 270 : 90 : low ? 0 : 180;
      const tag = `MG-${low ? 'A' : 'B'}-AC${i + 1}`;
      project.equipment.push({
        id: `${wall.id}:air:${i + 1}`, hallId: hall.id, tag, catalogId: model.id, position,
        rotationDeg, elevation: round6(elevation),
        meta: { mechanicalGalleryAir: true, galleryAirZone: wall.id, airReturn: 'room-top',
          supplyAirflowM3s: group.length * airflowPerCduM3s },
      });
      for (const unit of group) unit.meta = { ...unit.meta, galleryAirZone: wall.id };
    }
  }
}

/** Close each gallery with one straight divider between the perpendicular hall walls. */
function closeCduGallery(project:Project,hall:Hall){
  const prefix=`cdu-gallery-wall:${hall.id}:`;
  const previous=(project.reservations??[]).filter(r=>r.hallId===hall.id&&r.id.startsWith(prefix));
  const bands=groupBy(previous,r=>r.id.slice(prefix.length).split(':')[0]);
  if(!bands.size)throw new Error('The CDU enclosure is missing its service divider.');
  const occupied=project.equipment.filter(unit=>unit.hallId===hall.id).flatMap(unit=>{
    const model=findCatalogItem(unit.catalogId);
    return model&&model.category!=='switch'?[{unit,model,body:instanceRect(unit,model)}]:[];
  });
  const walls=[...bands].map(([side,band])=>{
    const base=band.find(wall=>wall.galleryBoundary==='front')??band[0];
    const {axis,rect}=base;
    const span=axis==='x'?'w':'d';
    const length=axis==='x'?hall.width:hall.depth;
    const front={...rect,[axis]:0,[span]:length};
    if(!hall.keepouts.some(k=>k.id===`cdu-gallery-door:${hall.id}:${side}`))
      throw new Error('The CDU enclosure is missing its service door.');
    if(!regionContainsRect(hall,front))
      throw new Error('The straight CDU divider cannot reach both hall walls.');
    return {...base,id:`${prefix}${side}:front`,galleryBoundary:'front' as const,rect:front,dividerHeightM:hall.clearHeight};
  });
  const blockers=[
    ...walls.map(wall=>wall.rect),
    ...blockingKeepouts(hall.keepouts),
    ...project.containments.filter(aisle=>aisle.hallId===hall.id).map(aisle=>aisle.rect),
    ...(project.reservations??[]).filter(r=>r.hallId===hall.id&&r.kind==='room-partition'&&!r.id.startsWith(prefix)).map(r=>r.rect),
  ];
  for(const wall of walls){
    const cross=wall.axis==='x'?'y':'x';
    const depth=cross==='x'?hall.width:hall.depth;
    const direction=wall.id.endsWith(':0:front')?1:-1;
    const span=cross==='x'?'w':'d';
    const itStart=walls.filter(wall=>wall.id.endsWith(':0:front'))
      .reduce((max,wall)=>Math.max(max,wall.rect[cross]+wall.rect[span]),0);
    const itEnd=walls.filter(wall=>wall.id.endsWith(':1:front'))
      .reduce((min,wall)=>Math.min(min,wall.rect[cross]),depth);
    const intersected=occupied.filter(item=>rectsOverlap(wall.rect,item.body));
    if(intersected.some(({unit,model})=>model.category!=='crah'||unit.meta?.mechanicalGalleryAir===true))
      throw new Error('The straight CDU divider intersects stationary equipment.');
    const banks=groupBy(occupied.filter(({unit,model})=>model.category==='crah'&&unit.meta?.mechanicalGalleryAir!==true),
      ({unit})=>`${unit.rotationDeg}:${unit.position[wall.axis]}`);
    for(const bank of banks.values()){
      if(!bank.some(item=>intersected.includes(item)))continue;
      const fixed=occupied.filter(item=>!bank.includes(item));
      const placed:Rect[]=[];
      // Pack from the divider toward the IT room, keeping the original order.
      for(const item of bank.sort((a,b)=>direction*(a.unit.position[cross]-b.unit.position[cross]))){
        const {unit,model}=item;
        const start=unit.position[cross];
        let placement:Pick<EquipmentInstance,'position'|'rotationDeg'>|undefined;
        const inward=frontVector(unit.rotationDeg)[wall.axis];
        const service=clearanceRect(unit,model);
        const laneWidth=wall.axis==='x'?service.w:service.d;
        // Try the existing wall, then nearby perimeter space for overflow units.
        const options=[{lane:0,rotationDeg:unit.rotationDeg}];
        for(const lane of [inward*laneWidth,-inward*laneWidth/2,inward*laneWidth*1.5]){
          for(const turn of [0,90,270]){
            const rotationDeg=((unit.rotationDeg+turn)%360) as EquipmentInstance['rotationDeg'];
            options.push({lane,rotationDeg});
          }
        }
        for(const {lane,rotationDeg} of options){
          for(let step=0;step<Math.ceil(depth/.05)*(lane?2:1);step++){
            const offset=lane?Math.ceil(step/2)*.05*(step%2===0?1:-1):step*.05;
            const position={...unit.position,[cross]:round6(start+direction*offset),[wall.axis]:round6(unit.position[wall.axis]+lane)};
            const candidate={...unit,position,rotationDeg};
            const body=instanceRect(candidate,model),clearance=clearanceRect(candidate,model);
            if(clearance[cross]<itStart-1e-6||clearance[cross]+clearance[span]>itEnd+1e-6
              ||!regionContainsRect(hall,clearance)||[...blockers,...placed].some(rect=>rectsOverlap(clearance,rect))
              ||fixed.some(other=>rectsOverlap(clearance,other.body)||rectsOverlap(body,clearanceRect(other.unit,other.model))))continue;
            placement={position,rotationDeg};
            item.body=body;
            placed.push(clearance);
            break;
          }
          if(placement)break;
        }
        if(!placement)throw new Error('The air handler bank cannot be moved clear of the straight CDU divider.');
        if(placement.position.x===unit.position.x&&placement.position.y===unit.position.y&&placement.rotationDeg===unit.rotationDeg)continue;
        unit.meta={...unit.meta,galleryOriginalX:unit.meta?.galleryOriginalX??unit.position.x,
          galleryOriginalY:unit.meta?.galleryOriginalY??unit.position.y,galleryOriginalRotation:unit.meta?.galleryOriginalRotation??unit.rotationDeg};
        Object.assign(unit,placement);
      }
    }
  }
  project.reservations=[...(project.reservations??[]).filter(r=>r.hallId!==hall.id||!r.id.startsWith(prefix)),...walls];
}

function placeCompactGallery(project:Project,hall:Hall,cdus:EquipmentInstance[],partitioned:boolean){
  const fixed=project.equipment.filter(e=>e.hallId===hall.id&&!cdus.includes(e)).flatMap(unit=>{
    const item=findCatalogItem(unit.catalogId);
    return item&&item.category!=='switch'?[{body:instanceRect(unit,item),service:clearanceRect(unit,item),rack:item.category.endsWith('-rack')}]:[];
  });
  const rows=rowGroupsFromEquipment(hall.id,project.equipment.filter(e=>e.hallId===hall.id&&findCatalogItem(e.catalogId)?.category==='gpu-rack'));
  const axis=rows[0]?.axis;
  if(!axis||rows.some(row=>row.axis!==axis))throw new Error('The outer banks require aligned rack rows.');
  const normal=axis==='x'?'y':'x', length=axis==='x'?hall.width:hall.depth, depth=axis==='x'?hall.depth:hall.width;
  const along=axis==='x'?'w':'d', across=axis==='x'?'d':'w';
  const rect=(a:number,c:number,w:number,d:number):Rect=>axis==='x'?{x:a,y:c,w,d}:{x:c,y:a,w:d,d:w};
  const aisle=hall.layoutPolicy?.corridors?.egressM??1.2;
  const margin=.15, wallDepth=.2;
  const zoneGroups=[...groupBy(cdus,unit=>String(unit.meta?.coolingZone)).values()].map(units=>{
    const pods=new Set(String(units[0].meta?.pods).split(','));
    const served=rows.filter(row=>row.podId&&pods.has(row.podId));
    if(!served.length)throw new Error('Missing rows for a CDU cooling zone.');
    const a=(Math.min(...served.map(row=>row.a0))+Math.max(...served.map(row=>row.a1)))/2;
    const c=(Math.min(...served.map(row=>row.center))+Math.max(...served.map(row=>row.center)))/2;
    return {units,a,c};
  });
  const maxWidth=Math.max(...cdus.map(unit=>findCatalogItem(unit.catalogId)!.dims.w));
  const racks=fixed.filter(item=>item.rack);
  const lowRack=Math.min(...racks.map(item=>item.body[normal]));
  const highRack=Math.max(...racks.map(item=>item.body[normal]+item.body[across]));
  const boundaries=[Math.max(margin+maxWidth/2,lowRack-aisle-maxWidth/2-(partitioned?wallDepth:0)),
    Math.min(depth-margin-maxWidth/2,highRack+aisle+maxWidth/2+(partitioned?wallDepth:0))];
  const occupied=[...fixed];
  const walls:{side:number;position:number;left:number;right:number;door:number}[]=[];
  const rackCenter=(lowRack+highRack)/2;
  const banks=zoneGroups.length===1
    ?lowRack>=depth-highRack?[zoneGroups,[]]:[[],zoneGroups]
    :[zoneGroups.filter(zone=>zone.c<rackCenter-1e-6),zoneGroups.filter(zone=>zone.c>rackCenter+1e-6)];
  if(zoneGroups.length>1){
    const middle=zoneGroups.filter(zone=>Math.abs(zone.c-rackCenter)<=1e-6).sort((a,b)=>a.a-b.a);
    const counts=banks.map(bank=>bank.reduce((total,zone)=>total+zone.units.length,0));
    for(const zone of middle){
      const side=counts[0]<=counts[1]?0:1;
      banks[side].push(zone);
      counts[side]+=zone.units.length;
    }
  }
  for(const [side,zones] of banks.entries()){
    if(!zones.length)continue;
    const rotationDeg=axis==='x'?(side===0?270:90):(side===0?0:180);
    const units=zones.sort((a,b)=>a.a-b.a||a.c-b.c).flatMap(zone=>zone.units);
    const items=units.map(unit=>findCatalogItem(unit.catalogId)!);
    const offsets=[0];
    for(let i=1;i<items.length;i++){
      const prev=items[i-1], item=items[i], forward=rotationDeg===0||rotationDeg===270;
      offsets.push(offsets[i-1]+(prev.dims.d+item.dims.d)/2+
        Math.max(forward?prev.clearance.front:prev.clearance.rear,forward?item.clearance.rear:item.clearance.front)+.08);
    }
    const run=offsets.at(-1)!;
    if(run+(items[0].dims.d+items.at(-1)!.dims.d)/2>length)throw new Error('There is insufficient outer wall length for the CDU bank.');
    // Space neighboring groups to follow the rack columns they serve, then
    // progressively close those gaps if a wall has less usable length.
    const zoneGaps:number[]=[];
    let first=0,extra=0;
    let previous:{rackCenter:number;bankCenter:number}|undefined;
    for(const zone of zones){
      const end=first+zone.units.length;
      const bankCenter=(offsets[first]+offsets[end-1])/2;
      if(previous)extra+=Math.max(0,zone.a-previous.rackCenter-(bankCenter-previous.bankCenter));
      for(let i=first;i<end;i++)zoneGaps.push(extra);
      previous={rackCenter:zone.a,bankCenter};
      first=end;
    }
    const desired=zones.reduce((sum,zone)=>sum+zone.a*zone.units.length,0)/units.length;
    const edge=side===0?margin+maxWidth/2:depth-margin-maxWidth/2;
    const step=.15;
    const offsetSteps=Math.ceil(length/step);
    const normalSteps=Math.ceil(Math.abs(edge-boundaries[side])/step);
    let selected:{candidate:EquipmentInstance;body:Rect;service:Rect}[]|undefined;
    for(let cStep=0;cStep<=normalSteps&&!selected;cStep++){
      const c=boundaries[side]+Math.sign(edge-boundaries[side])*Math.min(cStep*step,Math.abs(edge-boundaries[side]));
      if(side===0?c+maxWidth/2+aisle+(partitioned?wallDepth:0)>lowRack+1e-6:c-maxWidth/2-aisle-(partitioned?wallDepth:0)<highRack-1e-6)continue;
      for(const scale of extra>0?[1,.75,.5,.25,0]:[0]){
        const stations=offsets.map((offset,i)=>offset+zoneGaps[i]*scale);
        if(stations.at(-1)!+(items[0].dims.d+items.at(-1)!.dims.d)/2>length)continue;
        const target=desired-stations.reduce((sum,position)=>sum+position,0)/units.length;
        for(let i=0;i<=offsetSteps&&!selected;i++){
          const a=target+(i%2===0?-1:1)*Math.ceil(i/2)*step;
          const placed=units.map((unit,index)=>{
            const position=axis==='x'?{x:round6(a+stations[index]),y:round6(c)}:{x:round6(c),y:round6(a+stations[index])};
            const candidate:EquipmentInstance={...unit,position,rotationDeg};
            return {candidate,body:instanceRect(candidate,items[index]),service:clearanceRect(candidate,items[index])};
          });
          if(placed.some(({body,service})=>!regionContainsRect(hall,service)
            ||hall.keepouts.some(k=>rectsOverlap(service,k.rect))
            ||project.containments.some(conf=>conf.hallId===hall.id&&rectsOverlap(service,conf.rect))
            ||occupied.some(other=>rectsOverlap(other.body,service)||rectsOverlap(other.service,body))))continue;
          selected=placed;
        }
        if(selected)break;
      }
    }
    if(!selected)throw new Error('The CDU bank and its service aisle do not fit against the outer wall.');
    for(const [{candidate,body,service},unit] of selected.map((choice,i)=>[choice,units[i]] as const)){
      unit.meta={...unit.meta,perimeter:true,compactGallery:true,...(partitioned?{partitionedGallery:true}:{}),
        centralX:unit.position.x,centralY:unit.position.y,centralRotation:unit.rotationDeg,...(unit.rowId?{centralRow:unit.rowId}:{}),
        centralDepth:hall.depth,centralWidth:hall.width};
      unit.position=candidate.position;
      unit.rotationDeg=candidate.rotationDeg;
      delete unit.rowId;
      occupied.push({body,service,rack:false});
    }
    if(partitioned){
      const left=Math.min(...selected.map(item=>item.service[axis]));
      const right=Math.max(...selected.map(item=>item.service[axis]+item.service[along]));
      const position=side===0?Math.max(...selected.map(item=>item.body[normal]+item.body[across])):
        Math.min(...selected.map(item=>item.body[normal]))-wallDepth;
      const doors=selected.slice(1).map((item,i)=>(selected![i].body[axis]+selected![i].body[along]+item.body[axis])/2);
      const door=doors.find(center=>!occupied.some(item=>rectsOverlap(item.body,rect(center-aisle/2,position-wallDepth,aisle,3*wallDepth))));
      if(door===undefined)throw new Error('No clear service-door opening in the outer CDU bank.');
      walls.push({side,position,left,right,door});
    }
  }
  const dividerHeightM=Math.min(hall.clearHeight,Math.max(...cdus.map(unit=>(unit.elevation??0)+findCatalogItem(unit.catalogId)!.dims.h))+.05);
  for(const {side,position,left,right,door} of walls){
    const spans=[[left,door-aisle/2],[door+aisle/2,right]];
    project.reservations??=[];
    for(const [i,[start,end]] of spans.entries()){
      if(end<=start)continue;
      project.reservations.push({id:`cdu-gallery-wall:${hall.id}:${side}:${i}`,hallId:hall.id,kind:'room-partition',
        rect:rect(start,position,end-start,wallDepth),positions:0,axis,zone:'separate-room',dividerHeightM});
    }
    hall.keepouts.push({id:`cdu-gallery-door:${hall.id}:${side}`,kind:'door',rect:rect(door-aisle/2,position,aisle,wallDepth)});
  }
  // Keep the origin and the rack positions. Trim only the trailing edge of a rectangular hall.
  const extents=[...occupied.map(item=>item.service),...hall.keepouts.map(item=>item.rect),
    ...project.containments.filter(item=>item.hallId===hall.id).map(item=>item.rect),
    ...(project.reservations??[]).filter(item=>item.hallId===hall.id).map(item=>item.rect)];
  const overhead=[
    ...(project.trays??[]).filter(tray=>tray.hallId===hall.id).flatMap(tray=>tray.points.map(point=>point[normal]+tray.widthM/2)),
    ...(project.busways??[]).filter(busway=>busway.hallId===hall.id).flatMap(busway=>busway.points.map(point=>point[normal])),
  ];
  const zones=(project.servicesZones??[]).filter(zone=>zone.hallId===hall.id).map(zone=>zone.rect);
  const last=Math.max(...extents.map(item=>item[normal]+item[across]),...overhead,...zones.map(item=>item[normal]+item[across]));
  if(!hall.outline&&!hall.holes?.length&&last+margin<depth){
    const tile=Number.isFinite(hall.tileSize)&&hall.tileSize>0?hall.tileSize:0.6;
    const snapped=round6(Math.ceil((last+margin)/tile)*tile);
    if(axis==='x')hall.depth=Math.min(hall.depth,snapped);
    else hall.width=Math.min(hall.width,snapped);
  }
}

export function compareHeliosCduLayouts(project: Project, hallId: string, optimizeRoutes = false, objective:CduRouteObjective='length') {
  const modes:HeliosCduLayout[]=['central'];
  if(project.equipment.some(unit=>unit.hallId===hallId&&unit.meta?.headerRouting==='zone-tree'))modes.push('perimeter');
  modes.push('compact','partitioned');
  return modes.map(mode=>{
    let draft:Project;
    try {draft=withHeliosCduLayout(project,hallId,mode);}
    catch (err) {
      return {mode,pipeM:null,racks:0,cdus:0,farthestRack:null,farthestRouteM:null,farthestRackDpKPa:null,
        minimumNormalLpm:null,minimumFailoverLpm:null,minClearanceMm:null,requiredFlowLpm:null,failoverCount:0,
        totalM2:null,itM2:null,verifies:false,baselinePipeM:null,feedHeights:undefined,feedBends:0,feedRiseM:0,aisleFeeds:0,feedPeakM:0,inclinedFeeds:0,
        access:undefined,route:undefined,error:err instanceof Error?err.message:String(err)};
    }
    const hall=draft.halls.find(hall=>hall.id===hallId)!;
    const hallEquipment=draft.equipment.filter(unit=>unit.hallId===hallId);
    const obstacles=hallGalleryObstacles(hall,rowGroupsFromEquipment(hallId,hallEquipment),hallEquipment,draft.containments,draft);
    const floorBlockers=[...blockingKeepouts(hall.keepouts),...obstacles.filter(box=>box.min.z===0).map(({min,max})=>
      ({x:min.x,y:min.y,w:max.x-min.x,d:max.y-min.y})),...hallEquipment.flatMap(unit=>{
      const item=findCatalogItem(unit.catalogId);
      return item&&item.category!=='switch'?[instanceRect(unit,item)]:[];
    })];
    const inspect=galleryServiceAccess(hall,floorBlockers,obstacles);
    const metrics=(runs:readonly PipeRun[])=>galleryMetrics(runs,inspect);
    const evaluate=()=>evaluateLayout(draft,hallId,mode,metrics,obstacles);
    const current=hall.tcsZoneRouting;
    if(!optimizeRoutes){
      const result=evaluate();
      return {...result,baselinePipeM:result.pipeM,route:current};
    }
    delete hall.tcsZoneRouting;
    const baseline=evaluate();
    const cduTrees=draft.equipment.some(unit=>unit.hallId===hallId&&unit.meta?.headerRouting==='zone-tree');
    if(mode==='central'&&!cduTrees)return {...baseline,baselinePipeM:baseline.pipeM,route:undefined};
    const trunks=['center','gap-start','gap-end','outer-start','outer-end','bank'] as const;
    const settings=hydraulicSettings(draft.cooling.hydraulics);
    const signatures=new Set<string>();
    type Score=ReturnType<typeof metrics>&{pipeM:number};
    type ZoneChoice=Score&{id:number;policy:TcsRoutePlan;spans:ReturnType<typeof pipeSpans>;verifies:()=>boolean};
    const unitsByZone=groupBy(hallEquipment.filter(unit=>unit.meta?.perimeter===true),unit=>String(unit.meta?.coolingZone));
    const zoneByCdu=new Map([...unitsByZone].flatMap(([zone,units])=>units.map(unit=>[unit.id,zone] as const)));
    const zoneChoices=new Map<string,ZoneChoice[]>();
    const zoneSignatures=new Map<string,Set<string>>();
    let choiceId=0;
    const compare=(a:Score,b:Score)=>{
      if(objective==='length')return a.pipeM-b.pipeM||a.feedBends-b.feedBends;
      const access=objective==='aisle'?(a.access?.blocked.length??0)-(b.access?.blocked.length??0):0;
      return access||(objective==='aisle'?a.inclinedFeeds-b.inclinedFeeds||a.feedPeakM-b.feedPeakM:0)
        ||a.feedBends-b.feedBends||Math.round((a.feedRiseM-b.feedRiseM)*1e6)
        ||b.aisleFeeds-a.aisleFeeds||a.pipeM-b.pipeM;
    };
    const measure=(route:TcsZoneRouting,collectZones=false)=>{
      hall.tcsZoneRouting=route;
      const {graph,network}=buildHydraulicGraph(draft,hallId,{...settings,offlineCduIds:[]});
      const pumps=graph.edges.filter(edge=>edge.kind==='pump'&&!edge.disabled);
      if(collectZones&&unitsByZone.size>1){
        const byZone=groupBy(network.runs,run=>zoneByCdu.get(run.cduIds[0])??'');
        const runZones=new Map(network.runs.map(run=>[run.id,zoneByCdu.get(run.cduIds[0])??'']));
        const pipeEdges=groupBy(graph.edges.filter(edge=>edge.kind==='pipe'),edge=>runZones.get(edge.runIds?.[0]??'')??'');
        for(const [zone,units] of unitsByZone){
          if(pumps.filter(pump=>zoneByCdu.get(pump.equipmentId!)===zone).length!==units.length)continue;
          const runs=byZone.get(zone)??[];
          const seen=zoneSignatures.get(zone)??new Set<string>();
          zoneSignatures.set(zone,seen);
          const signature=JSON.stringify(runs.map(run=>run.points));
          if(seen.has(signature))continue;
          seen.add(signature);
          if(!acyclicPipes(pipeEdges.get(zone)??[]))continue;
          if(!adjustedHeadersClear(runs,()=>route,obstacles))continue;
          const spans=pipeSpans(runs,()=>zone);
          if(minimumPipeClearance(spans)<TCS_PIPE_CLEARANCE_M.value-1e-6)continue;
          const choices=zoneChoices.get(zone)??[];
          const pipes=pipeEdges.get(zone)??[];
          const pipeNodes=new Set(pipes.flatMap(edge=>[edge.from,edge.to]));
          const endpoints=graph.edges.filter(edge=>edge.kind!=='pipe'&&pipeNodes.has(edge.from)&&pipeNodes.has(edge.to));
          const {feedProfile:_,...policy}=route;
          choices.push({id:choiceId++,policy,spans,pipeM:pipes.reduce((sum,pipe)=>sum+pipe.lengthM!,0),...metrics(runs),
            verifies:zoneRehearsal(draft,hallId,settings,graph.nodes,[...pipes,...endpoints],runs)});
          zoneChoices.set(zone,choices);
        }
      }
      if(pumps.length!==baseline.cdus)return;
      const signature=JSON.stringify(network.runs.filter(run=>run.part==='zone-trunk'||run.id.includes(':gallery-feed')).map(run=>run.points));
      if(signatures.has(signature))return;
      signatures.add(signature);
      return {route,pipeM:graph.edges.reduce((sum,edge)=>sum+(edge.kind==='pipe'?edge.lengthM!:0),0),...metrics(network.runs)};
    };
    let winner=baseline;
    let selected:TcsZoneRouting|undefined;
    if(mode==='central'){
      const choices=trunks.slice(1).flatMap(trunk=>measure({trunk,feed:'center',alignFeed:false})??[]).sort(compare);
      for(const trial of choices){
        if(winner.verifies&&compare(trial,winner)>=0)break;
        hall.tcsZoneRouting=trial.route;
        const result=evaluate();
        if(!result.verifies||result.racks!==baseline.racks)continue;
        winner=result;
        selected=trial.route;
        break;
      }
      return {...winner,baselinePipeM:baseline.pipeM,route:selected};
    }
    const profile={feedProfile:'single-transition'} as const;
    const policies:TcsRoutePlan[]=[];
    const rackTiers=[
      [undefined,undefined],[undefined,'above-first-tray'],[undefined,'above-trays'],
      ['above-first-tray',undefined],['above-first-tray','above-trays'],['above-trays',undefined],
    ] as const;
    for(const trunk of trunks)for(const feed of ['near','center','far'] as const)
      for(const straightFeed of ['level','setback','aisle'] as const)
        for(const [rackSupplyTier,rackReturnTier] of feed==='near'?rackTiers:[rackTiers[0]]){
      for(const alignFeed of straightFeed==='aisle'?[true,false]:[true]){
        policies.push({trunk,feed,alignFeed,straightFeed,rackSupplyTier,rackReturnTier});
      }
    }
    if(current?.feedProfile===profile.feedProfile){
      hall.tcsZoneRouting=current;
      const incumbent=evaluate();
      if(incumbent.verifies&&incumbent.racks===baseline.racks){
        winner=incumbent;
        selected=current;
      }
    }
    const choices=policies.flatMap(policy=>measure({...policy,...profile},true)??[]).sort(compare);
    for(const trial of choices){
      if(selected&&compare(trial,winner)>=0)break;
      hall.tcsZoneRouting=trial.route;
      const result=evaluate();
      if(!result.verifies||result.racks!==baseline.racks)continue;
      winner=result;
      selected=trial.route;
      break;
    }
    if(!selected&&zoneChoices.size===unitsByZone.size&&unitsByZone.size>1){
      const groups=[...zoneChoices].sort(([,a],[,b])=>a.length-b.length);
      for(const [,choices] of groups)choices.sort(compare);
      const compatible=new Map<string,boolean>();
      const fits=(a:ZoneChoice,b:ZoneChoice)=>{
        const key=a.id<b.id?`${a.id}:${b.id}`:`${b.id}:${a.id}`;
        const cached=compatible.get(key);
        if(cached!==undefined)return cached;
        const clear=a.spans.every(span=>b.spans.every(other=>spanClearance(span,other,TCS_PIPE_CLEARANCE_M.value)>=TCS_PIPE_CLEARANCE_M.value-1e-6));
        compatible.set(key,clear);
        return clear;
      };
      function* assemble(remaining:typeof groups,zones:Record<string,TcsRoutePlan>):Generator<Record<string,TcsRoutePlan>>{
        const [first,...rest]=remaining;
        if(!first){yield zones;return;}
        const [zone,options]=first;
        for(const option of options){
          if(!option.verifies())continue;
          const feasible=rest.map(([id,choices]):[string,ZoneChoice[]]=>[id,choices.filter(other=>fits(option,other)&&other.verifies())]);
          if(feasible.some(([,choices])=>!choices.length))continue;
          yield* assemble(feasible,{...zones,[zone]:option.policy});
        }
      }
      for(const zones of assemble(groups,{})){
        const route:TcsZoneRouting={...profile,trunk:'center',feed:'near',alignFeed:true,zones};
        hall.tcsZoneRouting=route;
        const result=evaluate();
        if(!result.verifies||result.racks!==baseline.racks)continue;
        winner=result;
        selected=route;
        break;
      }
    }
    if(!selected)return {...baseline,baselinePipeM:baseline.pipeM,verifies:false,profileUnavailable:true,route:undefined};
    if(objective!=='length'&&!selected.zones&&unitsByZone.size>1){
      const ids=new Set(hallEquipment.filter(unit=>unit.meta?.perimeter===true).map(unit=>String(unit.meta?.coolingZone)));
      for(const zone of ids){
        const previous=selected;
        const choices=policies.filter(policy=>policy.feed==='near'&&policy.trunk!=='outer-start')
          .flatMap(policy=>{
            const trial=measure({...previous,zones:{...previous.zones,[zone]:policy}});
            return trial&&compare(trial,winner)<0?[trial]:[];
          }).sort(compare);
        for(const trial of choices){
          hall.tcsZoneRouting=trial.route;
          const result=evaluate();
          if(!result.verifies||result.racks!==baseline.racks)continue;
          selected=trial.route;
          winner=result;
          break;
        }
      }
    }
    return {...winner,baselinePipeM:baseline.pipeM,route:selected};
  });
}

function galleryMetrics(runs:readonly PipeRun[],inspect:ReturnType<typeof galleryServiceAccess>){
  const feeds=runs.filter(run=>run.id.includes(':gallery-feed'));
  const height=(system:PipeRun['system'])=>Math.max(0,...feeds
    .filter(run=>run.system===system).flatMap(run=>run.points.map(point=>point.z)));
  const feedHeights=feeds.length?{supply:height('tcs-supply'),return:height('tcs-return')}:undefined;
  return {
    feedHeights,
    inclinedFeeds:feeds.filter(run=>galleryFeedProfile(run.points).transitions>0).length,
    feedPeakM:feedHeights?Math.max(feedHeights.supply,feedHeights.return):0,
    feedBends:feeds.reduce((sum,run)=>sum+galleryFeedBends(run.points),0),
    feedRiseM:feeds.reduce((sum,run)=>sum+run.points.slice(1).reduce((distance,point,index)=>
      distance+Math.abs(point.z-run.points[index].z),0),0),
    aisleFeeds:feeds.filter(run=>run.serviceAisle).length,
    access:feeds.length?inspect(feeds,run=>pipeOdM(run.dnMM)/2+TCS_PIPE_CLEARANCE_M.value):undefined,
  };
}

function adjustedHeadersClear(runs:readonly PipeRun[],policyFor:(run:PipeRun)=>TcsRoutePlan|undefined,
  obstacles:ReturnType<typeof hallGalleryObstacles>){
  return runs.every(run=>{
    if(run.kind!=='branch'&&run.part!=='row'&&run.part!=='zone-trunk'&&!run.id.includes(':gallery-'))return true;
    const policy=policyFor(run);
    const tier=run.system==='tcs-return'?policy?.rackReturnTier:policy?.rackSupplyTier;
    return !tier||clearsGalleryObstacles(run.points,obstacles,pipeOdM(run.dnMM)/2+TCS_PIPE_CLEARANCE_M.value,run.id.includes(':gallery-feed'));
  });
}

function pipeSpans(runs:readonly PipeRun[],zoneFor:(run:PipeRun)=>unknown){
  return runs.flatMap(run=>run.points.slice(1).map((b,index)=>{
    const a=run.points[index];
    return {a,b,inclined:a.z!==b.z&&(a.x!==b.x||a.y!==b.y),system:run.system,zone:zoneFor(run),galleryFeed:run.id.includes(':gallery-feed'),
      radius:pipeOdM(run.dnMM)/2,
      x:[Math.min(a.x,b.x),Math.max(a.x,b.x)],y:[Math.min(a.y,b.y),Math.max(a.y,b.y)],z:[Math.min(a.z,b.z),Math.max(a.z,b.z)]};
  }));
}

type PipeSpan=ReturnType<typeof pipeSpans>[number];
const axisGap=(a:number[],b:number[])=>Math.max(a[0]-b[1],b[0]-a[1],0);
function spanClearance(a:PipeSpan,b:PipeSpan,limit:number){
  const lowerBound=Math.hypot(axisGap(a.x,b.x),axisGap(a.y,b.y),axisGap(a.z,b.z))-a.radius-b.radius;
  return lowerBound<limit&&(a.inclined||b.inclined)?gallerySpanDistance(a.a,a.b,b.a,b.b)-a.radius-b.radius:lowerBound;
}

function minimumPipeClearance(spans:readonly PipeSpan[]){
  if(spans.length<2)return Infinity;
  const sorted=[...spans].sort((a,b)=>a.x[0]-b.x[0]);
  let maxRadius=0;
  for(const s of sorted)if(s.radius>maxRadius)maxRadius=s.radius;
  let minimum=Infinity;
  for(let i=0;i<sorted.length-1;i++){
    const a=sorted[i];
    const ax1=a.x[1],ar=a.radius;
    for(let j=i+1;j<sorted.length;j++){
      const b=sorted[j];
      const gx=b.x[0]-ax1;
      if(gx-ar-maxRadius>=minimum)break;
      if(a.system===b.system&&a.zone===b.zone)continue;
      const rSum=ar+b.radius;
      const gx0=gx>0?gx:0;
      const gy=axisGap(a.y,b.y);
      if(gy-rSum>=minimum)continue;
      const gz=axisGap(a.z,b.z);
      if(gz-rSum>=minimum)continue;
      const lowerBound=Math.hypot(gx0,gy,gz)-rSum;
      if(lowerBound>=minimum)continue;
      const c=a.inclined||b.inclined?gallerySpanDistance(a.a,a.b,b.a,b.b)-rSum:lowerBound;
      if(c<minimum)minimum=c;
    }
  }
  return minimum;
}

function acyclicPipes(edges:readonly {from:number;to:number}[]){
  const parent=new Map<number,number>();
  const component=(node:number)=>{
    while(parent.has(node)){
      const next=parent.get(node)!;
      if(parent.has(next))parent.set(node,parent.get(next)!);
      node=next;
    }
    return node;
  };
  return edges.every(edge=>{
    const from=component(edge.from),to=component(edge.to);
    if(from===to)return false;
    parent.set(from,to);
    return true;
  });
}

const healthy=(result:HydraulicResult)=>result.converged&&!result.warnings.length
  &&result.racks.length>0&&result.racks.every(rack=>rack.flowLpm>=rack.requiredFlowLpm);

/** Independent zones can qualify their pump scenarios once before joining the hall. */
function zoneRehearsal(project:Project,hallId:string,settings:ReturnType<typeof hydraulicSettings>,
  nodes:ReturnType<typeof buildHydraulicGraph>['graph']['nodes'],edges:readonly HydraulicEdge[],runs:PipeRun[]){
  const fromOld=[...new Set(edges.flatMap(edge=>[edge.from,edge.to]))];
  const index=new Map(fromOld.map((id,i)=>[id,i]));
  const localNodes=fromOld.map(id=>nodes[id]);
  const localEdges=edges.map(edge=>({...edge,from:index.get(edge.from)!,to:index.get(edge.to)!}));
  const offline=new Set(settings.offlineCduIds);
  const pumps=localEdges.filter(edge=>edge.kind==='pump');
  const spare=pumps.find(pump=>offline.has(pump.equipmentId!));
  const active=pumps.filter(pump=>!offline.has(pump.equipmentId!));
  const fluid=hydraulicFluid(settings);
  let result:boolean|undefined;
  return ()=>{
    if(result!==undefined)return result;
    if(!spare||active.length+1!==pumps.length)return result=false;
    const run=(offlineCduIds:string[])=>{
      const graph={nodes:localNodes,edges:localEdges.map(edge=>edge.kind==='pump'&&offlineCduIds.includes(edge.equipmentId!)
        ?{...edge,disabled:true}:edge)};
      const solution=solveHydraulicGraph(graph,fluid);
      return healthy(evaluateHydraulics(project,{hallId,settings:{...settings,offlineCduIds},fluid,graph,network:{hallId,runs,fittings:[]},unmappedRackIds:[],solution}));
    };
    return result=run([spare.equipmentId!])&&active.every(unit=>run([unit.equipmentId!]));
  };
}

function evaluateLayout(draft:Project,hallId:string,mode:HeliosCduLayout,metrics:(runs:readonly PipeRun[])=>ReturnType<typeof galleryMetrics>,
  obstacles:ReturnType<typeof hallGalleryObstacles>) {
  const hall=draft.halls.find(hall=>hall.id===hallId)!;
  const actualDepth=hall.depth,actualWidth=hall.width;
  const walls=(draft.reservations??[]).filter(r=>r.hallId===hallId&&r.id.startsWith('cdu-gallery-wall:'));
  const totalM2=actualWidth*actualDepth;
  const bands=groupBy(walls.filter(wall=>wall.galleryBoundary!=='end'),wall=>`${wall.axis}:${wall.rect[wall.axis==='x'?'y':'x']}`);
  const galleryM2=[...bands.values()].reduce((area,group)=>{
    const {axis,rect}=group[0], normal=axis==='x'?'y':'x';
    const across=axis==='x'?actualDepth:actualWidth;
    const depth=rect[normal]<across/2?rect[normal]+(axis==='x'?rect.d:rect.w):across-rect[normal];
    const start=Math.min(...group.map(wall=>wall.rect[axis]));
    const end=Math.max(...group.map(wall=>wall.rect[axis]+(axis==='x'?wall.rect.w:wall.rect.d)));
    return area+(end-start)*depth;
  },0);
  const itM2=totalM2-galleryM2;
  const settings=hydraulicSettings(draft.cooling.hydraulics), fluid=hydraulicFluid(settings);
  const connected=buildHydraulicGraph(draft,hallId,{...settings,offlineCduIds:[]});
  const units=draft.equipment.filter(unit=>unit.hallId===hallId&&findCatalogItem(unit.catalogId)?.category==='cdu');
  const standby=new Set(settings.offlineCduIds);
  const zoneUnits=groupBy(units,unit=>String(unit.meta?.coolingZone));
  const nPlusOne=[...zoneUnits.values()].every(zone=>zone.filter(unit=>standby.has(unit.id)).length===1);
  const topology=(offline:ReadonlySet<string>)=>({...connected,graph:{...connected.graph,
    edges:connected.graph.edges.map(edge=>edge.kind==='pump'&&offline.has(edge.equipmentId!)?{...edge,disabled:true}:edge),
  }});
  const prepared=topology(standby);
  const run=(input:typeof settings,network:typeof connected)=>
    evaluateHydraulics(draft,{hallId,settings:input,fluid,...network,solution:solveHydraulicGraph(network.graph,fluid)});
  const normal=run(settings,prepared);
  const zones=new Map(units.map(unit=>[unit.id,unit.meta?.coolingZone]));
  const spans=pipeSpans(prepared.network.runs,run=>zones.get(run.cduIds[0]));
  const minClearance=minimumPipeClearance(spans);
  const dividers=walls.map(wall=>galleryDividerObstacle(hall,wall));
  const dividerClear=spans.every(span=>clearsGalleryObstacles([span.a,span.b],dividers,span.radius+TCS_PIPE_CLEARANCE_M.value,span.galleryFeed));
  const routes=prepared.graph.edges.filter(edge=>edge.kind==='pipe');
  const acyclic=acyclicPipes(routes);
  const nodeCount=prepared.graph.nodes.length;
  const adj:Array<Array<{to:number;length:number}>>=Array.from({length:nodeCount},()=>[]);
  for(const edge of routes){
    const len=edge.lengthM!;
    adj[edge.from].push({to:edge.to,length:len});
    adj[edge.to].push({to:edge.from,length:len});
  }
  const dist=new Float64Array(nodeCount).fill(Infinity);
  const heapNode:number[]=[];
  const heapDist:number[]=[];
  const heapPush=(node:number,d:number)=>{
    let i=heapNode.length;
    heapNode.push(node);heapDist.push(d);
    while(i>0){
      const p=(i-1)>>1;
      if(heapDist[p]<=d)break;
      heapNode[i]=heapNode[p];heapDist[i]=heapDist[p];
      i=p;
    }
    heapNode[i]=node;heapDist[i]=d;
  };
  const heapPop=()=>{
    const node=heapNode[0],d=heapDist[0];
    const lastN=heapNode.pop()!,lastD=heapDist.pop()!;
    if(heapNode.length){
      let i=0;
      const half=heapNode.length>>1;
      while(i<half){
        let child=(i<<1)+1;
        const right=child+1;
        if(right<heapNode.length&&heapDist[right]<heapDist[child])child=right;
        if(lastD<=heapDist[child])break;
        heapNode[i]=heapNode[child];heapDist[i]=heapDist[child];
        i=child;
      }
      heapNode[i]=lastN;heapDist[i]=lastD;
    }
    return [node,d] as const;
  };
  for(const edge of prepared.graph.edges){
    if(edge.kind==='pump'&&!edge.disabled){dist[edge.to]=0;heapPush(edge.to,0);}
  }
  while(heapNode.length){
    const [nearest,d]=heapPop();
    if(d>dist[nearest])continue;
    for(const route of adj[nearest]){
      const next=d+route.length;
      if(next>=dist[route.to])continue;
      dist[route.to]=next;heapPush(route.to,next);
    }
  }
  let farthest:HydraulicEdge|undefined;
  let farthestDist=-1;
  for(const edge of prepared.graph.edges){
    if(edge.kind==='rack'){
      const d=dist[edge.from];
      if(d<Infinity&&d>farthestDist){farthestDist=d;farthest=edge;}
    }
  }
  const farthestRack=normal.racks.find(r=>r.equipmentId===farthest?.equipmentId);
  const available=new Set(connected.graph.edges
    .filter(edge=>edge.kind==='pump'&&!edge.disabled).map(edge=>edge.equipmentId));
  const route=hall.tcsZoneRouting;
  const raisedHeaderClear=adjustedHeadersClear(prepared.network.runs,
    run=>route?.zones?.[String(zones.get(run.cduIds[0]))]??route,obstacles);
  const feeds=prepared.network.runs.filter(run=>run.id.includes(':gallery-feed'));
  const profileVerified=route?.feedProfile!=='single-transition'||(feeds.length===zoneUnits.size*2
    &&feeds.every(run=>galleryFeedProfile(run.points).valid));
  const geometryVerified=profileVerified&&raisedHeaderClear&&((mode==='central'&&!hall.tcsZoneRouting)||acyclic)&&dividerClear&&nPlusOne
    &&units.every(unit=>available.has(unit.id))&&minClearance>=TCS_PIPE_CLEARANCE_M.value-1e-5;
  let failuresVerified=true,minimumFailoverLpm=Infinity,failoverCount=0;
  for(const zone of hall.tcsZoneRouting&&!geometryVerified?[]:zoneUnits.values()){
    const spare=zone.find(unit=>standby.has(unit.id));
    if(!spare)continue;
    for(const unit of zone){
      if(standby.has(unit.id))continue;
      const stopped=new Set(standby);
      stopped.delete(spare.id);
      stopped.add(unit.id);
      const result=run({...settings,offlineCduIds:[...stopped]},topology(stopped));
      failuresVerified&&=healthy(result);
      minimumFailoverLpm=Math.min(minimumFailoverLpm,...result.racks.map(rack=>rack.flowLpm));
      failoverCount++;
    }
  }
  const minNormalLpm=normal.racks.length?Math.min(...normal.racks.map(r=>r.flowLpm)):null;
  const maxRequiredLpm=normal.racks.length?Math.max(...normal.racks.map(r=>r.requiredFlowLpm)):null;
  return {mode,pipeM:routes.reduce((sum,edge)=>sum+edge.lengthM!,0),racks:normal.racks.length,cdus:units.length,
    farthestRack:farthestRack?.tag??null,farthestRouteM:farthest?dist[farthest.from]:null,
    farthestRackDpKPa:farthestRack?.dpKPa??null,minimumNormalLpm:minNormalLpm,
    minimumFailoverLpm:failoverCount?minimumFailoverLpm:null,
    minClearanceMm:minClearance*1000,requiredFlowLpm:maxRequiredLpm??0,
    failoverCount,totalM2,itM2,...metrics(prepared.network.runs),verifies:geometryVerified&&healthy(normal)&&failuresVerified};
}
