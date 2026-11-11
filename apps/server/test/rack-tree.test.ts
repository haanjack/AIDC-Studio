import {expect,it} from 'vitest';
import {createShowcaseProject,analyzeProject} from '../../../packages/core/src/index.ts';
import {resourceDetail} from '../../web/src/inspector/resourceData.ts';
import {rackTreeRows,rackTreeAction} from '../../web/src/inspector/rackTree.ts';
const p=createShowcaseProject({nodesPerRack:4}),a=analyzeProject(p),e=p.equipment.find(e=>e.catalogId==='amd-mi355x-dlc-4x')!,d=resourceDetail(p,a,e.id)!;
it('groups device rows without losing their U positions or composition identities',()=>{
 const rows=rackTreeRows(e.id,d.slots,new Set(['rack','group:server'])),servers=rows.filter(r=>r.kind==='device');expect(servers).toHaveLength(4);expect(servers.every(r=>r.level===3&&r.parent==='group:server')).toBe(true);
 expect(new Set(servers.map(r=>r.id)).size).toBe(4);expect(servers.some(r=>r.slot?.uStart===1)).toBe(true);
 expect(rackTreeRows(e.id,d.slots,new Set())).toHaveLength(1);
});
it('supports arrow navigation, expansion, parent focus, Enter/Space selection and bounded Home/End',()=>{
 const expanded=new Set(['rack','group:server']),rows=rackTreeRows(e.id,d.slots,expanded),node=rows.find(r=>r.slot?.uStart===1)!;
 expect(rackTreeAction(rows,'rack','ArrowDown',expanded)).toEqual({focus:'group:server'});
 expect(rackTreeAction(rows,node.id,'ArrowLeft',expanded)).toEqual({focus:'group:server'});
 expect(rackTreeAction(rows,node.id,'Enter',expanded)).toEqual({select:1});expect(rackTreeAction(rows,node.id,' ',expanded)).toEqual({select:1});
 expect(rackTreeAction(rows,node.id,'Home',expanded)).toEqual({focus:'rack'});expect(rackTreeAction(rows,'rack','ArrowUp',expanded)).toEqual({focus:'rack'});
 expect(rackTreeAction(rows,'group:server','ArrowLeft',expanded)).toEqual({toggle:'group:server'});
 expect(rackTreeAction(rows,'rack','Enter',expanded)).toEqual({select:null});
 expect(rackTreeAction(rows,node.id,'Delete',expanded)).toBeNull();
});
