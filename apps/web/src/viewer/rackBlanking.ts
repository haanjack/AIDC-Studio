import {rackDeviceLayout,type CatalogItem,type RackSlotMap} from '@aidc/core';

/** Front blanking follows the resolved population, including unoccupied ToR
 * reservations. It never creates a device, port, capacity or thermal source. */
export function rackBlankingLayout(item:CatalogItem,map:RackSlotMap,lookup:(id:string)=>CatalogItem|undefined,installed=true){
 const {frame,devices}=rackDeviceLayout(item,map,lookup);
 const panels=devices.filter(d=>d.slot.category==='blank'||d.slot.category==='reserved').flatMap(d=>Array.from({length:d.slot.units},(_,i)=>({
  unit:d.slot.uStart+i,category:d.slot.category,widthM:d.mounting?.fits?d.mounting.panelSpanM:d.widthM,heightM:frame.pitchM,centerM:d.baseM+(i+.5)*frame.pitchM,frontM:d.frontM,
  ...(d.mounting?.fits?{mounting:'eia-310-19' as const,boltXs:[-d.mounting.holeX,d.mounting.holeX],returnWidthM:frame.mounting!.openingM-.002}:{}),
 })));
 return {schema:'aidc.rack-blanking/1' as const,representation:'generic-front-blanking' as const,installed,unit:map.unit,pitchM:frame.pitchM,eligibleUnits:panels.map(p=>p.unit),panelCount:installed?panels.length:0,panels:installed?panels:[],scope:'Resolved empty/reserved rack units only; visual exterior, not a new CFD boundary or equipment inventory.'};
}
export type RackBlankingLayout=ReturnType<typeof rackBlankingLayout>;
