import {expect,it} from 'vitest';
import {createShowcaseProject,analyzeProject,type InfrastructureObservation} from '../../../packages/core/src/index.ts';
import {resourceDetail,latestResourceObservations} from '../../web/src/inspector/resourceData.ts';
const p=createShowcaseProject({nodesPerRack:4}),a=analyzeProject(p),gpu=p.equipment.find(e=>e.catalogId==='amd-mi355x-dlc-4x'&&e.hallId===p.halls[0].id)!;
it('maps rack and node IP aliases across both halls without including another node or rack',()=>{
 const rack=resourceDetail(p,a,gpu.id)!;expect(rack.addresses.length).toBeGreaterThan(0);expect(rack.connections).toHaveLength(52);
 const n=resourceDetail(p,a,gpu.id,1)!;expect(n.slot?.label).toBe('N01');expect(n.connections).toHaveLength(13);expect(n.addresses.length).toBeGreaterThan(0);
 expect(n.addresses.every(addr=>addr.device.includes('-U1:'))).toBe(true);
 expect(n.connections.every(c=>c.port.includes('N01'))).toBe(true);
 const decode=p.equipment.find(e=>e.catalogId===gpu.catalogId&&e.hallId!==gpu.hallId)!;
 const other=resourceDetail(p,a,decode.id,1)!;expect(other.addresses.length).toBeGreaterThan(0);expect(other.addresses.every(addr=>addr.device.startsWith('H2.'))).toBe(true);
 expect(n.addresses.some(addr=>other.addresses.some(other=>other.ip===addr.ip))).toBe(false);
});
it('identifies a real placed switch, its loopback/ASN, and only its local port connections',()=>{
 const net=p.equipment.find(e=>e.catalogId.includes('rack')&&a.network.rackLoads?.some(l=>l.rackId===e.id&&l.switches.length))!;
 const rack=resourceDetail(p,a,net.id)!,sw=rack.switches[0],device=resourceDetail(p,a,net.id,sw.u)!;
 expect(device.deviceItem?.switch).toBeDefined();expect(device.asns).toHaveLength(1);expect(device.addresses.some(addr=>addr.port==='Loopback')).toBe(true);
 expect(device.connections.length).toBeGreaterThan(0);expect(device.connections.every(c=>c.port.startsWith(`U${sw.u}:`))).toBe(true);
});
it('preserves separate synthetic/unspecified readings and picks by observation time, scoped to this rack',()=>{
 const o:InfrastructureObservation={id:'old',assetId:'equipment:'+gpu.id,metric:'rxGbps',value:1,unit:'Gb/s',observedAt:'2026-11-06T00:00:00Z',source:'file'};
 const readings=latestResourceObservations([{...o,id:'new',value:2,observedAt:'2026-11-06T01:00:00Z'},o,{...o,id:'demo',value:999,dataKind:'synthetic'},{...o,id:'other',assetId:'equipment:other'}],o.assetId);
 expect(readings).toHaveLength(2);expect(readings.map(r=>r.value).sort((a,b)=>a-b)).toEqual([2,999]);
});
it('handles absent analysis, a deleted resource, and catalog extensions',()=>{
 expect(resourceDetail(p,null,gpu.id)?.slots.length).toBeGreaterThan(0);expect(resourceDetail(p,a,'deleted')).toBeNull();
 const q=structuredClone(p);q.catalogExtensions=[{...resourceDetail(p,a,gpu.id)!.item,id:'custom-rack',name:'Custom server rack'}];q.equipment.find(e=>e.id===gpu.id)!.catalogId='custom-rack';
 expect(resourceDetail(q,null,gpu.id)?.item.name).toBe('Custom server rack');
});

it('uses existing node specs and keeps the selected composition device after U relocation',()=>{
 const original=resourceDetail(p,a,gpu.id,1)!;expect(original.nodeSpec?.cpu.count).toBe(2);expect(original.nodeSpec?.memoryGB).toBeGreaterThan(0);expect(original.nodeSpec?.nics.length).toBeGreaterThan(0);
 const q=structuredClone(p);
 // Override only this rack's catalog entry with a moved component; no new OEM products are introduced.
 const custom={...structuredClone(original.item),id:'moved-component-rack'},umap=custom.meta!.umap as {u:number;kind:string}[];umap.find(e=>e.kind==='node'&&e.u===1)!.u=25;
 q.catalogExtensions=[...(q.catalogExtensions??[]),custom];q.equipment.find(e=>e.id===gpu.id)!.catalogId=custom.id;
 const moved=resourceDetail(q,null,gpu.id,undefined,original.selectedDevice!.key)!;expect(moved.slot?.uStart).toBe(25);expect(moved.nodeSpec?.id).toBe(original.nodeSpec?.id);
});
