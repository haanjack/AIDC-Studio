import type {CatalogItem,PowerRoom,PowerPath,Rect,Vec3} from '../model/types.ts';
import {ELECTRICAL_ROOM_FOOTPRINT,electricalRoomLineups} from './electricalRoomSizing.ts';

export interface ElectricalCabinet {
  id:string;
  kind:'switchboard'|'ups'|'battery';
  rect:Rect;
  position:{x:number;y:number};
  rotationDeg:0|90|180|270;
  dims:{w:number;d:number;h:number};
  /** The sizing model reserves two input/control sections; it does not define an A/B bus tie. */
  section?:'incoming'|'auxiliary'|'outgoing';
  groupId:string;
}
export interface ElectricalRoomZone {id:string;kind:'working'|'end-access'|'rear-clearance'|'side-clearance';rect:Rect}
export interface ElectricalRoomGroup {id:string;kind:'switchboard'|'ups-battery';index:number;unitIds:string[];rect:Rect;workingRect:Rect}
/** Conceptual connectivity only: no conductor size, tray fill, cable length or circuit rating is inferred. */
export interface ElectricalRoomLink {id:string;kind:'ups-output'|'battery-dc'|'distribution-ac';fromId:string;toId:string;points:Vec3[]}

/** Detail of already-sized quantities, never additional capacity or BOM.
 * The estimated lineups preserve catalog UPS clearances and front-align dedicated battery groups.
 * Switchboard rear access, exits, fire separation and room HVAC require a separate design review.
 */
