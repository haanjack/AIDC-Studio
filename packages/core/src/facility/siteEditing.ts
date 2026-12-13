import { findCatalogItem } from '../catalog/catalog.ts';
import { resolveCatalog } from '../catalog/registry.ts';
import { instanceRect } from '../model/geometry.ts';
import type { Project } from '../model/types.ts';
import { placementFootprint } from './placements.ts';
import { regionContainsPolyline, regionContainsRect } from './geometry.ts';
import { saveProjectSpace, type FacilitySpace } from './spaces.ts';

export function resizeSiteSpace(project:Project,space:FacilitySpace,width:number,depth:number,clearHeight:number){
  const catalog=resolveCatalog(project);
  const scale=(p:{x:number;y:number})=>({x:p.x*width/space.width,y:p.y*depth/space.depth});
  const next={...space,width,depth,clearHeight,outline:space.outline?.map(scale),holes:space.holes?.map(ring=>ring.map(scale))};
  const plot=project.site.plot;
  if(plot&&(next.origin.x<plot.x||next.origin.y<plot.y||next.origin.x+width>plot.x+plot.widthM||next.origin.y+depth>plot.y+plot.depthM))throw Error('site-boundary');
  for(const placement of project.facilityPlacements??[]){
    if(placement.spaceId===space.id&&(placement.height>clearHeight||!regionContainsRect(next,placementFootprint(placement))))throw Error('site-placement');
  }
  if(space.hallId&&(width!==space.width||depth!==space.depth||clearHeight!==space.clearHeight)){
    for(const equipment of project.equipment.filter(e=>e.hallId===space.hallId)){
      const item=catalog.items.get(equipment.catalogId)??findCatalogItem(equipment.catalogId);
      if(item&&(!regionContainsRect(next,instanceRect(equipment,item))||(equipment.elevation??0)+item.dims.h>clearHeight))throw Error('site-placement');
    }
    const hall=project.halls.find(h=>h.id===space.hallId)!;
    if(hall.keepouts.some(k=>!regionContainsRect(next,k.rect))||
      project.containments.some(c=>c.hallId===hall.id&&(!regionContainsRect(next,c.rect)||c.height>clearHeight))||
      [...(project.trays??[]),...(project.busways??[])].some(run=>run.hallId===hall.id&&(run.points.some(p=>p.z>clearHeight)||!regionContainsPolyline(next,run.points))))throw Error('site-layout');
  }
  saveProjectSpace(project,next);
}
