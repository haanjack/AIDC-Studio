import {findCatalogItem,instanceRect,rectsOverlap,regionContainsRect,type EquipmentInstance,type Project} from '@aidc/core';
import type {EquipmentMove} from '../viewer/types.ts';

/** Validate the final positions of all members before committing a group move. */
export function equipmentMovePositions(project:Project,moves:readonly EquipmentMove[]):Map<string,EquipmentInstance['position']>|null {
 const byId=new Map(project.equipment.map(e=>[e.id,e]));
 const halls=new Map(project.halls.map(h=>[h.id,h]));
 const positions=new Map<string,EquipmentInstance['position']>();
 const movedHallIds=new Set<string>();
 for(const {id,position:{x,y}} of moves){
  const equipment=byId.get(id);
  if(!equipment||positions.has(id)||![x,y].every(Number.isFinite))return null;
  positions.set(id,{...equipment.position,x,y});
  movedHallIds.add(equipment.hallId);
 }
 // Precompute floor-item rects per affected hall once (skipping rack-mounted switches/NICs).
 const floorRectsByHall=new Map<string,{id:string;rect:ReturnType<typeof instanceRect>}[]>();
 for(const other of project.equipment){
  if(!movedHallIds.has(other.hallId))continue;
  const model=findCatalogItem(other.catalogId);
  if(!model||model.category==='switch'||model.category==='nic')continue;
  const rect=instanceRect({...other,position:positions.get(other.id)??other.position},model);
  let list=floorRectsByHall.get(other.hallId);
  if(!list){list=[];floorRectsByHall.set(other.hallId,list);}
  list.push({id:other.id,rect});
 }
 for(const [id,position] of positions){
  const equipment=byId.get(id)!;
  const item=findCatalogItem(equipment.catalogId),hall=halls.get(equipment.hallId);
  if(!item||!hall)return null;
  const rect=instanceRect({...equipment,position},item);
  if(!regionContainsRect(hall,rect)||hall.keepouts.some(k=>rectsOverlap(k.rect,rect)))return null;
  const others=floorRectsByHall.get(hall.id)??[];
  for(const other of others){
   if(other.id!==id&&rectsOverlap(rect,other.rect))return null;
  }
 }
 return positions;
}

/** Validate a single manual move with the same rules as group moves. */
export function equipmentMovePosition(project:Project,id:string,x:number,y:number):EquipmentInstance['position']|null {
 return equipmentMovePositions(project,[{id,position:{x,y}}])?.get(id)??null;
}
