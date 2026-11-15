import {resolveCatalog,type Project} from '@aidc/core';
import type {PhysicalRackJacket} from './physicalRackJackets.ts';

/** Least-squares ordered heights with a metric separation between shelves.
 * Adding cumulative pitch to the targets yields ordinary isotonic order. */
export function serviceShelfHeights(desired:readonly number[],diameters:readonly number[],gap=.0005){
 if(desired.length!==diameters.length||desired.some(v=>!Number.isFinite(v))||diameters.some(v=>!Number.isFinite(v)||v<=0)||!Number.isFinite(gap)||gap<0)throw new RangeError('Invalid service shelf dimensions');
 const offsets=desired.map(()=>0);for(let i=1;i<offsets.length;i++)offsets[i]=offsets[i-1]+(diameters[i-1]+diameters[i])/2+gap;
 const blocks:{sum:number;count:number;start:number}[]=[];
 for(let i=0;i<desired.length;i++){
  blocks.push({sum:desired[i]+offsets[i],count:1,start:i});
  while(blocks.length>1){const b=blocks.at(-1)!,a=blocks.at(-2)!;if(a.sum/a.count>=b.sum/b.count)break;blocks.splice(-2,2,{sum:a.sum+b.sum,count:a.count+b.count,start:a.start});}
 }
 const heights=desired.map(()=>0);for(const b of blocks)for(let i=b.start;i<b.start+b.count;i++)heights[i]=b.sum/b.count-offsets[i];return heights;
}

/** Reserve an inner passage for incoming leads and a distinct outer vertical
 * manager. Higher shelves turn nearer their source face. No project, socket or
 * logical connection is moved; insufficient service/depth room is reported. */
export function packRackServicePassages(project:Project,jackets:Iterable<PhysicalRackJacket>){
 const catalog=resolveCatalog(project),racks=new Map(project.equipment.map(e=>[e.id,e]));
 const bins=new Map<string,{rackId:string;side:number;face:number;jackets:PhysicalRackJacket[]}>();
 for(const j of jackets){
  const g=j.group,rack=racks.get(g.rackId);if(!rack||g.routing==='local'||j.points.length<5)continue;
  const a=rack.rotationDeg*Math.PI/180,c=Math.cos(a),s=Math.sin(a),dx=g.points[3].x-rack.position.x,dy=g.points[3].y-rack.position.y,side=Math.sign(c*dx+s*dy)||1;
  const face=Math.cos((g.rotationDeg-rack.rotationDeg)*Math.PI/180)>=0?1:-1,key=JSON.stringify([rack.id,side,face]),bin=bins.get(key)??{rackId:rack.id,side,face,jackets:[]};
  bin.jackets.push(j);bins.set(key,bin);
 }
 const occupiedDepth=new Map<string,{used:number;jackets:PhysicalRackJacket[]}>();
 for(const bin of [...bins.values()].sort((a,b)=>a.rackId.localeCompare(b.rackId)||a.side-b.side||b.face-a.face)){
  const rack=racks.get(bin.rackId)!,item=catalog.items.get(rack.catalogId)!;if(!item)continue;
  const a=rack.rotationDeg*Math.PI/180,c=Math.cos(a),s=Math.sin(a),world=(x:number,d:number,z:number)=>({x:rack.position.x+c*x-s*d,y:rack.position.y+s*x+c*d,z});
  const local=(p:{x:number;y:number;z:number})=>{const dx=p.x-rack.position.x,dy=p.y-rack.position.y;return{x:c*dx+s*dy,d:-s*dx+c*dy,z:p.z};};
  // Distinct nearby port rows leave in separate depth planes. A 75 mm service
  // drop must not cut through the next row's axial lead on a common front plane.
  const sourceRows=[...new Set(bin.jackets.map(j=>j.points[0].z))].sort((a,b)=>a-b),lastHeight:number[]=[],phases=new Map<number,number>();
  const phasePitch=2*Math.max(...bin.jackets.map(j=>j.radiusM))+.001;
  for(const height of sourceRows){let phase=lastHeight.findIndex(previous=>height-previous>=.16);if(phase<0)phase=lastHeight.length;lastHeight[phase]=height;phases.set(height,phase*phasePitch);}
  for(const j of bin.jackets){const out=local(j.points[1]),port=local(j.points[0]);j.points[1]=world(out.x,port.d+bin.face*((bin.face<0?.030:.035)+phases.get(port.z)!),out.z);}
  const rows:{width:number;diameter:number;members:{j:PhysicalRackJacket;x:number}[]}[]=[];
  const ordered=[...bin.jackets].sort((a,b)=>b.points[0].z-a.points[0].z||bin.side*(local(b.points[0]).x-local(a.points[0]).x)||a.key.localeCompare(b.key));
  for(const j of ordered){
   const diameter=2*j.radiusM;let row=rows.at(-1);
   if(!row||row.width+.0005+diameter>.0145){row={width:0,diameter,members:[]};rows.push(row);}
   const x=row.width+(row.members.length?.0005:0)+j.radiusM;row.members.push({j,x});row.width=x+j.radiusM;row.diameter=Math.max(row.diameter,diameter);
  }
  const heights=serviceShelfHeights(rows.map(row=>row.members.reduce((sum,m)=>sum+m.j.points[0].z,0)/row.members.length-.075),rows.map(row=>row.diameter));
  const lower=(rack.elevation??0)+.14,upper=(rack.elevation??0)+item.dims.h-.04,span=heights[0]-heights.at(-1)!,heightFits=span<=upper-lower;
  const shift=heightFits?Math.max(lower-heights.at(-1)!,Math.min(0,upper-heights[0])):0;
  let cursor=item.dims.d/2-.16;
  for(const [i,row]of rows.entries()){
   const depth=(cursor-row.diameter/2)*bin.face,height=heights[i]+shift;let innerCursor=item.dims.w/2-.045+.0007;
   for(const {j,x}of row.members){
    const inner=(innerCursor+j.radiusM)*bin.side,outer=(item.dims.w/2-.022+x-row.width/2)*bin.side,r=.045,rise=.08;
    innerCursor+=2*j.radiusM+.00035;
    const source=local(j.points[1]),outsideDepth=Math.max(source.d*bin.face,depth*bin.face+r+.04)*bin.face;
    j.serviceFits=heightFits&&Math.abs(inner)+j.radiusM<item.dims.w/2-.03&&Math.abs(outsideDepth)+j.radiusM<item.dims.d/2-.001;
    j.managerFits=Boolean(j.managerFits&&row.width<=.0145&&cursor-row.diameter>=-item.dims.d/2+.16);
    j.points[3]=world(outer,depth,height+r+rise);j.points[4].x=j.points[3].x;j.points[4].y=j.points[3].y;
    j.leadGuides=[world(inner,outsideDepth,height),world(inner,depth+bin.face*r,height),world(inner,depth,height+r),{...j.points[3]}];
   }
   cursor-=row.diameter+.0005;
  }
  const key=JSON.stringify([rack.id,bin.side]),used=item.dims.d/2-.16-cursor,prior=occupiedDepth.get(key)??{used:0,jackets:[]},all=[...prior.jackets,...bin.jackets];
  if(used+prior.used>item.dims.d-.32)for(const j of all)j.managerFits=false;
  occupiedDepth.set(key,{used:prior.used+used,jackets:all});
 }
}
