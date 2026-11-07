import type { Project, Vec2 } from '../model/types.ts';
import { regionCells, validateRegion } from './geometry.ts';
import { makeHall } from '../layout/halls.ts';
export type FacilitySpaceKind='data-hall'|'electrical'|'battery'|'network-room'|'mechanical'|'cooling-yard'|'circulation'|'other';
export interface FacilitySpace {
 id:string; name:string; kind:FacilitySpaceKind; building:string; level:string; origin:Vec2; width:number; depth:number; clearHeight:number;
 outline?:Vec2[]; holes?:Vec2[][]; hallId?:string; source?:{format:string;reference:string};
}
export interface SpaceBundle { schema:'aidc.spaces/1'; units:'m'; spaces:FacilitySpace[] }
export const SPACE_KINDS:FacilitySpaceKind[]=['data-hall','electrical','battery','network-room','mechanical','cooling-yard','circulation','other'];
export function projectSpaces(p:Project):FacilitySpace[] {
 const stored=p.facilitySpaces??[];
 return [...p.halls.map(h=>({...stored.find(s=>s.hallId===h.id),id:stored.find(s=>s.hallId===h.id)?.id??`space:${h.id}`,name:h.name,kind:'data-hall' as const,building:stored.find(s=>s.hallId===h.id)?.building??'Building 1',level:stored.find(s=>s.hallId===h.id)?.level??'L1',origin:h.origin,width:h.width,depth:h.depth,clearHeight:h.clearHeight,outline:h.outline,holes:h.holes,hallId:h.id})),...stored.filter(s=>!s.hallId)];
}
export function validateSpaceBundle(value:unknown):SpaceBundle {
 const b=value as SpaceBundle;
 if(!b||b.schema!=='aidc.spaces/1'||b.units!=='m'||!Array.isArray(b.spaces)||b.spaces.length>200)throw new Error('space-schema');
 const ids=new Set<string>(),halls=new Set<string>();
 for(const s of b.spaces){
  if(!s||typeof s.id!=='string'||!s.id||s.id.length>160||ids.has(s.id)||typeof s.name!=='string'||!s.name.trim()||s.name.length>160||!SPACE_KINDS.includes(s.kind)||typeof s.building!=='string'||typeof s.level!=='string'||!s.origin||!Number.isFinite(s.origin.x)||!Number.isFinite(s.origin.y)||!Number.isFinite(s.clearHeight)||s.clearHeight<=0||s.clearHeight>100||validateRegion(s).length)throw new Error('space-geometry');
  ids.add(s.id);if(s.hallId){if(halls.has(s.hallId))throw new Error('space-hall-duplicate');halls.add(s.hallId);}
 }
 return structuredClone(b);
}
/** Only explicitly linked existing halls are updated. Other imported rooms stay support spaces. */
export function applySpaceBundle(project:Project,bundle:SpaceBundle):void {
 const b=validateSpaceBundle(bundle);
 for(const s of b.spaces)if(s.hallId&&!project.halls.some(h=>h.id===s.hallId))throw new Error('space-hall-missing');
 project.facilitySpaces=b.spaces;
 for(const s of b.spaces){const hall=project.halls.find(h=>h.id===s.hallId);if(hall)Object.assign(hall,{name:s.name,origin:s.origin,width:s.width,depth:s.depth,clearHeight:s.clearHeight,outline:s.outline,holes:s.holes});}
}
export const exportSpaceBundle=(project:Project):SpaceBundle=>({schema:'aidc.spaces/1',units:'m',spaces:projectSpaces(project)});

