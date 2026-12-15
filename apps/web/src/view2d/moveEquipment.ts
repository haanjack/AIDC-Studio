import {findCatalogItem,instanceRect,rectsOverlap,regionContainsRect,type CatalogItem,type EquipmentInstance,type Project} from '@aidc/core';
import type {EquipmentMove} from '../viewer/types.ts';

/** The 2D view's drag threshold, in px: a press whose pointer moves further than this is a drag, not a click. */
export const DRAG_THRESHOLD_PX = 4;
/**
 * An item can be dragged to move it only when its shorter side is this long on screen — twice the drag threshold, so that a
 * click which wanders by the threshold still ends inside the item. Smaller, a drag cannot be told from the click that meant to
 * select it: at the zoom that shows the whole reference hall (8 px/m) a rack is 5 px wide, and a click with 5 px of wander
 * moved it a whole tile (0.6 m) and wrote an undo entry. The press selects the item then; a drag says to zoom in.
 */
export const MOVE_MIN_PX = 2 * DRAG_THRESHOLD_PX;

/** Whether the item is big enough on screen (at ppm px per metre) to be dragged to move it. */
export function movableOnScreen(inst: EquipmentInstance, item: CatalogItem | undefined, ppm: number): boolean {
  if (!item || !(ppm > 0)) return false;
  const r = instanceRect(inst, item);
  return Math.min(r.w, r.d) * ppm >= MOVE_MIN_PX;
}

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
