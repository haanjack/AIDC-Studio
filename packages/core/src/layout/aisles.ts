import {findCatalogItem} from '../catalog/catalog.ts';
import {footprintRect,frontVector} from '../model/geometry.ts';
import type {Hall,Issue,Project} from '../model/types.ts';
import {RACK_CATEGORIES_FOR_ROWS} from './rows.ts';

/** A geometric planning check, independent of rowId / template metadata. Not an airflow or RDHx model. */
export function aisleIssues(project:Project,hall:Hall):Issue[]{
 const racks=project.equipment.flatMap(e=>{const item=findCatalogItem(e.catalogId);return e.hallId===hall.id&&item&&RACK_CATEGORIES_FOR_ROWS.has(item.category)?[{e,r:footprintRect(item.dims,e.position,e.rotationDeg),axis:e.rotationDeg%180===0?'x' as const:'y' as const,front:frontVector(e.rotationDeg)}]:[];});
 const cdus=project.equipment.flatMap(e=>{
  const item=e.hallId===hall.id?findCatalogItem(e.catalogId):undefined;
  return item?.category==='cdu'?[{position:e.position,rect:footprintRect(item.dims,e.position,e.rotationDeg)}]:[];
 });
 const issues:Issue[]=[];
 type Rack=typeof racks[number];type Row={axis:'x'|'y';center:number;members:Rack[];a0:number;a1:number;lo:number;hi:number;sign:number};
 const rows:Row[]=[];
 for(const axis of ['x','y'] as const){
  const grouped: {center:number;members:Rack[]}[]=[];
  for(const r of racks.filter(r=>r.axis===axis).sort((a,b)=>a.e.position[axis==='x'?'y':'x']-b.e.position[axis==='x'?'y':'x'])){
   const center=r.e.position[axis==='x'?'y':'x'],last=grouped.at(-1);if(last&&Math.abs(last.center-center)<.025)last.members.push(r);else grouped.push({center,members:[r]});
  }
  for(const group of grouped){
   const along=(r:Rack)=>axis==='x'?r.r.x:r.r.y,size=(r:Rack)=>axis==='x'?r.r.w:r.r.d;
   const cross=axis==='x'?'y':'x';
   const bridges=cdus.filter(e=>Math.abs(e.position[cross]-group.center)<.025).map(c=>c.rect).sort((a,b)=>a[axis]-b[axis]);
   const segments:Rack[][]=[];
   let end=-Infinity;
   for(const r of group.members.sort((a,b)=>along(a)-along(b))){const last=segments.at(-1);
    // CDUs may occupy an in-row slot between two rack runs.
    let covered=end;for(const b of bridges){const start=b[axis];if(start<=covered+.15)covered=Math.max(covered,start+(axis==='x'?b.w:b.d));}
    if(last&&along(r)<=covered+.15){last.push(r);end=Math.max(end,along(r)+size(r));}
    else {segments.push([r]);end=along(r)+size(r);}
   }
   for(const members of segments){const cross=axis==='x'?'y':'x',sign=members[0].front[cross];rows.push({axis,center:group.center,members,a0:Math.min(...members.map(along)),a1:Math.max(...members.map(r=>along(r)+size(r))),lo:Math.min(...members.map(r=>axis==='x'?r.r.y:r.r.x)),hi:Math.max(...members.map(r=>axis==='x'?r.r.y+r.r.d:r.r.x+r.r.w)),sign});
    if(members.some(r=>r.front[cross]!==sign))issues.push({id:`layout-aisle-facing-${members[0].e.id}`,severity:'warning',domain:'layout',refs:[hall.id,...members.map(r=>r.e.id)],message:`${hall.name}: 같은 랙 열 안에서 전면 방향이 섞여 있습니다.`,messageEn:`${hall.name}: rack fronts face different directions within one row.`,suggestion:'같은 열의 전면 방향을 맞추고 인접 열은 전면 대 전면 또는 후면 대 후면으로 배치하세요.',suggestionEn:'Align fronts within each row and pair adjacent rows front-to-front or rear-to-rear.'});
   }
  }
 }
 const overlap=(a:Row,b:Row)=>Math.min(a.a1,b.a1)-Math.max(a.a0,b.a0);
 const isolated=rows.filter(a=>!rows.some(b=>{if(a===b||a.axis!==b.axis||a.sign===b.sign||overlap(a,b)<Math.min(a.a1-a.a0,b.a1-b.a0)*.5)return false;const low=a.center<b.center?a:b,high=low===a?b:a,gap=high.lo-low.hi;if(gap<.6||gap>4)return false;return !rows.some(c=>c!==a&&c!==b&&c.axis===a.axis&&c.center>low.center&&c.center<high.center&&overlap(c,a)>.1&&overlap(c,b)>.1); }));
 if(isolated.length)issues.push({id:`layout-aisle-unpaired-${hall.id}`,severity:'warning',domain:'layout',refs:[hall.id,...isolated.flatMap(r=>r.members.map(r=>r.e.id))],message:`${hall.name}: 랙 열 ${isolated.length}개가 맞은편 열과 Hot/Cold Aisle을 형성하지 않습니다.`,messageEn:`${hall.name}: ${isolated.length} rack row(s) do not form a hot or cold aisle with an opposing row.`,suggestion:'서비스·네트워크 랙을 기존 열에 통합하거나 맞은편 열을 배치하세요. 이 기하 검사는 통로 간격 0.6–4m, 행 길이의 50% 이상 겹침을 사용하는 계획 기준입니다. 후면 열교환기 등 대체 방열은 별도 검증이 필요합니다.',suggestionEn:'Integrate service/network racks into existing rows or add an opposing row. This geometric planning check uses a 0.6–4 m aisle and at least 50% row overlap. Alternative heat removal such as RDHx needs separate validation.'});
 for(const c of project.containments.filter(c=>c.hallId===hall.id)){
  const expected=c.kind==='hot-aisle'?-1:1;
  const valid=(['x','y'] as const).some(axis=>{const cross=axis==='x'?'y':'x',a0=axis==='x'?c.rect.x:c.rect.y,a1=a0+(axis==='x'?c.rect.w:c.rect.d),lo=axis==='x'?c.rect.y:c.rect.x,hi=lo+(axis==='x'?c.rect.d:c.rect.w);
   const banks=[racks.filter(r=>r.axis===axis&&Math.abs((axis==='x'?r.r.y+r.r.d:r.r.x+r.r.w)-lo)<.03),racks.filter(r=>r.axis===axis&&Math.abs((axis==='x'?r.r.y:r.r.x)-hi)<.03)].map(bank=>bank.filter(r=>Math.min(a1,axis==='x'?r.r.x+r.r.w:r.r.y+r.r.d)-Math.max(a0,axis==='x'?r.r.x:r.r.y)>.05));
   return banks.every((bank,i)=>bank.length>0&&bank.every(r=>r.front[cross]===(i===0?expected:-expected)));
  });
  if(!valid)issues.push({id:`layout-aisle-containment-${c.id}`,severity:'error',domain:'layout',refs:[hall.id,c.id],message:`${hall.name}: ${c.id}의 ${c.kind} 구획 양쪽에 올바른 방향의 랙 열이 없습니다.`,messageEn:`${hall.name}: ${c.id} has no correctly facing rack banks on both sides of its ${c.kind} enclosure.`,suggestion:'HAC는 후면 대 후면, CAC는 전면 대 전면이 되도록 랙 방향과 구획 위치를 수정하세요.',suggestionEn:'Align rear-to-rear racks for HAC or front-to-front racks for CAC and correct the enclosure position.'});
 }
 return issues;
}
