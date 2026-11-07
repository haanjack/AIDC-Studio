import {expect,it} from 'vitest';
import {analyzeProject,cableConnectionView,cableEditFromRow,cableTypes,cableViewRuns,createShowcaseProject,isOpticalCable} from '../src/index.ts';
const p=createShowcaseProject({nodesPerRack:4}),a=analyzeProject(p),rows=a.network.cablePlan!.rows;
const row=rows.find(r=>r.state==='active'&&r.fabricKey==='scale-out'&&isOpticalCable(p,r.cableTypeId))!;
it('filters optical scale-out without including copper or changing counts',()=>{
 const before=JSON.stringify(a.network.cableRuns),runs=cableViewRuns(p,a,'scale-out-optical');
 expect(runs.length).toBeGreaterThan(0);expect(runs.every(r=>r.fabricKey==='scale-out'&&isOpticalCable(p,r.cableTypeId))).toBe(true);
 expect(isOpticalCable(p,cableTypes().find(t=>t.kind==='dac')!.id)).toBe(false);
 expect(isOpticalCable(p,'unknown')).toBe(false);expect(JSON.stringify(a.network.cableRuns)).toBe(before);
});
it('draws a selected physical cable once and never falls back to all cables on stale selection',()=>{
 const runs=cableViewRuns(p,a,'all',row.connectionKey);expect(runs).toHaveLength(1);expect(runs[0]).toMatchObject({count:1,fromId:row.fromEndpoint.equipmentId,toId:row.toEndpoint.equipmentId});
 expect(cableViewRuns(p,a,'all','deleted')).toEqual([]);
 const route=cableConnectionView(p,a,row);expect(route.segments.length).toBeGreaterThan(0);expect(route.skipped).toEqual([]);
 expect(route.endpoints[0].endpoint.port).toBe(row.fromEndpoint.port);
 const changed=structuredClone(a),manual=changed.network.cablePlan!.rows.find(r=>r.connectionKey===row.connectionKey)!;
 const other=p.equipment.find(e=>e.id!==row.toEndpoint.equipmentId&&e.id!==row.fromEndpoint.equipmentId)!;manual.toEndpoint={equipmentId:other.id,port:'review-port'};manual.source='manual';
 expect(cableViewRuns(p,changed,'all',row.connectionKey)[0].toId).toBe(other.id);
});
it('shows both hall segments and the site pathway for an optical inter-hall trunk',()=>{
 const trunk=rows.find(r=>r.state==='active'&&r.tier==='inter-hall'&&r.fromHallId!==r.toHallId&&isOpticalCable(p,r.cableTypeId))!;
 const view=cableConnectionView(p,a,trunk);expect(view.segments.filter(s=>s.kind==='hall')).toHaveLength(2);expect(view.segments.some(s=>s.kind==='site')).toBe(true);
 expect(view.endpoints[0].hall?.id).not.toBe(view.endpoints[1].hall?.id);
});
it('does not draw an excluded cable, honors project media overrides and keeps manual rows identifiable',()=>{
 const q=structuredClone(p),edit=cableEditFromRow(row,'disable');edit.disabled=true;q.network.cableEdits=[...(q.network.cableEdits??[]).filter(e=>e.baseKey!==edit.baseKey),edit];
 const analysis=analyzeProject(q),disabled=analysis.network.cablePlan!.rows.find(r=>r.editId==='disable')!;
 expect(cableConnectionView(q,analysis,disabled).segments).toEqual([]);
 q.cableExtensions=[{...cableTypes().find(t=>t.kind==='mmf')!,id:'custom-optic',medium:'copper'}];expect(isOpticalCable(q,'custom-optic')).toBe(false);
});