/** Check occupied floor area, including concave outlines and courtyards, rather than bounding boxes. */
export function spaceOverlapIds(space:FacilitySpace, others:FacilitySpace[]):string[] {
 const cells=regionCells(space);
 return others.filter(s=>s.id!==space.id&&s.building===space.building&&s.level===space.level&&regionCells(s).some(b=>cells.some(a=>Math.min(a.x+space.origin.x+a.w,b.x+s.origin.x+b.w)-Math.max(a.x+space.origin.x,b.x+s.origin.x)>1e-7&&Math.min(a.y+space.origin.y+a.d,b.y+s.origin.y+b.d)-Math.max(a.y+space.origin.y,b.y+s.origin.y)>1e-7))).map(s=>s.id);
}
/** Validate before changing either the space list or the linked hall. New data halls start empty. */
export function saveProjectSpace(project:Project, space:FacilitySpace):void {
 const all=projectSpaces(project), next=structuredClone(space);
 if(spaceOverlapIds(next,all).length)throw new Error('space-overlap');
 const hall=next.kind==='data-hall'&&!next.hallId&&!all.some(s=>s.id===next.id)?makeHall(project,{name:next.name,width:next.width,depth:next.depth,clearHeight:next.clearHeight}):undefined;
 if(hall)next.hallId=hall.id;
 const bundle=validateSpaceBundle({schema:'aidc.spaces/1',units:'m',spaces:[...all.filter(s=>s.id!==next.id),next]});
 const candidate={...project,halls:hall?[...project.halls,hall]:structuredClone(project.halls)};
 applySpaceBundle(candidate,bundle);
 project.halls=candidate.halls;project.facilitySpaces=candidate.facilitySpaces;
}
/** Deliberately narrow DXF importer: closed straight LWPOLYLINE outlines, with explicit INSUNITS. */
export function importSpaceDxf(text:string):SpaceBundle {
 if(text.length>5_000_000)throw new Error('space-file-size');
 const lines=text.replace(/\r/g,'').split('\n'),pairs:{code:number;value:string}[]=[];
 for(let i=0;i+1<lines.length;i+=2){const code=Number(lines[i].trim());if(!Number.isFinite(code))throw new Error('space-dxf');pairs.push({code,value:lines[i+1].trim()});}
 const ui=pairs.findIndex(p=>p.code===9&&p.value==='$INSUNITS');const unit=ui>=0?Number(pairs[ui+1]?.value):0;
 const scale=({1:.0254,2:.3048,4:.001,5:.01,6:1} as Record<number,number>)[unit];if(!scale)throw new Error('space-dxf-units');
 const spaces:FacilitySpace[]=[];
 for(let i=0;i<pairs.length;i++)if(pairs[i].code===0&&pairs[i].value==='LWPOLYLINE'){
  const record=[];let j=i+1;for(;j<pairs.length&&pairs[j].code!==0;j++)record.push(pairs[j]);i=j-1;
  if(!((Number(record.find(p=>p.code===70)?.value)||0)&1))throw new Error('space-dxf-open');
  if(record.some(p=>p.code===42&&Number(p.value)!==0))throw new Error('space-dxf-curve');
  const points:Vec2[]=[];for(let k=0;k<record.length;k++)if(record[k].code===10){const y=record.slice(k+1).find(p=>p.code===20);if(!y)throw new Error('space-dxf');points.push({x:Number(record[k].value)*scale,y:Number(y.value)*scale});}
  const x0=Math.min(...points.map(p=>p.x)),y0=Math.min(...points.map(p=>p.y));
  const name=record.find(p=>p.code===8)?.value??`Room ${spaces.length+1}`;
  spaces.push({id:`dxf-space-${spaces.length+1}`,name,kind:'other',building:'Building 1',level:'L1',origin:{x:x0,y:y0},width:Math.max(...points.map(p=>p.x))-x0,depth:Math.max(...points.map(p=>p.y))-y0,clearHeight:4,outline:points.map(p=>({x:p.x-x0,y:p.y-y0})),source:{format:'DXF',reference:name}});
 }
 if(!spaces.length)throw new Error('space-dxf-empty');return validateSpaceBundle({schema:'aidc.spaces/1',units:'m',spaces});
}
