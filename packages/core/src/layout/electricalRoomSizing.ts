import type {CatalogItem,EvidenceSourceType} from '../model/types.ts';

/** Planning allowances, not a certified installation layout or manufacturer requirements. */
export const ELECTRICAL_ROOM_FOOTPRINT = {
  upsModule: {w:3.2,d:1.0,frontM:1.2,rearM:0.1,sidesM:0},
  batteryCabinet: {w:0.6,d:0.9,usableKWh:40,margin:1.25},
  switchboard: {sectionW:0.8,d:1.2,feedersPerSection:4,incomerSections:2},
  frontClearanceM:1.2,
  endAisleM:1.0,
  /** Separation between conceptual UPS + dedicated battery groups; not a required service aisle. */
  groupGapM:0.6,
  farWallM:0.6,
  sourceType:'estimate' as EvidenceSourceType,
  citation:'Planning estimate: UPS catalog footprint and front/rear/side clearance; 0.6 × 0.9 m / 40 kWh battery cabinets × 1.25; 0.8 × 1.2 m switchboard sections, 4 feeders each + 2 input/control allowances; 1.2 m front work space, 1.0 m end access, 0.6 m group separation and far-wall margin. Fire separation, exits, overhead clearance and detailed protection design not assessed.',
};

/** One packing calculation shared by room sizing and its visible equipment layout. */
export function electricalRoomLineups(lengthM:number,counts:{switchboard:number;ups:number;battery:number},item?:CatalogItem) {
  const F=ELECTRICAL_ROOM_FOOTPRINT;
  const ups={w:item?.dims.w??F.upsModule.w,d:item?.dims.d??F.upsModule.d,h:item?.dims.h??2,
    front:Math.max(F.frontClearanceM,item?.clearance.front??F.upsModule.frontM),
    rear:Math.max(0,item?.clearance.rear??F.upsModule.rearM),
    sides:Math.max(0,item?.clearance.sides??F.upsModule.sidesM)};
  const usable=Math.max(0,lengthM-2*F.endAisleM);
  const sectionsPerRow=Math.max(0,Math.floor(usable/F.switchboard.sectionW+1e-9));
  const batteryPerModule=counts.ups>0?Math.ceil(counts.battery/counts.ups):0;
  const groupWidth=ups.w+2*ups.sides+batteryPerModule*F.batteryCabinet.w;
  const modulesPerRow=Math.max(0,Math.floor((usable+F.groupGapM)/(groupWidth+F.groupGapM)+1e-9));
  // Keep a meaningful depth estimate even if the length cannot fit one complete group.
  const boardRows=Math.ceil(counts.switchboard/Math.max(1,sectionsPerRow));
  const upsRows=Math.ceil(counts.ups/Math.max(1,modulesPerRow));
  const equipmentDepth=Math.max(ups.d+ups.rear,F.batteryCabinet.d);
  const upsRowDepth=equipmentDepth+ups.front;
  const requiredDepthM=boardRows*(F.switchboard.d+F.frontClearanceM)+upsRows*upsRowDepth+F.farWallM;
  return {ups,usable,sectionsPerRow,batteryPerModule,groupWidth,modulesPerRow,boardRows,upsRows,equipmentDepth,upsRowDepth,requiredDepthM};
}
