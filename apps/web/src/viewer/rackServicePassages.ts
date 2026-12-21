import {resolveCatalog,type Project} from '@aidc/core';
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

const frontInset=.16,bankPitch=.0049,bankLevels=5,strapGap=.0045;
export function frontStrapGroup(depth:number,cabinetDepth:number){
 return Math.floor((cabinetDepth/2-frontInset-depth)/(bankPitch*bankLevels+strapGap));
}

// Feed the two scale-out columns and the auxiliary column independently.
// All three turn inboard of the risers. Reserve a small strap gap between
// banks instead of lining the whole wall with a single row of jackets.
function frontBanks(leads:PhysicalRackJacket[],halfWidth:number,front:number){
 const layout=new Map<PhysicalRackJacket,{inner:number;outer:number;depth:number}>();
 if(!leads.length||leads.some(j=>j.radiusM>.00225)||halfWidth<.299)return layout;
 let rank=0;
 for(let start=0;start<leads.length;){
  // Start a new bank at each tray. Members of an outer column must never
  // return through the upward bend of an earlier tray on an inner column.
  let end=start+1;
  while(end<leads.length&&leads[end].group.uStart===leads[start].group.uStart)end++;
  const tray=leads.slice(start,end);
  const data=tray.filter(j=>j.group.fabricKey==='scale-out');
  const paired=data.length%2===0&&data.every((j,i)=>j===tray[i])&&tray.length-data.length<=data.length/2;
  for(const [i,j] of tray.entries()){
   const aux=paired&&i>=data.length;
   const col=paired?(aux?2:i%2):i%3;
   const level=rank+(paired?(aux?i-data.length:Math.floor(i/2)):Math.floor(i/3));
   const depth=front-.0025-level*bankPitch-Math.floor(level/bankLevels)*strapGap;
   layout.set(j,{inner:halfWidth-.0422+col*bankPitch,outer:halfWidth-.0268+col*bankPitch,depth});
  }
  rank+=paired?data.length/2:Math.ceil(tray.length/3);
  start=end;
 }
 return layout;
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
  for(const j of bin.jackets){if(j.group.termination.sideExitM)continue;const out=local(j.points[1]),port=local(j.points[0]);j.points[1]=world(out.x,port.d+bin.face*((bin.face<0?.030:.035)+phases.get(port.z)!),out.z);}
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
  const desired=rows.map(row=>row.members.reduce((sum,m)=>sum+m.j.points[0].z+Math.abs(m.j.group.termination.sideExitM??0),0)/row.members.length-drop),diameters=rows.map(row=>row.diameter),shelfGap=gpu?.006:.0005;
  const unbounded=serviceShelfHeights(desired,diameters,shelfGap);
  // The cabinet base slab ends at 57.5 mm. A 65 mm service floor leaves space
  // for its jacket; the old 140 mm bound raised low GPU leads above their ports.
  const lower=(rack.elevation??0)+(gpu?.065:.14),upper=(rack.elevation??0)+item.dims.h-.04;
  const span=gpu?diameters.slice(1).reduce((sum,d,i)=>sum+(d+diameters[i])/2+shelfGap,0):unbounded[0]-unbounded.at(-1)!,heightFits=span<=upper-lower;
  // Bound the ordered solution, not the entire rack by one translation. One
  // low host row must not raise every higher fan and erase its service drop.
  const heights=gpu&&heightFits?serviceShelfHeights(desired,diameters,shelfGap,{min:lower,max:upper}):unbounded;
  const shift=!gpu&&heightFits?Math.max(lower-heights.at(-1)!,Math.min(0,upper-heights[0])):0;
  let cursor=item.dims.d/2-frontInset;
  const banks=frontBanks(gpu&&bin.face>0?ordered:[],item.dims.w/2,cursor);
  let pairedDepth:number|undefined;
  for(const [i,row]of rows.entries()){
   const next=rows[i+1];
   const pair=!banks.size&&gpu&&bin.face>0&&pairedDepth===undefined&&next&&
    row.members[0].j.group.fabricKey===next.members[0].j.group.fabricKey&&
    row.members[0].j.group.uStart===next.members[0].j.group.uStart&&
    row.diameter+next.diameter+laneGap<=.0145;
   const laneDiameter=pair?Math.max(row.diameter,next.diameter):row.diameter;
   const slot=banks.get(row.members[0].j);
   const depth=slot?.depth??pairedDepth??((cursor-laneDiameter/2)*bin.face),height=heights[i]+shift;
   // Two adjacent ports from the same device can share one depth slot. Keep the
   // higher lead on the inside so the lower lead can sweep out underneath it.
   const offset=pairedDepth!==undefined?(rows[i-1].diameter+laneGap)/2:pair?-(next.diameter+laneGap)/2:0;
   const approachOffset=pairedDepth!==undefined?offset+(row.diameter+laneGap)/2:0;
   let innerCursor=item.dims.w/2-.045+(item.dims.d<1.16?.002:.0007);
   for(const {j,x}of row.members){
    const inner=(slot?.inner??(innerCursor+j.radiusM+approachOffset))*bin.side,outer=(slot?.outer??(item.dims.w/2-(gpu&&bin.face>0?.026:.022)+x-row.width/2+offset))*bin.side,r=.045,rise=.08;
    innerCursor+=2*j.radiusM+.00035;
    const source=local(j.points[1]),outsideDepth=Math.max(source.d*bin.face,depth*bin.face+r+.04)*bin.face;
    j.serviceFits=heightFits&&Math.abs(inner)+j.radiusM<item.dims.w/2-.03&&Math.abs(outsideDepth)+j.radiusM<item.dims.d/2-.001;
    j.managerFits=Boolean(j.managerFits&&row.width<=.0145&&cursor-row.diameter>=-item.dims.d/2+.16);
    j.points[3]=world(outer,depth,height+r+rise);j.points[4].x=j.points[3].x;j.points[4].y=j.points[3].y;
    j.leadGuides=[world(inner,outsideDepth,height),world(inner,depth+bin.face*r,height),world(inner,depth,height+r),{...j.points[3]}];
    if(j.group.termination.sideExitM){
     // Clear the drawer pull before turning inwards at the side passage.
     j.serviceFits&&=(inner-source.x)*bin.side>.035&&Math.abs(source.d-depth)>r+.035;
    }else if(gpu){
     // A cubic with equal outward handles stays within max(endpoint depth)
     // + 3/4 handle. Reserve 2 mm to the cabinet instead of clipping the arc.
     const port=local(j.points[0]),entry=Math.max(port.d*bin.face,depth*bin.face+r+.003),room=item.dims.d/2-j.radiusM-.002-entry;
     j.serviceArcHandleM=Math.max(.005,Math.min(j.group.routing==='unrouted'?.16:.14,room*4/3));
     j.serviceFits&&=room>0;
    }
   }
   if(slot)cursor=Math.min(cursor,slot.depth-.0025);
   else if(pairedDepth===undefined)cursor-=laneDiameter+laneGap;
   pairedDepth=pair?depth:undefined;
  }
  const key=JSON.stringify([rack.id,bin.side]),used=item.dims.d/2-frontInset-cursor,prior=occupiedDepth.get(key)??{used:0,jackets:[]},all=[...prior.jackets,...bin.jackets];
  if(used+prior.used>item.dims.d-.32)for(const j of all)j.managerFits=false;
  occupiedDepth.set(key,{used:prior.used+used,jackets:all});
 }
}
