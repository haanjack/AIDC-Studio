import {resolveCatalog,type Project,type Vec3} from '@aidc/core';
import type {PhysicalRackJacket} from './physicalRackJackets.ts';
import {serviceShelfHeights} from './rackServicePassages.ts';
import {networkServiceBand} from './rackNetworkProfile.ts';
export type NetworkServiceRole='service-fan'|'side-return'|'manager-transition'|'vertical-manager';
export interface NetworkServiceRoute {segments:Vec3[][];roles:NetworkServiceRole[];profile:'elliptic-source-grid/1';bandWidthM:number;columns:number}
type Jacket=PhysicalRackJacket;
type End={j:Jacket;x:number;d:number;z:number;lane:number;turn:number;rx:number;ry:number;startD:number;endD:number};
type Row={compact:boolean;width:number;u:number;face:number;side:number;desired:number;height:number;radius:number;ends:End[]};
// Nested thick jackets need depth separation through the fan, in addition to
// the lateral column gap. Endpoint spacing alone did not clear their arcs.
const COLUMN_GAP_M=.0006,FAN_DEPTH_GAP_M=.00075,k=4/3*Math.tan(Math.PI/8);
export function packNetworkSurfaceRoutes(project:Project,jackets:Iterable<Jacket>){
 const catalog=resolveCatalog(project),racks=new Map(project.equipment.map(e=>[e.id,e])),byRack=new Map<string,Jacket[]>();
 for(const j of jackets){const r=racks.get(j.group.rackId);if(!r||catalog.items.get(r.catalogId)?.category!=='network-rack'||j.group.routing==='local'&&j.localCordFailure!=='shared-cage-breakout')continue;const list=byRack.get(r.id)??[];list.push(j);byRack.set(r.id,list);}
 for(const[id,all]of byRack){
  const rack=racks.get(id)!,item=catalog.items.get(rack.catalogId)!,band=networkServiceBand(item);
  if(!band||all.some(j=>!j.group.deviceEnvelope||!Number.isFinite(j.group.deviceEnvelope.centerZ)||!Number.isFinite(j.group.deviceEnvelope.heightM)||j.group.deviceEnvelope.heightM<=0))continue;
  const a=rack.rotationDeg*Math.PI/180,c=Math.cos(a),s=Math.sin(a);
  const local=(p:Vec3)=>({x:c*(p.x-rack.position.x)+s*(p.y-rack.position.y),d:-s*(p.x-rack.position.x)+c*(p.y-rack.position.y),z:p.z}),world=(p:{x:number;d:number;z:number}):Vec3=>({x:rack.position.x+c*p.x-s*p.d,y:rack.position.y+s*p.x+c*p.d,z:p.z});
  const {minX,maxX}=band,devices=new Map<string,{u:number;centerZ:number;heightM:number;face:number;side:number;members:Jacket[]}>(),rows:Row[]=[];
  for(const j of all){const side=Math.sign(local(j.points[3]).x)||1,face=Math.cos((j.group.rotationDeg-rack.rotationDeg)*Math.PI/180)>=0?1:-1,key=JSON.stringify([j.group.uStart,side,face]),envelope=j.group.deviceEnvelope!,bin=devices.get(key)??{u:j.group.uStart,...envelope,side,face,members:[]};bin.members.push(j);devices.set(key,bin);}
  for(const bin of devices.values()){
   const ordered=[...bin.members].sort((a,b)=>b.points[0].z-a.points[0].z||bin.side*(local(b.points[0]).x-local(a.points[0]).x)),clusters:Jacket[][]=[];
   for(const j of ordered){let cluster=clusters.at(-1);if(!cluster||Math.abs(cluster[0].points[0].z-j.points[0].z)>.004){cluster=[];clusters.push(cluster);}cluster.push(j);}
   // Shallow switches need the entire service width. Keep their leads
   // within the face height, including when two adjacent rows are populated.
   const compact=bin.heightM<.070;
   // Tall, dense switches can share a depth plane between two partial rows.
   // Carry the next free column forward to keep the risers near the port face.
   const dense=bin.heightM>.14&&bin.members.length>=48;
   const width=compact||dense?band.widthM:band.widthM-Math.min(.005,band.widthM*.15);
   let usedAcross=0;
   const deviceRows:Row[]=[];
   for(const cluster of clusters){let row:Row|undefined,used=dense?usedAcross:0;
    for(const j of cluster.sort((a,b)=>bin.side*(local(b.points[0]).x-local(a.points[0]).x))){const p=local(j.points[0]),diameter=2*j.radiusM,gap=row?.ends.length?COLUMN_GAP_M:0;
     if(!row||used+gap+diameter>width){const offset=!row&&used+diameter<=width?used:0;row={compact,width,u:bin.u,face:bin.face,side:bin.side,desired:cluster.reduce((sum,j)=>sum+j.points[0].z,0)/cluster.length,height:0,radius:0,ends:[]};deviceRows.push(row);used=offset;}
     const lane=minX+used+(row.ends.length?COLUMN_GAP_M:0)+j.radiusM;
     // Nest the returns around a common centre, with extra room for 1U
     // patch panels that fill the outer columns beside the front post.
     const turn=Math.max(compact ? .021 : .018,5.6*j.radiusM)+lane-minX;
     row.ends.push({j,x:p.x*bin.side,d:p.d*bin.face,z:p.z,lane,turn,rx:lane-turn-p.x*bin.side,ry:0,startD:0,endD:0});row.radius=Math.max(row.radius,j.radiusM);used=lane+j.radiusM-minX;usedAcross=used+COLUMN_GAP_M;
    }
   }
   const diameters=deviceRows.map(row=>2*row.radius),maxRadius=Math.max(...deviceRows.map(row=>row.radius)),bounds={min:bin.centerZ-bin.heightM/2+maxRadius+.001,max:bin.centerZ+bin.heightM/2-maxRadius-.001};
   let heights:number[],heightFits=true;try{heights=serviceShelfHeights(deviceRows.map(r=>r.desired),diameters,.00075,bounds);}catch{heightFits=false;heights=serviceShelfHeights(deviceRows.map(r=>r.desired),diameters,.00075);}
   // Clear the protruding uplink boots before sweeping the shorter
   // plugs sideways. Keep the turn behind the front corner post.
   const leadPlane=compact?Math.min(item.dims.d/2-.11,Math.max(...deviceRows.flatMap(row=>row.ends.map(e=>e.d)))+.025):0;
   for(const[i,row]of deviceRows.entries()){row.height=heights[i];let previous:End|undefined;
    for(const e of row.ends){
     const rmin=5.2*e.j.radiusM,axial=Math.max(.015,1.05*Math.sqrt(6*rmin*Math.abs(row.height-e.z)));
     e.startD=Math.max(e.d+axial,leadPlane,compact&&previous?previous.startD:0);
     const lower=e.rx>0?(e.rx<.05?1.20:1.05)*Math.sqrt(rmin*e.rx):Math.max(.02,1.03*Math.sqrt(rmin*.005));
     const prior=previous?previous.endD+previous.j.radiusM+e.j.radiusM+Math.max(FAN_DEPTH_GAP_M,previous.j.radiusM-.0025,e.j.radiusM-.0025):0;
     e.endD=Math.max(e.startD+lower,prior);
     e.ry=e.endD-e.startD;
     e.j.serviceFits=heightFits&&e.rx>0&&e.ry<=e.rx*e.rx/rmin/1.03&&e.endD+e.j.radiusM<item.dims.d/2-.002&&e.lane+e.j.radiusM<=maxX+1e-9;e.j.managerFits&&=width>=2*e.j.radiusM;previous=e;
    }rows.push(row);
   }
  }
  for(const side of [-1,1])for(const face of [-1,1]){
   const active=rows.filter(r=>r.side===side&&r.face===face).sort((a,b)=>b.height-a.height||b.u-a.u),upper=item.dims.d/2-.1605;
   if(!active.length)continue;
   // Pack consecutive ports as one bank. A partial row can use free
   // columns beside the row above it. Never turn through an occupied stem.
   const shared=rows.some(row=>row.side===side&&row.face!==face);
   const lower=shared ? .025 : -item.dims.d/2+.16;
   const placed:{lo:number;hi:number;back:number}[]=[];
   for(const row of active){
    const {width}=row;
    const last=row.ends.at(-1)!;
    const rowStart=row.ends[0].lane-row.ends[0].j.radiusM;
    const rowWidth=last.lane+last.j.radiusM-rowStart;
    const starts=new Set([rowStart,...placed.map(p=>p.hi+COLUMN_GAP_M)]);
    const maxEntry=Math.min(...row.ends.map(e=>e.endD-e.turn-.037));
    let offset=0,front=-Infinity;
    for(const lo of starts){
     if(lo+rowWidth>minX+width+1e-9)continue;
     let limit=Math.min(upper-row.radius,maxEntry-(lo-rowStart));
     for(const p of placed){
      if(lo+rowWidth+COLUMN_GAP_M<=p.lo+1e-9||lo>=p.hi+COLUMN_GAP_M-1e-9)continue;
      limit=Math.min(limit,p.back-.00075-row.radius);
     }
     if(limit>front+1e-9){front=limit;offset=lo-rowStart;}
    }
    const targetD=Number.isFinite(front)?front:lower;
    placed.push({lo:rowStart+offset,hi:rowStart+offset+rowWidth,back:targetD-row.radius});
    for(const e of row.ends){
     e.lane+=offset;e.turn+=offset;
     const {j}=e,segments:Vec3[][]=[],roles:NetworkServiceRole[]=[],point=(x:number,d:number,z:number)=>world({x:x*side,d:d*face,z}),add=(p:number[][],role:NetworkServiceRole)=>{segments.push(p.map(([x,d,z])=>point(x,d,z)));roles.push(role);},startD=e.startD,axial=startD-e.d,preX=e.lane-e.turn,z=row.height-(row.compact?0:.009),r=.035;
     add([[e.x,e.d,e.z],[e.x,e.d+axial/3,e.z],[e.x,startD-axial/3,row.height],[e.x,startD,row.height]],'service-fan');
     const safeRx=Math.max(0,e.rx);
     add([[e.x,startD,row.height],[e.x,startD+k*e.ry,row.height],[preX-k*safeRx,e.endD,z],[preX,e.endD,z]],'service-fan');
     add([[preX,e.endD,z],[preX+k*e.turn,e.endD,z],[e.lane,e.endD-e.turn+k*e.turn,z],[e.lane,e.endD-e.turn,z]],'side-return');
     add([[e.lane,e.endD-e.turn,z],[e.lane,targetD+r,z]],'side-return');
     add([[e.lane,targetD+r,z],[e.lane,targetD+r-k*r,z],[e.lane,targetD,z+r-k*r],[e.lane,targetD,z+r]],'manager-transition');
     add([[e.lane,targetD,z+r],[e.lane,targetD,z+r+.025]],'vertical-manager');
     segments[0][0]={...j.points[0]};
     if(j.group.routing==='local')j.unresolvedLocalCollector=true;
     j.serviceRoute={segments,roles,profile:band.profile,bandWidthM:width,columns:row.ends.length};j.serviceFits&&=targetD-row.radius>lower&&e.endD-e.turn>=targetD+r+.001;j.points[3]=point(e.lane,targetD,z+r+.025);j.points[4].x=j.points[3].x;j.points[4].y=j.points[3].y;delete j.serviceArcHandleM;delete j.fanWaypoints;j.serviceColumns=row.ends.length;
    }
   }
  }

 }
}

