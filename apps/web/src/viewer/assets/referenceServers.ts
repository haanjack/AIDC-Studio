import {findCatalogItem,rackSlotMap,rackDeviceLayout,type ServerCoolingProfile} from '@aidc/core';
import {REVIEW_VIEWS,type ReviewView} from './reviewRecipe.ts';

export const REFERENCE_SERVER_IDS={liquid:'amd-mi355x-dlc-8x',air:'amd-mi355x-air-4x'} as const;
/** Two existing planning presets; their node height/count is catalog data, not a graphics scale. */
export function referenceServerSpec(cooling:ServerCoolingProfile){
  const item=findCatalogItem(REFERENCE_SERVER_IDS[cooling])!,map=rackSlotMap(item,undefined,findCatalogItem);
  const devices=rackDeviceLayout(item,map,findCatalogItem).devices.filter(d=>d.kind==='server'),device=devices[0];
  return {item,map,device,summary:{catalogId:item.id,cooling,units:device.slot.units,unit:map.unit,nodeHeightM:device.heightM,nodesPerRack:devices.length,gpusPerNode:item.compute?.gpusPerNode??0}};
}
export function referenceViewpoints(cooling:ServerCoolingProfile){
  const {device}=referenceServerSpec(cooling),views=structuredClone(REVIEW_VIEWS),dy=device.centerM-1.527;
  for(const key of ['server','gpu','serverRear'] as ReviewView[]){views[key].position[1]+=dy;views[key].target[1]+=dy;}
  const rearZ=-.785-device.depthM;views.serverRear.position[2]=rearZ-.615;views.serverRear.target[2]=rearZ;
  return views;
}
