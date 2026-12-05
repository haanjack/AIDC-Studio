import {findCatalogItem,rackSlotMap,rackDeviceLayout,type CatalogItem} from '@aidc/core';
import {REVIEW_VIEWS,type ReviewView} from './reviewRecipe.ts';

export const REFERENCE_SERVER_IDS={liquid:'amd-mi355x-dlc-8x',air:'amd-mi355x-air-4x'} as const;
export type RackCoolingReference = keyof typeof REFERENCE_SERVER_IDS | 'liquid-in-rack';

const referenceCdu = {
  id: 'in-rack-cdu-reference', category: 'other', vendor: 'Supermicro', model: 'LCS-SCDU-250L4001',
  name: 'In-rack CDU (4U)', description: 'EIA liquid-to-liquid rack CDU exterior reference.',
  dims: {w:.480,d:.810,h:.177}, weightKg: 100, rackUnits: 4, source: 'vendor-datasheet',
  clearance: {front:0,rear:0,sides:0}, cost: {capexUSD:0,installHours:0,leadTimeWeeks:0},
  links: [{label:'Supermicro in-rack CDU datasheet',url:'https://www.supermicro.com/datasheet/datasheet_In_Rack_CDU.pdf'}],
  meta: { rackVisual: 'in-rack-cdu' },
} satisfies CatalogItem;

export function referenceServerSpec(profile: RackCoolingReference) {
  const cooling: keyof typeof REFERENCE_SERVER_IDS = profile === 'air' ? 'air' : 'liquid';
  const inRack = profile === 'liquid-in-rack';
  const base = findCatalogItem(REFERENCE_SERVER_IDS[cooling])!;
  const lookup = (id: string) => inRack && id === referenceCdu.id ? referenceCdu : findCatalogItem(id);
  const baseMap = rackSlotMap(base, undefined, lookup);
  const item = inRack ? { ...base, meta: { ...base.meta, umap: [
    {u:1,units:referenceCdu.rackUnits,kind:'cooling',label:referenceCdu.name,id:referenceCdu.id,ref:referenceCdu.id},
    ...baseMap.slots.filter(slot => slot.category === 'gpu-node').map(slot => ({
      u: slot.uStart + referenceCdu.rackUnits, units: slot.units, kind: 'node', label: slot.model, id: slot.componentId,
      ref: slot.componentRef,
    })),
  ] } } : base;
  const map = inRack ? rackSlotMap(item, undefined, lookup) : baseMap;
  const devices = rackDeviceLayout(item, map, lookup).devices.filter(device => device.kind === 'server');
  const device = devices[0];
  return {item,map,device,lookup,summary:{catalogId:item.id,cooling,units:device.slot.units,unit:map.unit,nodeHeightM:device.heightM,nodesPerRack:devices.length,gpusPerNode:item.compute?.gpusPerNode??0,...(inRack?{inRackCdu:referenceCdu.model}:{})}};
}
export function referenceViewpoints(cooling:RackCoolingReference){
  const {device}=referenceServerSpec(cooling),views=structuredClone(REVIEW_VIEWS),dy=device.centerM-1.527;
  for(const key of ['server','gpu','serverRear'] as ReviewView[]){views[key].position[1]+=dy;views[key].target[1]+=dy;}
  const rearZ=-.785-device.depthM;views.serverRear.position[2]=rearZ-.615;views.serverRear.target[2]=rearZ;
  // Tall air drawers need enough margin to inspect the bottom host/BMC tier in
  // the same rear shot; the former fixed close distance clipped that tray.
  const rearDistance=Math.max(.615,device.heightM*1.8),rearScale=rearDistance/.615;
  views.serverRear.position=views.serverRear.position.map((value,i)=>views.serverRear.target[i]+(value-views.serverRear.target[i])*rearScale) as [number,number,number];
  if(cooling === 'liquid-in-rack') {
    views.serverRear = { position: [-2.62,1.21,-3.43], target: [-.74,1.08,-1.93] };
  }
  return views;
}
