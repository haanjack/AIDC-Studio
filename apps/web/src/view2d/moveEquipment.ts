import {findCatalogItem,instanceRect,rectsOverlap,regionContainsRect,type EquipmentInstance,type Project} from '@aidc/core';
import type {EquipmentMove} from '../viewer/types.ts';

/** Validate the final positions of all members before committing a group move. */
export function equipmentMovePositions(project:Project,moves:readonly EquipmentMove[]):Map<string,EquipmentInstance['position']>|null {
 const byId=new Map(project.equipment.map(e=>[e.id,e]));
 const halls=new Map(project.halls.map(h=>[h.id,h]));
 const positions=new Map<string,EquipmentInstance['position']>();
 for(const {id,position:{x,y}} of moves){
  const equipment=byId.get(id);
  if(!equipment||positions.has(id)||![x,y].every(Number.isFinite))return null;
  positions.set(id,{...equipment.position,x,y});
 }
 for(const [id,position] of positions){
  const equipment=byId.get(id)!;
  const item=findCatalogItem(equipment.catalogId),hall=halls.get(equipment.hallId);
  if(!item||!hall)return null;
  const rect=instanceRect({...equipment,position},item);
  if(!regionContainsRect(hall,rect)||hall.keepouts.some(k=>rectsOverlap(k.rect,rect)))return null;
  if(project.equipment.some(other=>{
   if(other.hallId!==hall.id||other.id===id)return false;
   const model=findCatalogItem(other.catalogId);
   return !!model&&rectsOverlap(rect,instanceRect({...other,position:positions.get(other.id)??other.position},model));
  }))return null;
 }
 return positions;
}

/** Validate a single manual move with the same rules as group moves. */
export function equipmentMovePosition(project:Project,id:string,x:number,y:number):EquipmentInstance['position']|null {
 return equipmentMovePositions(project,[{id,position:{x,y}}])?.get(id)??null;
}
