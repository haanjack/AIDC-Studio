import {expect,it} from 'vitest';
import {aisleIssues,analyzeProject,createGpuExampleProject,findCatalogItem,generateHallLayout,layoutOptionsFromProject} from '../src/index.ts';
const base=createGpuExampleProject('mi355x',2048);
function custom(kind:'hot-aisle'|'cold-aisle'){
 const p=structuredClone(base),hall=p.halls[0],rack=p.equipment.find(e=>findCatalogItem(e.catalogId)?.category==='gpu-rack')!,item=findCatalogItem(rack.catalogId)!;
 p.equipment=[0,1,2,3].map(i=>({...rack,id:`custom-${i}`,rowId:undefined,podId:undefined,rotationDeg:(i<2?(kind==='hot-aisle'?180:0):(kind==='hot-aisle'?0:180)) as 0|180,position:{x:5+(i%2)*item.dims.w,y:5+(i<2?0:item.dims.d+1.2),z:0}}));
 p.containments=[{id:'custom-aisle',hallId:hall.id,kind,rect:{x:5-item.dims.w/2,y:5+item.dims.d/2,w:2*item.dims.w,d:1.2},height:2.4,roof:true,endDoors:true,ductedToPlenum:false}];
 return p;
}
it.each(['hot-aisle','cold-aisle'] as const)('recognizes a custom %s without row or pod IDs',kind=>{const p=custom(kind);expect(aisleIssues(p,p.halls[0])).toEqual([]);});
it('detects a detached rack even when it retains a valid-looking generated row ID',()=>{
 const p=custom('hot-aisle'),e=structuredClone(p.equipment[0]);e.id='island';e.rowId=p.equipment[0].rowId='same-row';e.position.x=30;p.equipment.push(e);
 expect(aisleIssues(p,p.halls[0]).find(i=>i.id.startsWith('layout-aisle-unpaired'))?.refs).toContain('island');
});
it('rejects a containment drawn over mismatched rack facing',()=>{
 const p=custom('hot-aisle');p.equipment[2].rotationDeg=180;
 expect(aisleIssues(p,p.halls[0]).some(i=>i.id==='layout-aisle-containment-custom-aisle'&&i.severity==='error')).toBe(true);
});
it.each([2048,8192])('keeps MI355X %i GPUs and service racks in paired compute rows',count=>{
 const p=count===2048?base:createGpuExampleProject('mi355x',count),gpu=p.equipment.filter(e=>findCatalogItem(e.catalogId)?.category==='gpu-rack'),rows=new Set(gpu.map(e=>e.rowId));
 expect(gpu.reduce((s,e)=>s+findCatalogItem(e.catalogId)!.compute!.gpus,0)).toBe(count);
 expect(p.equipment.filter(e=>findCatalogItem(e.catalogId)?.category.endsWith('-rack')).every(e=>rows.has(e.rowId))).toBe(true);
 expect(aisleIssues(p,p.halls[0])).toEqual([]);
});
it('flags an unpaired custom single-row pod instead of inventing an enclosure',()=>{
 const o=layoutOptionsFromProject(base,base.halls[0]);const layout=generateHallLayout({...o,pods:1,columns:1,template:{...o.template,rowsPerPod:1,containment:'hot-aisle'}});
 const p={...base,equipment:layout.equipment,containments:layout.containments};
 expect(aisleIssues(p,p.halls[0]).some(i=>i.id.startsWith('layout-aisle-unpaired'))).toBe(true);
});
it('retains OOB aggregation when all service racks join a single compute pod',()=>{
 const p=createGpuExampleProject('gb300-nvl72',288),a=analyzeProject(p);
 expect(aisleIssues(p,p.halls[0])).toEqual([]);expect(a.network.unconnectedLinks).toBe(0);
});
