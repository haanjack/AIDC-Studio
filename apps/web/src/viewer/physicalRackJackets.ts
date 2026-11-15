import {resolveCatalog,type Project,type RackCableGroup} from '@aidc/core';
import {cableLaneAssignment} from './cableLaneAssignment.ts';

type Point=RackCableGroup['points'][number];
export const physicalJacketKey=(g:RackCableGroup)=>JSON.stringify([g.rackId,g.socketPoint,g.termination.form]);
export interface PhysicalRackJacket {
 key:string;group:RackCableGroup;points:Point[];leadGuides:Point[]|undefined;
 radiusM:number;managerFits:boolean;roofFits:boolean;logicalAddresses:string[];
}
const compareJackets=(a:PhysicalRackJacket,b:PhysicalRackJacket)=>a.group.uStart-b.group.uStart||(a.group.port??a.group.label).localeCompare(b.group.port??b.group.label,undefined,{numeric:true});
/** Renderer-neutral metric jacket paths, one per visible cage. Shared logical
 * lanes retain one exterior lead; this does not assert a manufacturer breakout
 * map or connect the representative tray trunks into rated physical harnesses. */
export function physicalRackJackets(project:Project,groups:readonly RackCableGroup[]){
 const catalog=resolveCatalog(project),racks=new Map(project.equipment.map(e=>[e.id,e])),jackets=new Map<string,PhysicalRackJacket>();
 for(const group of groups){
  const key=physicalJacketKey(group),prior=jackets.get(key);
  if(prior){if(group.port&&!prior.logicalAddresses.includes(group.port))prior.logicalAddresses.push(group.port);continue;}
  jackets.set(key,{key,group,points:group.points.map(p=>({...p})),leadGuides:group.leadGuides?.map(p=>({...p})),radiusM:group.termination.radiusM,managerFits:group.managerFits!==false,roofFits:true,logicalAddresses:group.port?[group.port]:[]});
 }
 const bins=new Map<string,{rackId:string;side:number;depth:number;jackets:PhysicalRackJacket[]}>();
 for(const jacket of jackets.values()){
  const g=jacket.group,rack=racks.get(g.rackId);if(!rack||g.routing==='local'||g.points.length<5)continue;
  const angle=rack.rotationDeg*Math.PI/180,dx=g.points[3].x-rack.position.x,dy=g.points[3].y-rack.position.y;
  const side=Math.sign(Math.cos(angle)*dx+Math.sin(angle)*dy)||1,depth=-Math.sin(angle)*dx+Math.cos(angle)*dy;
  const key=JSON.stringify([g.rackId,g.managerChannelId??[g.fabricKey,g.fabric,side,depth]]),bin=bins.get(key)??{rackId:g.rackId,side,depth,jackets:[]};
  bin.jackets.push(jacket);bins.set(key,bin);
 }
 const cursors=new Map<string,number>();
 for(const bin of [...bins.values()].sort((a,b)=>a.rackId.localeCompare(b.rackId)||a.side-b.side||b.depth-a.depth)){
  const rack=racks.get(bin.rackId)!,item=catalog.items.get(rack.catalogId);if(!item)continue;
  // Keep the entry lanes inward of the corner posts as the lead returns through
  // the side gate. Filling the full side gutter made outer lanes hit a post.
  const angle=rack.rotationDeg*Math.PI/180,c=Math.cos(angle),s=Math.sin(angle),width=.016,gap=.0005;
  // Shelf packing reserves an actual circular jacket footprint, rather than
  // making every lead converge onto the same representative bundle centre.
  const rows:{width:number;height:number;members:{jacket:PhysicalRackJacket;x:number}[]}[]=[];
  for(const jacket of [...bin.jackets].sort((a,b)=>b.radiusM-a.radiusM||compareJackets(a,b))){
   const diameter=2*jacket.radiusM;let row=rows.at(-1);
   if(!row||row.width+gap+diameter>width){row={width:0,height:diameter,members:[]};rows.push(row);}
   const x=row.width+(row.members.length?gap:0)+jacket.radiusM;
   row.members.push({jacket,x});row.width=x+jacket.radiusM;row.height=Math.max(row.height,diameter);
  }
  const key=JSON.stringify([rack.id,bin.side]),front=cursors.get(key)??item.dims.d/2-.08;
  let rowDepth=0;
  for(const row of rows){
   for(const {jacket,x} of row.members){
    const across=(item.dims.w/2-.035+x-row.width/2)*bin.side,depth=front-rowDepth-row.height/2;
    const fits=row.width<=width&&depth-jacket.radiusM>=-item.dims.d/2+.08;
    jacket.managerFits=Boolean(jacket.managerFits&&fits);
    if(fits)for(const index of [3,4]){
     jacket.points[index].x=rack.position.x+c*across-s*depth;
     jacket.points[index].y=rack.position.y+s*across+c*depth;
    }
   }
   rowDepth+=row.height+gap;
  }
  cursors.set(key,front-rowDepth-.006);
 }
 // The final section is vertical. Distinct horizontal hex-grid lanes keep
 // jackets separate at the route anchor without changing the source centreline.
 const anchors=new Map<string,PhysicalRackJacket[]>();
 for(const jacket of jackets.values())if(jacket.group.routing==='overhead'&&jacket.points.length>5){
  const key=JSON.stringify([jacket.group.rackId,jacket.group.points.at(-1)]),list=anchors.get(key)??[];
  list.push(jacket);anchors.set(key,list);
 }
 const roofLevels=new Map<string,{height:number;radius:number}>(),occupiedAnchors=new Map<string,{x:number;y:number;radius:number}[]>();
 for(const list of [...anchors.values()].sort((a,b)=>a[0].group.rackId.localeCompare(b[0].group.rackId)||a[0].group.points.at(-1)!.y-b[0].group.points.at(-1)!.y||a[0].group.points.at(-1)!.x-b[0].group.points.at(-1)!.x)){
  list.sort(compareJackets);const maxRadius=list.reduce((max,j)=>Math.max(max,j.radiusM),0),pitch=2*maxRadius+.0005;
  const rack=racks.get(list[0].group.rackId)!,angle=rack.rotationDeg*Math.PI/180,c=Math.cos(angle),s=Math.sin(angle),baseAnchor=list[0].group.points.at(-1)!;
  const occupied=occupiedAnchors.get(rack.id)??[];
  const slots:{x:number;y:number}[]=[];
  for(let ring=0;slots.length<list.length;ring++){
   const candidates:{x:number;y:number}[]=[];
   for(let q=-ring;q<=ring;q++)for(let r=-ring;r<=ring;r++)if(Math.max(Math.abs(q),Math.abs(r),Math.abs(q+r))===ring)candidates.push({x:pitch*(q+r/2),y:pitch*Math.sqrt(3)/2*r});
   candidates.sort((a,b)=>a.x*a.x+a.y*a.y-b.x*b.x-b.y*b.y||a.x-b.x||a.y-b.y);
   slots.push(...candidates.filter(slot=>occupied.every(p=>Math.hypot(baseAnchor.x+c*slot.x-s*slot.y-p.x,baseAnchor.y+s*slot.x+c*slot.y-p.y)>=maxRadius+p.radius+.0005)));
  }
  const targets=slots.slice(0,list.length).map(slot=>({x:list[0].group.points.at(-1)!.x+c*slot.x-s*slot.y,y:list[0].group.points.at(-1)!.y+s*slot.x+c*slot.y}));
  occupied.push(...targets.map(p=>({...p,radius:maxRadius})));occupiedAnchors.set(rack.id,occupied);
  const assignment=cableLaneAssignment(list.map(j=>j.points[4]),targets);
  const baseRoof=list[0].points[4].z,prior=roofLevels.get(rack.id);
  const roof=prior?Math.max(baseRoof,prior.height+prior.radius+maxRadius+.0005):baseRoof;
  roofLevels.set(rack.id,{height:roof,radius:maxRadius});
  const hall=project.halls.find(h=>h.id===rack.hallId),parentSafeHeight=hall?(hall.trayHeight-.09):Infinity;
  list.forEach((jacket,i)=>{
   const endpoint=jacket.points.at(-1)!;
   // The handoff may continue up the existing vertical tray riser. Leave enough
   // straight leg for the quadratic roof fillet to retain the bend guard.
   const handoff=Math.max(endpoint.z,roof+Math.SQRT2*10*maxRadius+.005);
   jacket.roofFits=handoff<=parentSafeHeight;
   jacket.points[4].z=roof;jacket.points[jacket.points.length-2].z=roof;
   for(const index of [jacket.points.length-2,jacket.points.length-1]){
    jacket.points[index].x=targets[assignment[i]].x;
    jacket.points[index].y=targets[assignment[i]].y;
   }
   endpoint.z=handoff;
  });
 }
 return jackets;
}
