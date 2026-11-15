import {expect,it} from 'vitest';
import {findCatalogItem,rackSlotMap} from '../src/index.ts';

it.each([
 ['ubb8-oam-dlc-hpr-5x',5,5],
 ['amd-mi355x-air-4x',8,4],
 ['amd-mi355x-dlc-8x',16,8],
] as const)('recognizes %s composer free space as empty while preserving every node position',(id,freeUnits,nodes)=>{
 const item=findCatalogItem(id)!,before=JSON.stringify(item),map=rackSlotMap(item,undefined,findCatalogItem);
 expect(map.slots.filter(s=>s.category==='blank').reduce((sum,s)=>sum+s.units,0)).toBe(freeUnits);
 expect(map.slots.some(s=>s.category==='other'&&s.model==='free')).toBe(false);
 const original=(item.meta!.umap as {kind:string;u:number;units:number}[]).filter(s=>s.kind==='node').map(s=>[s.u,s.units]).sort((a,b)=>a[0]-b[0]);
 const actual=map.slots.filter(s=>s.category==='gpu-node').map(s=>[s.uStart,s.units]).sort((a,b)=>a[0]-b[0]);
 expect(actual).toHaveLength(nodes);expect(actual).toEqual(original);expect(map.slots.reduce((sum,s)=>sum+s.units,0)).toBe(map.totalU);expect(JSON.stringify(item)).toBe(before);
});