export function electricalRoomContents(room:PowerRoom,upsItem?:CatalogItem,paths:readonly PowerPath[]=[]) {
  const F=ELECTRICAL_ROOM_FOOTPRINT,units:ElectricalCabinet[]=[],zones:ElectricalRoomZone[]=[],groups:ElectricalRoomGroup[]=[],links:ElectricalRoomLink[]=[];
  const counts={switchboard:room.switchboardSections??0,ups:room.upsModules??0,battery:room.batteryCabinets??0};
  const total=counts.switchboard+counts.ups+counts.battery;
  const wall=room.wall??'W',alongX=wall==='N'||wall==='S',length=alongX?room.rect.w:room.rect.d,depth=alongX?room.rect.d:room.rect.w;
  const packing=electricalRoomLineups(length,counts,upsItem);
  const {ups,sectionsPerRow,batteryPerModule,groupWidth,modulesPerRow,boardRows,equipmentDepth,upsRowDepth,requiredDepthM}=packing;
  const valid=Object.values(room.rect).every(Number.isFinite)&&room.rect.w>0&&room.rect.d>0
    &&Object.values(counts).every(n=>Number.isInteger(n)&&n>=0&&n<=2000)&&total<=5000
    &&[ups.w,ups.d,ups.h,ups.front].every(n=>Number.isFinite(n)&&n>0)
    &&[ups.rear,ups.sides].every(n=>Number.isFinite(n)&&n>=0);
  if(!valid)return {units,zones,groups,links,missing:Number.isFinite(total)?total:0,requiredDepthM:null,reason:'input' as const};
  const rotationDeg=({W:90,E:270,S:180,N:0} as const)[wall];
  // Room-local distances: along the hall wall, then away from it. Shared by solids, zones and links.
  const rect=(along:number,away:number,w:number,d:number):Rect=>({
    x:wall==='W'?room.rect.x+room.rect.w-away-d:wall==='E'?room.rect.x+away:room.rect.x+along,
    y:wall==='S'?room.rect.y+room.rect.d-away-d:wall==='N'?room.rect.y+away:room.rect.y+along,
    w:alongX?w:d,d:alongX?d:w,
  });
  const addZone=(id:string,kind:ElectricalRoomZone['kind'],along:number,away:number,w:number,d:number)=>{
    if(w>1e-6&&d>1e-6)zones.push({id,kind,rect:rect(along,away,w,d)});
  };
  const place=(kind:ElectricalCabinet['kind'],id:string,groupId:string,along:number,away:number,w:number,d:number,h:number,section?:ElectricalCabinet['section'])=>{
    const r=rect(along,away,w,d);
    const unit={id:room.id+':'+id,groupId,kind,position:{x:r.x+r.w/2,y:r.y+r.d/2},rect:r,rotationDeg,dims:{w,d,h},...(section?{section}:{})};
    units.push(unit);return unit;
  };
  for(let row=0;row<boardRows&&sectionsPerRow>0;row++){
    const away=row*(F.switchboard.d+F.frontClearanceM);
    if(away+F.switchboard.d+F.frontClearanceM>depth-F.farWallM+1e-6)continue;
    const n=Math.min(sectionsPerRow,counts.switchboard-row*sectionsPerRow),w=n*F.switchboard.sectionW,id=`${room.id}:board-${row+1}`,unitIds:string[]=[];
    for(let j=0;j<n;j++){
      const i=row*sectionsPerRow+j;
      unitIds.push(place('switchboard',`swbd-${i+1}`,id,F.endAisleM+j*F.switchboard.sectionW,away,F.switchboard.sectionW,F.switchboard.d,2.3,i===0?'incoming':i===1?'auxiliary':'outgoing').id);
    }
    const workingRect=rect(F.endAisleM,away+F.switchboard.d,w,F.frontClearanceM);
    groups.push({id,kind:'switchboard',index:row+1,unitIds,rect:rect(F.endAisleM,away,w,F.switchboard.d),workingRect});
    addZone(id+':work','working',F.endAisleM,away+F.switchboard.d,w,F.frontClearanceM);
  }
  if(modulesPerRow>0)for(let i=0;i<counts.ups;i++){
    const along=F.endAisleM+i%modulesPerRow*(groupWidth+F.groupGapM);
    const away=boardRows*(F.switchboard.d+F.frontClearanceM)+Math.floor(i/modulesPerRow)*upsRowDepth;
    // Admit a complete group with its working space, or report the whole group as missing.
    if(away+upsRowDepth>depth-F.farWallM+1e-6)continue;
    const id=`${room.id}:ups-group-${i+1}`,unitIds:string[]=[];
    const front=away+equipmentDepth,upsAlong=along+ups.sides;
    const u=place('ups',`ups-${i+1}`,id,upsAlong,front-ups.d,ups.w,ups.d,ups.h);unitIds.push(u.id);
    addZone(id+':rear','rear-clearance',upsAlong,away,ups.w,equipmentDepth-ups.d);
    addZone(id+':left','side-clearance',along,away,ups.sides,equipmentDepth);
    addZone(id+':right','side-clearance',upsAlong+ups.w,away,ups.sides,equipmentDepth);
    const batteries=Math.min(batteryPerModule,Math.max(0,counts.battery-i*batteryPerModule));
    for(let j=0;j<batteries;j++)unitIds.push(place('battery',`battery-${i*batteryPerModule+j+1}`,id,along+ups.w+2*ups.sides+j*F.batteryCabinet.w,front-F.batteryCabinet.d,F.batteryCabinet.w,F.batteryCabinet.d,2).id);
    groups.push({id,kind:'ups-battery',index:i+1,unitIds,rect:rect(along,away,groupWidth,equipmentDepth),workingRect:rect(along,front,groupWidth,ups.front)});
    addZone(id+':work','working',along,front,groupWidth,ups.front);
  }
  if(units.length){
    addZone(room.id+':access-1','end-access',0,0,F.endAisleM,depth);
    addZone(room.id+':access-2','end-access',length-F.endAisleM,0,F.endAisleM,depth);
  }
  const incoming=units.find(u=>u.section==='incoming');
  const point=(u:ElectricalCabinet,z:number):Vec3=>({x:u.position.x,y:u.position.y,z});
  for(const g of groups.filter(g=>g.kind==='ups-battery')){
    const u=units.find(u=>u.groupId===g.id&&u.kind==='ups')!;
    if(incoming)links.push({id:g.id+':ac',kind:'ups-output',fromId:u.id,toId:incoming.id,points:[point(u,u.dims.h),point(u,2.65),{...point(u,2.65),x:incoming.position.x},{...point(incoming,2.65)},point(incoming,incoming.dims.h)]});
    for(const b of units.filter(b=>b.groupId===g.id&&b.kind==='battery'))links.push({id:b.id+':dc',kind:'battery-dc',fromId:b.id,toId:u.id,points:[point(b,b.dims.h),point(b,2.4),point(u,2.4),point(u,u.dims.h)]});
  }
  const outgoing=units.filter(u=>u.section==='outgoing');
  const feeds=paths.filter(p=>p.kind==='feeder'&&p.fromId===room.switchboardId&&p.hallId===room.hallId&&p.side===room.side).sort((a,b)=>a.id.localeCompare(b.id));
  for(const [i,feed] of feeds.entries()){
    const cabinet=outgoing[Math.floor(i/F.switchboard.feedersPerSection)];
    const end=[feed.points[0],feed.points.at(-1)].find(p=>p&&p.x>=room.rect.x-1e-6&&p.x<=room.rect.x+room.rect.w+1e-6&&p.y>=room.rect.y-1e-6&&p.y<=room.rect.y+room.rect.d+1e-6);
    if(!cabinet||!end)continue;
    links.push({id:feed.id+':termination',kind:'distribution-ac',fromId:cabinet.id,toId:feed.id,points:[point(cabinet,cabinet.dims.h),point(cabinet,2.8),{...end,z:2.8},{...end}]});
  }
  return {units,zones,groups,links,missing:total-units.length,requiredDepthM,reason:total>units.length?'space' as const:undefined};
}
