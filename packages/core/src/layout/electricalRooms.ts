import type {CatalogItem,PowerRoom,Rect} from '../model/types.ts';
import {ELECTRICAL_ROOM_FOOTPRINT} from '../engines/powerPaths.ts';

export interface ElectricalCabinet {
  id:string;
  kind:'switchboard'|'ups'|'battery';
  rect:Rect;
  position:{x:number;y:number};
  rotationDeg:0|90|180|270;
  dims:{w:number;d:number;h:number};
  section?:'incoming'|'tie'|'outgoing';
}
/** Visual detail of already-sized engineering equipment, never new capacity or BOM.
 * Footprints and working aisles use the same estimate table as sizeElectricalRooms.
 * Heights of generic switchboard sections / battery cabinets are visual estimates.
 */
export function electricalRoomContents(room:PowerRoom,upsItem?:CatalogItem) {
  const F=ELECTRICAL_ROOM_FOOTPRINT,units:ElectricalCabinet[]=[];
  const counts={switchboard:room.switchboardSections??0,ups:room.upsModules??0,battery:room.batteryCabinets??0};
  const total=counts.switchboard+counts.ups+counts.battery;
  const ups={w:upsItem?.dims.w??F.upsModule.w,d:upsItem?.dims.d??F.upsModule.d,h:upsItem?.dims.h??2.0,front:Math.max(F.frontClearanceM,upsItem?.clearance.front??F.upsModule.frontM)};
  const valid=Object.values(room.rect).every(Number.isFinite)&&room.rect.w>0&&room.rect.d>0
    &&Object.values(counts).every(n=>Number.isInteger(n)&&n>=0&&n<=2000)&&total<=5000
    &&[ups.w,ups.d,ups.h,ups.front].every(n=>Number.isFinite(n)&&n>0);
  if(!valid)return {units,missing:total,requiredDepthM:null,reason:'input' as const};
  const wall=room.wall??'W',alongX=wall==='N'||wall==='S',length=alongX?room.rect.w:room.rect.d,depth=alongX?room.rect.d:room.rect.w;
  const usable=Math.max(0,length-2*F.endAisleM),sectionsPerRow=Math.floor(usable/F.switchboard.sectionW+1e-9);
  const batteryPerModule=counts.ups>0?Math.ceil(counts.battery/counts.ups):0;
  const groupWidth=ups.w+batteryPerModule*F.batteryCabinet.w,modulesPerRow=Math.floor(usable/groupWidth+1e-9);
  const boardRows=sectionsPerRow>0?Math.ceil(counts.switchboard/sectionsPerRow):0;
  const upsRows=modulesPerRow>0?Math.ceil(counts.ups/modulesPerRow):0;
  const upsRowDepth=Math.max(ups.d,F.batteryCabinet.d)+ups.front;
  const requiredDepthM=boardRows*(F.switchboard.d+F.frontClearanceM)+upsRows*upsRowDepth+F.farWallM;
  const rotationDeg=({W:90,E:270,S:180,N:0} as const)[wall];
  const place=(kind:ElectricalCabinet['kind'],id:string,along:number,away:number,w:number,d:number,h:number,section?:ElectricalCabinet['section'])=>{
    const front=kind==='switchboard'?F.frontClearanceM:ups.front;
    if(along+w>length-F.endAisleM+1e-6||away+d+front>depth-F.farWallM+1e-6)return;
    const x=wall==='W'?room.rect.x+room.rect.w-away-d/2:wall==='E'?room.rect.x+away+d/2:room.rect.x+along+w/2;
    const y=wall==='S'?room.rect.y+room.rect.d-away-d/2:wall==='N'?room.rect.y+away+d/2:room.rect.y+along+w/2;
    units.push({id:room.id+':'+id,kind,position:{x,y},rect:{x:x-(alongX?w:d)/2,y:y-(alongX?d:w)/2,w:alongX?w:d,d:alongX?d:w},rotationDeg,dims:{w,d,h},...(section?{section}:{})});
  };
  if(sectionsPerRow>0)for(let i=0;i<counts.switchboard;i++)place('switchboard',`swbd-${i+1}`,F.endAisleM+i%sectionsPerRow*F.switchboard.sectionW,Math.floor(i/sectionsPerRow)*(F.switchboard.d+F.frontClearanceM),F.switchboard.sectionW,F.switchboard.d,2.3,i===0?'incoming':i===1?'tie':'outgoing');
  let battery=0;
  if(modulesPerRow>0)for(let i=0;i<counts.ups;i++){
    const along=F.endAisleM+i%modulesPerRow*groupWidth,away=boardRows*(F.switchboard.d+F.frontClearanceM)+Math.floor(i/modulesPerRow)*upsRowDepth;
    place('ups',`ups-${i+1}`,along,away,ups.w,ups.d,ups.h);
    for(let j=0;j<batteryPerModule&&battery<counts.battery;j++,battery++)place('battery',`battery-${battery+1}`,along+ups.w+j*F.batteryCabinet.w,away,F.batteryCabinet.w,F.batteryCabinet.d,2.0);
  }
  const missing=total-units.length;
  return {units,missing,requiredDepthM,reason:missing?'space' as const:undefined};
}
