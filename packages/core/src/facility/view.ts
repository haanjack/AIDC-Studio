import type { Project, Rect } from '../model/types.ts';
import { resolveCatalog } from '../catalog/registry.ts';
import { findCatalogItem } from '../catalog/catalog.ts';
import { instanceRect } from '../model/geometry.ts';
import { regionCells, regionContainsRect, validateRegion } from './geometry.ts';
import { placementFootprint } from './placements.ts';
import { projectSpaces } from './spaces.ts';

export interface FacilityViewObject { id:string;spaceId:string;name:string;rect:Rect;height:number;elevation:number;kind:'hall'|'catalog'|'envelope';invalid:boolean }
/** Geometry-only view. It never creates engineering equipment or changes design totals. XY are site coordinates, Z is height. */
export function buildFacilityView(project:Project,spaceId:string,focus:boolean,wholeSite=false) {
  const all=projectSpaces(project),room=all.find(s=>s.id===spaceId),spaces=all.filter(s=>(wholeSite||room&&s.building===room.building&&s.level===room.level&&(!focus||s.id===spaceId))&&[s.origin.x,s.origin.y,s.clearHeight].every(Number.isFinite)&&s.clearHeight>0&&!validateRegion(s).length);
  const catalog=resolveCatalog(project),objects:FacilityViewObject[]=[],seen=new Set<string>();let skipped=0;
  const add=(o:FacilityViewObject)=>{
    if(seen.has(o.id)||![...Object.values(o.rect),o.height,o.elevation].every(Number.isFinite)||o.rect.w<=0||o.rect.d<=0||o.height<=0){skipped++;return;}
    seen.add(o.id);objects.push(o);
  };
  for(const p of project.facilityPlacements??[]){
    const s=spaces.find(s=>s.id===p.spaceId);if(!s)continue;
    if(!p.position){skipped++;continue;}
    const r=placementFootprint(p),item=project.facilityEquipment?.find(e=>'facility:'+e.id===p.assetId);
    add({id:p.assetId,spaceId:s.id,name:item?.name??p.assetId,rect:{...r,x:r.x+s.origin.x,y:r.y+s.origin.y},height:p.height,elevation:0,kind:item?'catalog':'envelope',invalid:p.height>s.clearHeight||!regionContainsRect(s,r)});
  }
  for(const e of project.equipment){
    const s=spaces.find(s=>s.hallId===e.hallId);if(!s)continue;
    const item=catalog.items.get(e.catalogId)??findCatalogItem(e.catalogId);if(!item||item.category==='switch')continue;
    const r=instanceRect(e,item),elevation=e.elevation??0;
    add({id:'equipment:'+e.id,spaceId:s.id,name:e.tag,rect:{...r,x:r.x+s.origin.x,y:r.y+s.origin.y},height:item.dims.h,elevation,kind:'hall',invalid:elevation+item.dims.h>s.clearHeight||!regionContainsRect(s,r)});
  }
  return {spaces,objects,skipped,floors:spaces.flatMap(s=>regionCells(s).map(r=>({spaceId:s.id,rect:{...r,x:r.x+s.origin.x,y:r.y+s.origin.y}})))};
}
/** Orthographic projection for the facility massing view; depth also determines painter order. */
export function projectFacilityPoint(x:number,y:number,z:number,azimuth:number,elevation:number) {
  const a=azimuth*Math.PI/180,e=elevation*Math.PI/180,side=x*Math.cos(a)-y*Math.sin(a),away=x*Math.sin(a)+y*Math.cos(a);
  return {x:side,y:away*Math.sin(e)-z*Math.cos(e),depth:away*Math.cos(e)+z*Math.sin(e)};
}
