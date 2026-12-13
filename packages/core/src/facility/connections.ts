import { findCatalogItem } from '../catalog/catalog.ts';
import { resolveCatalog } from '../catalog/registry.ts';
import { rectsOverlap } from '../model/geometry.ts';
import type { OneLineNode, Project } from '../model/types.ts';
import { regionContainsRect } from './geometry.ts';
import { placementFootprint } from './placements.ts';
import { projectSpaces } from './spaces.ts';

export type FacilityConnection = {assetId:string} & (
  {kind:'power';nodeId:string} | {kind:'fws'|'chw'|'condenser'}
);
export interface FacilityConnectionState {
  assetId:string;
  connection?:FacilityConnection;
  powerTargets:OneLineNode[];
  reason?:'unsupported'|'unplaced'|'review'|'mode'|'invalid'|'rating';
}

/** The placed device represents an existing electrical design node, or supplies the modeled water plant. */
export function facilityConnections(project:Project,nodes:OneLineNode[]):FacilityConnectionState[] {
  const rooms = new Map(projectSpaces(project).map(space=>[space.id,space]));
  const placementList=project.facilityPlacements??[];
  const placements = new Map(placementList.map(p=>[p.assetId,p]));
  const byRoom=new Map<string,typeof placementList>();
  const duplicate=new Set<string>(),seen=new Set<string>();
  for(const p of placementList){
    if(seen.has(p.assetId))duplicate.add(p.assetId);
    seen.add(p.assetId);
    const list=byRoom.get(p.spaceId)??[];
    list.push(p);
    byRoom.set(p.spaceId,list);
  }
  const catalog=resolveCatalog(project);
  return (project.facilityEquipment??[]).map(asset=>{
    const assetId='facility:'+asset.id;
    const placement=placements.get(assetId), room=placement&&rooms.get(placement.spaceId);
    const item=catalog.items.get(asset.catalogId)??findCatalogItem(asset.catalogId),kind=item?.category;
    const kva=item?.capacity?.powerKVA;
    const powerTargets=nodes.filter(node=>node.kind===kind&&(!kva||node.ratingKVA===undefined||kva<=node.ratingKVA+.001));
    if(!room||!placement)return {assetId,powerTargets,reason:'unplaced'};
    if(room.hallId||!placement.position||![placement.width,placement.depth,placement.height].every(v=>Number.isFinite(v)&&v>0)||placement.height>room.clearHeight||!regionContainsRect(room,placementFootprint(placement)))return {assetId,powerTargets,reason:'invalid'};
    if(duplicate.has(assetId)||byRoom.get(room.id)?.some(other=>other!==placement&&other.position&&other.assetId!==assetId
      // A mapped aggregate power envelope may deliberately contain the physical asset.
      &&!other.assetId.startsWith('power:')&&rectsOverlap(placementFootprint(other),placementFootprint(placement))))return {assetId,powerTargets,reason:'invalid'};
    const mode=project.cooling.heatRejection;
    const thermal:FacilityConnection|undefined=
      kind==='dry-cooler'&&(mode==='hybrid'||mode==='dry-cooler')?{assetId,kind:'fws'}:
      kind==='chiller'&&mode!=='dry-cooler'?{assetId,kind:'chw'}:
      kind==='cooling-tower'&&mode==='water-cooled-chiller'?{assetId,kind:'condenser'}:undefined;
    if(thermal)return {assetId,powerTargets,connection:thermal};
    if(['dry-cooler','chiller','cooling-tower'].includes(kind??''))return {assetId,powerTargets,reason:'mode'};
    if(powerTargets.length){
      const choice=project.facilityPowerBindings?.[assetId];
      const colocated=powerTargets.filter(node=>placements.get('power:'+node.id)?.spaceId===room.id);
      const target=choice?powerTargets.find(n=>n.id===choice):powerTargets.length===1?powerTargets[0]:colocated.length===1?colocated[0]:undefined;
      return target?{assetId,powerTargets,connection:{assetId,kind:'power',nodeId:target.id}}:{assetId,powerTargets,reason:'review'};
    }
    return {assetId,powerTargets,reason:nodes.some(node=>node.kind===kind)?'rating':'unsupported'};
  });
}

