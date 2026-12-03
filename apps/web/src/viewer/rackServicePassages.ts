import {COOLANT_EXTERIOR,resolveCatalog,type Project} from '@aidc/core';
import type {PhysicalRackJacket} from './physicalRackJackets.ts';

/** Least-squares ordered heights with a metric separation between shelves.
 * Adding cumulative pitch to the targets yields ordinary isotonic order. */
export function serviceShelfHeights(desired:readonly number[],diameters:readonly number[],gap=.0005,bounds?:{min:number;max:number}){
 if(desired.length!==diameters.length||desired.some(v=>!Number.isFinite(v))||diameters.some(v=>!Number.isFinite(v)||v<=0)||!Number.isFinite(gap)||gap<0)throw new RangeError('Invalid service shelf dimensions');
 const offsets=desired.map(()=>0);for(let i=1;i<offsets.length;i++)offsets[i]=offsets[i-1]+(diameters[i-1]+diameters[i])/2+gap;
 if(bounds&&(!Number.isFinite(bounds.min)||!Number.isFinite(bounds.max)||bounds.max-bounds.min<(offsets.at(-1)??0)))throw new RangeError('Service shelves exceed bounds');
 const blocks:{sum:number;count:number;start:number}[]=[];
 for(let i=0;i<desired.length;i++){
  blocks.push({sum:desired[i]+offsets[i],count:1,start:i});
  while(blocks.length>1){const b=blocks.at(-1)!,a=blocks.at(-2)!;if(a.sum/a.count>=b.sum/b.count)break;blocks.splice(-2,2,{sum:a.sum+b.sum,count:a.count+b.count,start:a.start});}
 }
 const heights=desired.map(()=>0);for(const b of blocks)for(let i=b.start;i<b.start+b.count;i++){
  const ordered=b.sum/b.count,value=bounds?Math.max(bounds.min+(offsets.at(-1)??0),Math.min(bounds.max,ordered)):ordered;heights[i]=value-offsets[i];
 }return heights;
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
  // A dedicated GPU lead shelf avoids compressing two long service fans into
  // one narrow return. It also keeps stacked NIC/host decks out of one shelf.
  const gpu=item.category==='gpu-rack',laneGap=.0005;
  const rows:{width:number;diameter:number;members:{j:PhysicalRackJacket;x:number}[]}[]=[];
  const ordered=[...bin.jackets].sort((a,b)=>b.points[0].z-a.points[0].z||bin.side*(local(b.points[0]).x-local(a.points[0]).x)||a.key.localeCompare(b.key));
  for(const j of ordered){
   const diameter=2*j.radiusM;let row=rows.at(-1);
   if(!row||gpu||row.width+laneGap+diameter>.0145){row={width:0,diameter,members:[]};rows.push(row);}
   const x=row.width+(row.members.length?laneGap:0)+j.radiusM;row.members.push({j,x});row.width=x+j.radiusM;row.diameter=Math.max(row.diameter,diameter);
  }
  // Keep GPU front service loops close to their NIC/host tier, above the next
  // drawer's quick disconnects.
  const drop=gpu?(bin.face>0?.010:.035):.075;
  const desired=rows.map(row=>row.members.reduce((sum,m)=>sum+m.j.points[0].z,0)/row.members.length-drop),diameters=rows.map(row=>row.diameter),shelfGap=gpu?.006:.0005;
  const unbounded=serviceShelfHeights(desired,diameters,shelfGap);
  // The cabinet base slab ends at 57.5 mm. A 65 mm service floor leaves space
  // for its jacket; the old 140 mm bound raised low GPU leads above their ports.
  const lower=(rack.elevation??0)+(gpu?.065:.14),upper=(rack.elevation??0)+item.dims.h-.04;
  const span=gpu?diameters.slice(1).reduce((sum,d,i)=>sum+(d+diameters[i])/2+shelfGap,0):unbounded[0]-unbounded.at(-1)!,heightFits=span<=upper-lower;
  // Bound the ordered solution, not the entire rack by one translation. One
  // low host row must not raise every higher fan and erase its service drop.
  const heights=gpu&&heightFits?serviceShelfHeights(desired,diameters,shelfGap,{min:lower,max:upper}):unbounded;
  const shift=!gpu&&heightFits?Math.max(lower-heights.at(-1)!,Math.min(0,upper-heights[0])):0;
  let cursor=item.dims.d/2-.16;
  let pairedDepth:number|undefined;
  for(const [i,row]of rows.entries()){
   const next=rows[i+1];
   const pair=gpu&&bin.face>0&&pairedDepth===undefined&&next&&
    row.members[0].j.group.fabricKey==='scale-out'&&next.members[0].j.group.fabricKey==='scale-out'&&
    row.diameter+next.diameter+laneGap<=.0145;
   const laneDiameter=pair?Math.max(row.diameter,next.diameter):row.diameter;
   const depth=pairedDepth??((cursor-laneDiameter/2)*bin.face),height=heights[i]+shift;
   // Two neighbouring scale-out shelves can share one depth slot. Keep the
   // higher lead on the inside so the lower lead can sweep out underneath it.
   const offset=pairedDepth!==undefined?(rows[i-1].diameter+laneGap)/2:pair?-(next.diameter+laneGap)/2:0;
   const approachOffset=pairedDepth!==undefined?offset+(row.diameter+laneGap)/2:0;
   let innerCursor=item.dims.w/2-.045+.0007;
   for(const {j,x}of row.members){
    const inner=(innerCursor+j.radiusM+approachOffset)*bin.side,outer=(item.dims.w/2-.022+x-row.width/2+offset)*bin.side,r=.045,rise=.08;
    innerCursor+=2*j.radiusM+.00035;
    const source=local(j.points[1]),outsideDepth=Math.max(source.d*bin.face,depth*bin.face+r+.04)*bin.face;
    j.serviceFits=heightFits&&Math.abs(inner)+j.radiusM<item.dims.w/2-.03&&Math.abs(outsideDepth)+j.radiusM<item.dims.d/2-.001;
    j.managerFits=Boolean(j.managerFits&&row.width<=.0145&&cursor-row.diameter>=-item.dims.d/2+.16);
    j.points[3]=world(outer,depth,height+r+rise);j.points[4].x=j.points[3].x;j.points[4].y=j.points[3].y;
    j.leadGuides=[world(inner,outsideDepth,height),world(inner,depth+bin.face*r,height),world(inner,depth,height+r),{...j.points[3]}];
    if(gpu){
     // A cubic with equal outward handles stays within max(endpoint depth)
     // + 3/4 handle. Reserve 2 mm to the cabinet instead of clipping the arc.
     const port=local(j.points[0]),entry=Math.max(port.d*bin.face,depth*bin.face+r+.003);
     const coolantReserve=bin.face<0&&(item.cooling?.liquidFraction??0)>0
       ? COOLANT_EXTERIOR.rearManifoldInsetM+COOLANT_EXTERIOR.manifoldRadiusM+.008 : 0;
     const room=item.dims.d/2-coolantReserve-j.radiusM-.002-entry;
     j.serviceArcHandleM=Math.max(.005,Math.min(.14,room*4/3));
     j.serviceFits&&=room>0;
    }
   }
   if(pairedDepth===undefined)cursor-=laneDiameter+laneGap;
   pairedDepth=pair?depth:undefined;
  }
  const key=JSON.stringify([rack.id,bin.side]),used=item.dims.d/2-.16-cursor,prior=occupiedDepth.get(key)??{used:0,jackets:[]},all=[...prior.jackets,...bin.jackets];
  if(used+prior.used>item.dims.d-.32)for(const j of all)j.managerFits=false;
  occupiedDepth.set(key,{used:prior.used+used,jackets:all});
 }
}
