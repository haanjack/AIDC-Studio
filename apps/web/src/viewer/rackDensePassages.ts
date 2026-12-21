import {resolveCatalog,type Project} from '@aidc/core';
import type {PhysicalRackJacket} from './physicalRackJackets.ts';
import {serviceShelfHeights} from './rackServicePassages.ts';

// A rear bank needs free space at both edges for its wrap.
const rearBankRows=6,rearGap=.0045;
type Row={width:number;diameter:number;members:{j:PhysicalRackJacket;x:number}[]};
type Bin={rackId:string;side:number;face:number;jackets:PhysicalRackJacket[];rows?:Row[]};
function serviceRows(bin:Bin,columns:number,sourceX:(j:PhysicalRackJacket)=>number){
 const rows:Row[]=[],ordered=[...bin.jackets].sort((a,b)=>b.points[0].z-a.points[0].z||bin.side*(sourceX(b)-sourceX(a))||a.key.localeCompare(b.key));
 for(const j of ordered){
  const diameter=2*j.radiusM;let row=rows.at(-1);
  if(!row||row.members.length>=columns||row.width+.00075+diameter>.0145||Math.abs(row.members[0].j.points[0].z-j.points[0].z)>1e-8){row={width:0,diameter:0,members:[]};rows.push(row);}
  const x=row.width+(row.members.length?.00075:0)+j.radiusM;row.members.push({j,x});row.width=x+j.radiusM;row.diameter=Math.max(row.diameter,diameter);
 }
 return rows;
}
/** Dense service shelves retain source rows and reserve both cabinet
 * faces against one depth budget. These path reservations are not added trays.
 * Overflow retains the full visible jacket and explicit failure flags. */