export function packSurfaceRoofRoutes(project:Project,jackets:Iterable<Jacket>){
 const source=[...jackets],catalog=resolveCatalog(project),racks=new Map(project.equipment.map(e=>[e.id,e])),byRack=new Map<string,Jacket[]>();
 for(const j of source)if(j.serviceRoute&&(j.group.routing==='overhead'||j.unresolvedLocalCollector)){const list=byRack.get(j.group.rackId)??[];list.push(j);byRack.set(j.group.rackId,list);}
 for(const[id,all]of byRack){
  const rack=racks.get(id)!,item=catalog.items.get(rack.catalogId)!,hall=project.halls.find(h=>h.id===rack.hallId),grid=source.filter(j=>j.group.rackId===id&&j.serviceRoute),a=rack.rotationDeg*Math.PI/180,c=Math.cos(a),s=Math.sin(a),local=(p:Vec3)=>({x:c*(p.x-rack.position.x)+s*(p.y-rack.position.y),d:-s*(p.x-rack.position.x)+c*(p.y-rack.position.y),z:p.z}),world=(x:number,d:number,z:number):Vec3=>({x:rack.position.x+c*x-s*d,y:rack.position.y+s*x+c*d,z}),maxRadius=Math.max(...grid.map(j=>j.radiusM)),startZ=(rack.elevation??0)+item.dims.h+.012+maxRadius;
  for(const side of [-1,1]){
   const members=all.filter(j=>Math.sign(local(j.points[3]).x)===side);if(!members.length)continue;
   // Reserve the allocated side grid, including leads whose external route is
   // unavailable. A hall-route change must not reshape an unbound local collector.
   const xs=grid.filter(j=>Math.sign(local(j.points[3]).x)===side).map(j=>Math.abs(local(j.points[3]).x)),center=(Math.min(...xs)+Math.max(...xs))/2,shift=center-.04,leg=.03,radiusSum=shift-leg,corner=(Math.min(...xs)+Math.max(...xs)-radiusSum)/2;
   for(const j of members){if(j.unresolvedLocalCollector)while(j.points.length<7)j.points.push({...j.points.at(-1)!});const p=local(j.points[3]),x=p.x*side,ri=x-corner,ro=radiusSum-ri,d=p.d,z=startZ,top=z+radiusSum,endX=x-shift,targetZ=Math.max(top+.012,j.group.points.at(-1)!.z),segments:Vec3[][]=[],point=(x:number,z:number)=>world(x*side,d,z),line=(ax:number,az:number,bx:number,bz:number)=>segments.push([point(ax,az),point(bx,bz)]);
    line(x,p.z,x,z);
    segments.push([point(x,z),point(x,z+k*ri),point(corner+k*ri,z+ri),point(corner,z+ri)]);
    line(corner,z+ri,corner-leg,z+ri);
    segments.push([point(corner-leg,z+ri),point(corner-leg-k*ro,z+ri),point(endX,top-k*ro),point(endX,top)]);
    line(endX,top,endX,targetZ);
    segments[0][0]={...j.points[3]};
    const logical={...j.group.points.at(-1)!},end=point(endX,targetZ),fits=targetZ<=(hall?.trayHeight??Infinity)-.09&&Math.min(ri,ro)>12*j.radiusM;
    j.roofRoute={segments,layer:0,radiusM:Math.min(ri,ro),anchorOffsetM:Math.hypot(end.x-logical.x,end.y-logical.y),logicalAnchor:logical,handoff:'unbound-representative-route',fits,strategy:'concentric-side-grid'};j.roofFits=fits;j.roofFailure=fits?undefined:'headroom';j.points[4]=point(x,z);j.points[j.points.length-2]=point(endX,top);j.points[j.points.length-1]=end;
   }
  }
 }
}
