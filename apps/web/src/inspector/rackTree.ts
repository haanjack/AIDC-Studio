import {rackDeviceKind,rackDeviceIdentity,type RackSlot} from '@aidc/core';
export const RACK_TREE_GROUPS=['server','network','storage','power','passive'] as const;
export interface RackTreeRow {id:string;parent?:string;level:number;kind:'rack'|'group'|'device';group?:string;slot?:RackSlot;size:number;position:number}
/** Flattened visible nodes carry explicit ARIA levels and sibling counts, independent of scroll position. */
export function rackTreeRows(rackId:string,slots:RackSlot[],expanded:ReadonlySet<string>):RackTreeRow[]{
 const root:RackTreeRow={id:'rack',level:1,kind:'rack',size:1,position:1},rows=[root];if(!expanded.has('rack'))return rows;
 const groups=RACK_TREE_GROUPS.map(kind=>({kind,slots:slots.filter(s=>rackDeviceKind(s)===kind)})).filter(g=>g.slots.length);
 groups.forEach((g,i)=>{const id='group:'+g.kind;rows.push({id,parent:'rack',level:2,kind:'group',group:g.kind,size:groups.length,position:i+1});if(expanded.has(id))g.slots.forEach((slot,j)=>rows.push({id:rackDeviceIdentity(rackId,slot).key,parent:id,level:3,kind:'device',group:g.kind,slot,size:g.slots.length,position:j+1}));});return rows;
}
export function rackTreeAction(rows:RackTreeRow[],id:string,key:string,expanded:ReadonlySet<string>){
 const i=rows.findIndex(r=>r.id===id),row=rows[i];if(!row)return null;
 if(key==='ArrowDown'||key==='ArrowUp')return {focus:rows[Math.max(0,Math.min(rows.length-1,i+(key==='ArrowDown'?1:-1)))].id};
 if(key==='Home'||key==='End')return {focus:rows[key==='Home'?0:rows.length-1].id};
 if(key==='ArrowRight'&&row.kind!=='device')return expanded.has(id)?{focus:rows[i+1]?.parent===id?rows[i+1].id:id}:{toggle:id};
 if(key==='ArrowLeft')return row.kind!=='device'&&expanded.has(id)?{toggle:id}:row.parent?{focus:row.parent}:null;
 if(key==='Enter'||key===' ')return row.kind==='group'?{toggle:id}:{select:row.slot?.uStart??null};
 return null;
}