export function linkedThermalPlant(project:Project){
  const catalog=resolveCatalog(project);
  const spaces = new Map(projectSpaces(project).map(space=>[space.id,space]));
  const placements = new Map(project.facilityPlacements?.map(p=>[p.assetId,p]));
  const models = new Map(project.facilityEquipment?.map(e=>['facility:'+e.id,catalog.items.get(e.catalogId)??findCatalogItem(e.catalogId)]));
  return facilityConnections(project,[]).flatMap(({connection})=>{
    if(!connection||connection.kind==='power')return [];
    const item=models.get(connection.assetId),placement=placements.get(connection.assetId);
    const room=placement&&spaces.get(placement.spaceId);
    if(!item?.capacity?.coolingKW||!placement||!room)return [];
    return [{connection,item,spaceId:room.id,position:{x:room.origin.x+placement.position.x,y:room.origin.y+placement.position.y}}];
  });
}


export function compatibleThermalPlant(project:Project,kind:'fws'|'chw',plant=linkedThermalPlant(project)){
  const mode=project.cooling.heatRejection;
  const target=mode==='dry-cooler'||(mode==='hybrid'&&kind==='fws')?'fws':'chw';
  return plant.filter(p=>p.connection.kind===target);
}

/** Site route to a specified compatible plant, or the nearest compatible unit. */
export function facilityThermalRoutes(project:Project,plant=linkedThermalPlant(project)){
  const spaces=projectSpaces(project);
  return project.halls.flatMap(hall=>(['fws','chw'] as const).flatMap(kind=>{
    const candidates=compatibleThermalPlant(project,kind,plant);
    const port={x:hall.origin.x+hall.width,y:hall.origin.y+hall.depth/2};
    const distance=(p:{x:number;y:number})=>Math.abs(port.x-p.x)+Math.abs(port.y-p.y);
    const selected=project.facilityThermalBindings?.[hall.id]?.[kind];
    const source=selected?candidates.find(p=>p.connection.assetId===selected):candidates.reduce<typeof candidates[number]|undefined>(
      (current,candidate)=>!current||distance(candidate.position)<distance(current.position)?candidate:current,undefined);
    if(!source)return [];
    const sourceSpace=spaces.find(s=>s.id===source.spaceId),hallSpace=spaces.find(s=>s.hallId===hall.id);
    const through=(points:typeof port[])=>spaces.filter(s=>s.id!==source.spaceId&&s.hallId!==hall.id&&s.building===hallSpace?.building&&s.building===sourceSpace?.building&&s.level===hallSpace?.level&&s.level===sourceSpace?.level&&points.slice(1).some((b,i)=>{
      const a=points[i],x=s.origin.x,y=s.origin.y;
      if(a.y===b.y)return a.y>y&&a.y<y+s.depth&&Math.min(Math.max(a.x,b.x),x+s.width)>Math.max(Math.min(a.x,b.x),x);
      return a.x>x&&a.x<x+s.width&&Math.min(Math.max(a.y,b.y),y+s.depth)>Math.max(Math.min(a.y,b.y),y);
    })).map(s=>s.id);
    const routeA=[source.position,{x:port.x,y:source.position.y},port],routeB=[source.position,{x:source.position.x,y:port.y},port];
    const crossedA=through(routeA),crossedB=through(routeB),useB=crossedB.length<crossedA.length;
    return [{hallId:hall.id,kind,assetId:source.connection.assetId,sourceSpaceId:source.spaceId,points:useB?routeB:routeA,
      crossedSpaceIds:useB?crossedB:crossedA,roundTripM:Math.max(2,2*distance(source.position))}];
  }));
}