export function packRackDensePassages(project:Project,jackets:Iterable<PhysicalRackJacket>,categories:readonly string[]){
 const catalog=resolveCatalog(project),racks=new Map(project.equipment.map(r=>[r.id,r])),bins=new Map<string,Bin>();
 for(const j of jackets){
  const g=j.group,rack=racks.get(g.rackId);if(!rack||!categories.includes(catalog.items.get(rack.catalogId)?.category??'')||g.routing==='local'||j.points.length<5)continue;
  const a=rack.rotationDeg*Math.PI/180,c=Math.cos(a),s=Math.sin(a),dx=g.points[3].x-rack.position.x,dy=g.points[3].y-rack.position.y,side=Math.sign(c*dx+s*dy)||1,face=Math.cos((g.rotationDeg-rack.rotationDeg)*Math.PI/180)>=0?1:-1,key=JSON.stringify([rack.id,side,face]),bin=bins.get(key)??{rackId:rack.id,side,face,jackets:[]};
  bin.jackets.push(j);bins.set(key,bin);
 }
 const sides=new Map<string,Bin[]>();
 for(const bin of bins.values()){const key=JSON.stringify([bin.rackId,bin.side]),list=sides.get(key)??[];list.push(bin);sides.set(key,list);}
 for(const list of sides.values()){
  const rack=racks.get(list[0].rackId)!,item=catalog.items.get(rack.catalogId)!,a=rack.rotationDeg*Math.PI/180,c=Math.cos(a),s=Math.sin(a),sourceX=(j:PhysicalRackJacket)=>Math.round((c*(j.points[0].x-rack.position.x)+s*(j.points[0].y-rack.position.y))*1e9)/1e9;
  for(const columns of [1,2]){
   const plans=list.map(bin=>serviceRows(bin,columns,sourceX));let depth=plans.flat().reduce((sum,row)=>sum+row.diameter+.0005,0);
   plans.forEach((rows,i)=>{
    if(list[i].face<0)depth+=Math.max(0,Math.ceil(rows.length/rearBankRows)-1)*rearGap;
   });
   for(const bin of list){const minimum=Math.min(...bin.jackets.map(j=>(-s*(j.points[0].x-rack.position.x)+c*(j.points[0].y-rack.position.y))*bin.face));depth+=Math.max(0,item.dims.d/2-.16-(minimum-.048));}
   list.forEach((bin,i)=>bin.rows=plans[i]);if(depth<=item.dims.d-.32)break;
  }
 }
 const occupied=new Map<string,{used:number;jackets:PhysicalRackJacket[]}>();
 for(const bin of [...bins.values()].sort((a,b)=>a.rackId.localeCompare(b.rackId)||a.side-b.side||b.face-a.face)){
  const rack=racks.get(bin.rackId)!,item=catalog.items.get(rack.catalogId)!,a=rack.rotationDeg*Math.PI/180,c=Math.cos(a),s=Math.sin(a),world=(x:number,d:number,z:number)=>({x:rack.position.x+c*x-s*d,y:rack.position.y+s*x+c*d,z}),local=(p:{x:number;y:number;z:number})=>({x:c*(p.x-rack.position.x)+s*(p.y-rack.position.y),d:-s*(p.x-rack.position.x)+c*(p.y-rack.position.y),z:p.z});
  const rows=bin.rows!,drop=bin.face>0?.050:item.category==='storage-rack'?.038:.035,desired=rows.map(row=>row.members.reduce((sum,m)=>sum+m.j.points[0].z,0)/row.members.length-drop),diameters=rows.map(row=>row.diameter),gap=.00075,unbounded=serviceShelfHeights(desired,diameters,gap),lower=(rack.elevation??0)+.065,upper=(rack.elevation??0)+item.dims.h-.04,span=diameters.slice(1).reduce((sum,d,i)=>sum+(d+diameters[i])/2+gap,0);
  let heightFits=span<=upper-lower;const heights=heightFits?serviceShelfHeights(desired,diameters,gap,{min:lower,max:upper}):unbounded;
  for(let i=0;i<heights.length;i++)heights[i]=Math.min(heights[i],rows[i].members[0].j.points[0].z-.035,i?heights[i-1]-(diameters[i-1]+diameters[i])/2-gap:upper);
  heightFits&&=heights.at(-1)!>=lower-1e-9;
  let cursor=Math.min(item.dims.d/2-.16,...bin.jackets.map(j=>local(j.points[0]).d*bin.face-.048));
  for(const [i,row]of rows.entries()){
   const depth=(cursor-row.diameter/2)*bin.face,height=heights[i],lanes=new Map<PhysicalRackJacket,number>();let innerCursor=item.dims.w/2-.045+.0007;
   for(const {j}of [...row.members].reverse()){lanes.set(j,(innerCursor+j.radiusM)*bin.side);innerCursor+=2*j.radiusM+.00075;}
   for(const {j,x}of row.members){
    if(bin.face<0)j.rearBank=Math.floor(i/rearBankRows);
    const inner=lanes.get(j)!,outer=(item.dims.w/2-.022+row.width/2-x)*bin.side,r=.045,rise=.08,port=local(j.points[0]),plane=Math.min(item.dims.d/2-j.radiusM-.002,Math.max(port.d*bin.face+.035,depth*bin.face+r+.035));
    delete j.serviceArcHandleM;j.serviceColumns=row.members.length;j.serviceFits=heightFits&&Math.abs(inner)+j.radiusM<item.dims.w/2-.03;
    j.managerFits=Boolean(j.managerFits&&row.width<=.0145&&cursor-row.diameter>=-item.dims.d/2+.16);
    j.points[3]=world(outer,depth,height+r+rise);j.points[4].x=j.points[3].x;j.points[4].y=j.points[3].y;
    j.points[1]=world(port.x,plane*bin.face,port.z);j.leadGuides=[world(inner,plane*bin.face,height),world(inner,depth+bin.face*r,height),world(inner,depth,height+r),{...j.points[3]}];
   }
   cursor-=row.diameter+.0005+(bin.face<0&&(i+1)%rearBankRows===0&&i+1<rows.length ? rearGap : 0);
  }
  const key=JSON.stringify([rack.id,bin.side]),used=item.dims.d/2-.16-cursor,prior=occupied.get(key)??{used:0,jackets:[]},all=[...prior.jackets,...bin.jackets];
  if(used+prior.used>item.dims.d-.32)for(const j of all)j.managerFits=false;occupied.set(key,{used:prior.used+used,jackets:all});
 }
}
