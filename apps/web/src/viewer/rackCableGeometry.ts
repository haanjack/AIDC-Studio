import * as THREE from 'three';
import {mergeGeometries} from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {buildHallPrims,rackCableGroups,UNSPECIFIED_CABLE_JACKET,type HallPrims,type Project,type ProjectAnalysis,type RackCableGroup} from '@aidc/core';
import {cableVisualKind,type CableVisualKind} from './cableAppearance.ts';
import {physicalCordKey,physicalCordPath,physicalJacketLead,rackPatchLead,roundedPath,cableTubeGeometry,cableRadialSegments} from './cableGeometry.ts';
import {collectorPoint,jacketCollector,roofBypass,trayForkArm} from './cableCollector.ts';
import {CableObstacles} from './cableObstacles.ts';
import {rackEntryLayout} from './trayPacking.ts';
import {trayBundleEnvelope,traySampleLimit} from './trayCableRouting.ts';
import {trayJacketSampleGeometry} from './assets/industrialGeometry.ts';
import {cablePlugGeometry} from './cablePlugGeometry.ts';
import {previewLocalCords,physicalRackJackets,physicalJacketKey,RACK_CABLE_GEOMETRY_MODEL} from './physicalRackJackets.ts';
import {rackJacketShading} from './rackJacketShading.ts';
import {trayDropTies,type TrayDrop} from './rackBundleTies.ts';
import {rackCableSupportGeometry} from './rackCableSupports.ts';

type Point = [number,number,number];
type Bucket = {id:string;kind:CableVisualKind;color:string;rackId?:string;lines:Point[];trunks:Point[];tubes:THREE.BufferGeometry[];boots:THREE.BufferGeometry[];leads:number;risers:number;bundledCords:number;jackets:number;sharedCages:number;managerOverflows:number;roofOverflows:number;serviceOverflows:number;roofPlannedCount:number;serviceArcCount:number;cords:number;localCords:number;reservedLocalCords:number;localRouteFailures:number;unresolvedLocalConnections:Set<string>;unresolvedLocalCollectors:{port:string;connectionKeys:string[];reason:string;handoff:string}[];plannedFans:number;fanFailures:number;maximumServiceColumns:number;networkRoutes:number;networkRouteFailures:number;networkBandWidthM:number;portSpeedIssues:{port:string;linkGbps:number;portGbps:number}[]};
/** Each visible cage retains its source/radius. A resolved local pair shares one
 * continuous cord; other jackets run to cabinet collectors. Tray trunks remain
 * representative, with no asserted physical breakout map. */
export function buildRackCableGeometry(project:Project,analysis:ProjectAnalysis,hallId:string,rackIds:string[],connectionKey?:string,options:{scene?:HallPrims|null;includeContext?:boolean;includePortHardware?:boolean;physicalOverview?:boolean;detailed?:boolean;connectedJackets?:ReadonlySet<string>}={}){
 const detail=!!connectionKey||rackIds.length>0,physicalOverview=!!options.physicalOverview&&!detail;
 const view=rackCableGroups(project,analysis,hallId,{connectionKey,rackIds,detail:true,limit:detail?1024:65536});
 const packingView=detail&&view.groups.length?rackCableGroups(project,analysis,hallId,{rackIds:[...new Set(view.groups.map(g=>g.rackId))],detail:true,limit:65536}):view;
 const jackets=detail||physicalOverview?physicalRackJackets(project,packingView.groups):undefined;
 const shade=rackJacketShading(jackets?.values()??[]);
 const hall=project.halls.find(h=>h.id===hallId);
 const scene=options.scene??(hall?buildHallPrims(project,analysis,{hallId,detail:'pod'}):undefined);
 const obstacles=hall?new CableObstacles(hall,project.equipment,scene?.pipes,scene?.prims):undefined;
 const drops:TrayDrop[]=[];
 let collectorCount=0,unroutedCollectors=0;
 const visualGroups=new Map<string,RackCableGroup>();
 for(const group of packingView.groups){
  const key=physicalJacketKey(group);
  if(!visualGroups.has(key))visualGroups.set(key,group);
 }
 const buckets=new Map<string,Bucket>(),sockets:THREE.BufferGeometry[]=[],collars:THREE.BufferGeometry[]=[],optics:THREE.BufferGeometry[]=[],copper:THREE.BufferGeometry[]=[],contacts:THREE.BufferGeometry[]=[];
 const plugged=new Set<string>(),fans=new Set<string>(),bundledFans=new Set<string>(),countedUnresolved=new Set<string>(),connectorLines:Point[]=[];
 const drawnJackets=new Set<string>(),drawnCords=new Set<string>();
 const risers=new Map<string,{rackId:string;bucket:Bucket;points:THREE.Vector3[];radiusSquared:number;fans:Set<string>;entryHeights:number[];rotationDeg:number;highestEntry:number;roofY:number;stemKey?:string}>();
 const sample=(curve:THREE.Curve<THREE.Vector3>,steps:number,out:Point[])=>{const p=curve.getPoints(steps);for(let i=1;i<p.length;i++)out.push(p[i-1].toArray() as Point,p[i].toArray() as Point);};
 // Keep the other cabinets connected to their visible trunks while inspecting
 // a rack. Do not add neighbours to the selection or to the port counts.
 const selected=new Set(rackIds);
 const context=options.includeContext&&selected.size&&!connectionKey
  ?rackCableGroups(project,analysis,hallId,{detail:true,limit:65536}).groups.filter(g=>!selected.has(g.rackId)):[];
 const preview=physicalOverview?undefined:previewLocalCords(project,detail?context:view.groups);
 for(const group of [...view.groups,...context]){
  const overview=!detail||(!connectionKey&&!selected.has(group.rackId));
  const jacketKey=physicalJacketKey(group),jacket=jackets?.get(jacketKey);
  const visualGroup=visualGroups.get(jacketKey)??group;
  const kind=cableVisualKind(visualGroup.fabric,visualGroup.fabricKey,project.network.scaleOut.fabric);
  const color=visualGroup.jacket?.color??UNSPECIFIED_CABLE_JACKET;
  const key=JSON.stringify([physicalOverview?group.rackId:null,kind,color]);
  let bucket=buckets.get(key);
  if(!bucket){bucket={id:key,kind,color,...(physicalOverview?{rackId:group.rackId}:{}),lines:[],trunks:[],tubes:[],boots:[],leads:0,risers:0,bundledCords:0,jackets:0,sharedCages:0,managerOverflows:0,roofOverflows:0,serviceOverflows:0,roofPlannedCount:0,serviceArcCount:0,cords:0,localCords:0,reservedLocalCords:0,localRouteFailures:0,unresolvedLocalConnections:new Set(),unresolvedLocalCollectors:[],plannedFans:0,fanFailures:0,maximumServiceColumns:0,networkRoutes:0,networkRouteFailures:0,networkBandWidthM:0,portSpeedIssues:[]};buckets.set(key,bucket);}
  if(group.portGbps!==undefined&&group.linkGbps!==undefined&&group.linkGbps>group.portGbps)bucket.portSpeedIssues.push({port:group.port??group.label,linkGbps:group.linkGbps,portGbps:group.portGbps});
  const points=group.points.map(p=>new THREE.Vector3(p.x,p.z,-p.y));
  if(hall&&group.routing==='overhead'){
   const p=collectorPoint(group.points.at(-1)!,hall,project.trays,obstacles?.guides.get(group.rackId));
   points.at(-2)!.x=p.x;points.at(-2)!.z=-p.y;
   points.at(-1)!.set(p.x,p.z,-p.y);
  }
  const guides=group.leadGuides?.map(p=>new THREE.Vector3(p.x,p.z,-p.y));
  // Both ends of one unresolved local connection can land in different buckets, because each cage takes the colour of
  // its representative lead. Count the connection once, in the bucket of the first end reached, so the bucket counts add
  // up to the number of unresolved connections.
  if(jacket&&group.localConnectionKey&&jacket.localCord?.id!==JSON.stringify([group.rackId,group.localConnectionKey])&&!countedUnresolved.has(group.localConnectionKey)){countedUnresolved.add(group.localConnectionKey);bucket.unresolvedLocalConnections.add(group.localConnectionKey);}
  if(jacket&&!drawnJackets.has(jacket.key)){
   drawnJackets.add(jacket.key);
   bucket.jackets++;if(jacket.logicalAddresses.length>1)bucket.sharedCages++;if(!jacket.managerFits)bucket.managerOverflows++;if(!jacket.roofFits)bucket.roofOverflows++;if(jacket.serviceFits===false)bucket.serviceOverflows++;if(jacket.group.routing==='overhead'&&jacket.roofRoute?.fits)bucket.roofPlannedCount++;if(jacket.serviceArcHandleM)bucket.serviceArcCount++;
   if(jacket.unresolvedLocalCollector)bucket.unresolvedLocalCollectors.push({port:jacket.group.port??jacket.group.label,connectionKeys:[...jacket.localConnectionKeys!],reason:'shared-cage-breakout',handoff:'unbound-representative-route'});
   if(jacket.serviceRoute){bucket.networkRoutes++;if(jacket.serviceFits===false)bucket.networkRouteFailures++;bucket.networkBandWidthM=Math.max(bucket.networkBandWidthM,jacket.serviceRoute.bandWidthM);}
   if(jacket.fanFits!==undefined){bucket.plannedFans++;if(!jacket.fanFits)bucket.fanFailures++;}bucket.maximumServiceColumns=Math.max(bucket.maximumServiceColumns,jacket.serviceColumns??0);
   const cordKey=physicalCordKey(jacket);
   if(!drawnCords.has(cordKey)){
    drawnCords.add(cordKey);
    bucket.cords++;
    if(jacket.localCord){
     bucket.localCords++;
     if(jacket.localCord.routingProfile)bucket.reservedLocalCords++;
     if(jacket.localCord.clearanceFits===false)bucket.localRouteFailures++;
    }
    if(!options.connectedJackets?.has(jacket.key)){
     const unresolved=group.routing==='unrouted'&&!jacket.localCord;
     let path:THREE.CurvePath<THREE.Vector3>|undefined;
     if(!unresolved&&jacket.roofFits){
      if(obstacles&&group.routing==='overhead'&&!jacket.localCord){
       path=jacketCollector(jacket,points.at(-1)!,obstacles);
       if(path){collectorCount++;drops.push({rackId:group.rackId,path,radius:jacket.radiusM,count:1});}
      }else{
       const cord=physicalCordPath(jacket);
       if(!obstacles?.hit(cord,jacket.radiusM,group.rackId))path=cord;
      }
     }
     if(!path){
      if(!unresolved)unroutedCollectors++;
      path=new THREE.CurvePath<THREE.Vector3>();
      path.add(physicalJacketLead(jacket));
     }
     bucket.tubes.push(shade(cableTubeGeometry(path,jacket.radiusM,cableRadialSegments(!!options.detailed)),jacket));
    }
   }
  }
  if(overview){
   const local=preview?.get(jacketKey);
   const fanKey=JSON.stringify([group.rackId,group.socketPoint,points[0].toArray(),key]),newFan=!fans.has(fanKey);
   if(newFan){
    fans.add(fanKey);
    if(physicalOverview){bucket.leads++;}
    else if(local?.localCord?.segments){
     // Draw each half from its socket to the common midpoint.
     const lead=physicalJacketLead(local) as THREE.CurvePath<THREE.Vector3>;
     for(const curve of lead.curves)sample(curve,4,bucket.lines);
    }else sample(rackPatchLead(points,guides),24,bucket.lines);
    if(options.includePortHardware!==false)connectorLines.push([group.socketPoint.x,group.socketPoint.z,-group.socketPoint.y],points[0].toArray() as Point);
   }
   const tail=points.slice(3);
   if(group.routing==='local'){
    if(!physicalOverview&&!local?.localCord?.segments)sample(roundedPath(tail,.14),8,bucket.trunks);
   }else if(group.routing==='overhead'){
    if(!bundledFans.has(fanKey)){bundledFans.add(fanKey);bucket.bundledCords++;}
    const stemKey=JSON.stringify([group.rackId,key,group.managerChannelId]);
    const sections:{id:string;points:THREE.Vector3[];stemKey?:string}[]=group.managerChannelId&&tail.length>2?[{id:group.managerChannelId,points:tail.slice(0,2).map(p=>p.clone())},{id:JSON.stringify(tail.slice(1).map(p=>p.toArray())),points:tail.slice(1).map(p=>p.clone()),stemKey}]:[{id:group.managerChannelId??JSON.stringify(tail.map((p,i)=>i===0?[p.x,p.z]:p.toArray())),points:tail}];
    for(const section of sections){
     const riserKey=JSON.stringify([group.rackId,key,section.id]),prior=risers.get(riserKey);
     if(!prior)risers.set(riserKey,{rackId:group.rackId,bucket,points:section.points,radiusSquared:group.termination.radiusM**2,fans:new Set([fanKey]),entryHeights:[tail[0].y],rotationDeg:group.rotationDeg,highestEntry:tail[0].y,roofY:tail[1].y,stemKey:section.stemKey});
     else{
      prior.points[0].y=Math.min(prior.points[0].y,section.points[0].y);
      prior.highestEntry=Math.max(prior.highestEntry,tail[0].y);
      if(!prior.fans.has(fanKey)){prior.entryHeights.push(tail[0].y);prior.radiusSquared+=group.termination.radiusM**2;prior.fans.add(fanKey);}
     }
    }
   }
  }
  if((!overview||physicalOverview)&&options.includePortHardware!==false){
   const plugKey=JSON.stringify([group.rackId,group.socketPoint,group.termination.form]);
   if(!plugged.has(plugKey)){plugged.add(plugKey);const plug=cablePlugGeometry(group);sockets.push(...plug.dark);collars.push(...plug.metal);optics.push(...plug.optic);copper.push(...plug.copper);contacts.push(...plug.contact);bucket.boots.push(...plug.boot);}
  }
 }
 // Stop a shared vertical bundle below its roof bend. Every branch starts vertically
 // at that same point, instead of attaching a horizontal tube at a square elbow.
 for(const branch of risers.values())if(branch.stemKey){
  const stem=risers.get(branch.stemKey)!;
  const join=stem.points[1].clone();join.y=Math.min(stem.roofY,Math.max(stem.roofY-.25,stem.highestEntry+.005));
  stem.points[1].copy(join);branch.points.unshift(join.clone());
 }
 // Carry the tray's sampled jackets down to the roof bend in the detailed
 // view. Cap the sample per branch and check its full width before drawing.
 const branches=[...risers.values()].filter(r=>r.stemKey);
 const strandLimit=traySampleLimit(branches.map(r=>r.fans.size),1800);
 // When every sampled branch carries its jackets down the manager,
 // suppress the old single-line stem. Keep it for simplified views or
 // where a wide sample could not be routed through the available space.
 const sampledStems=new Set<string>(),lineStems=new Set<string>();
 for(const [id,{rackId,bucket,points,stemKey,radiusSquared,fans,entryHeights,rotationDeg}] of
   [...risers].sort(([,a],[,b])=>Number(!!b.stemKey)-Number(!!a.stemKey))){
  if(physicalOverview){bucket.risers++;continue;}
  if(sampledStems.has(id)&&!lineStems.has(id))continue;
  const radius=Math.sqrt(radiusSquared/fans.size);
  let count=options.detailed&&stemKey?Math.min(strandLimit,fans.size):0;
  const direct=roundedPath(points,.14);
  if(!direct.curves.length)continue;
  let curve:THREE.CurvePath<THREE.Vector3>|undefined;
  while(!curve){
   const envelope=count?trayBundleEnvelope(radius,count):.003;
   if(stemKey&&points.length===4&&obstacles){
    curve=trayForkArm(points[0],points[3],rackId,envelope,obstacles,count?rackEntryLayout(radius,count).halfDepth:0);
    if(curve)break;
   }
   if(!obstacles?.hit(direct,envelope,rackId))curve=direct;
   else if(points.length>2)curve=roofBypass(points[0],points.at(-1)!,rackId,envelope,obstacles);
   if(!count||curve)break;
   count=Math.floor(count/2);
  }
  if(stemKey&&!count)lineStems.add(stemKey);
  if(!curve){unroutedCollectors++;continue;}
  if(count&&stemKey){
   sampledStems.add(stemKey);
   drops.push({rackId,path:curve,radius:trayBundleEnvelope(radius,count),count});
   const g=trayJacketSampleGeometry(curve,radius,fans.size,true,count,8,{
    heights:entryHeights.sort((a,b)=>a-b),rotationDeg,
   });
   g.setAttribute('color',new THREE.Uint8BufferAttribute(new Uint8Array(g.attributes.position.count*3).fill(255),3,true));
   bucket.tubes.push(g);
  }else for(const segment of curve.curves)sample(segment,segment instanceof THREE.LineCurve3?1:12,bucket.trunks);
 }
 const merge=(parts:THREE.BufferGeometry[])=>{if(!parts.length)return null;const g=mergeGeometries(parts,false);parts.forEach(p=>p.dispose());return g;};
 const supports=jackets?rackCableSupportGeometry(project,[...jackets.values()]):undefined;
 const ties=obstacles?trayDropTies(drops,obstacles):[];
 return {...view,dropTies:merge(ties),dropTieCount:ties.length,collectorCount,unroutedCollectors,physicalOverview,supports,buckets:[...buckets.values()].map(bucket=>({id:bucket.id,kind:bucket.kind,color:bucket.color,rackId:bucket.rackId,lines:bucket.lines,trunks:bucket.trunks,tubes:merge(bucket.tubes),boots:merge(bucket.boots),
  ...(physicalOverview?{physical:{schema:'aidc.patch-cable-geometry/3',geometryModel:RACK_CABLE_GEOMETRY_MODEL,rackId:bucket.rackId,role:bucket.kind,representation:'per-cage-leads;joined-local-cords;cabinet-collectors',managerRouting:'internal-side-channel',serviceRouting:bucket.networkRoutes?'source-row-grid;elliptic-fans':'inner-return+outer-riser;row-separated-exits',serviceFan:bucket.networkRoutes?'elliptic-source-grid':bucket.plannedFans?'capsule-reserved-fillets':bucket.serviceArcCount?'row-preserving-cubic':'filleted-polyline+joined-local-cords',serviceArcCount:bucket.serviceArcCount,networkRouteCount:bucket.networkRoutes,networkRouteFailures:bucket.networkRouteFailures,plannedFanCount:bucket.plannedFans,fanReservationFailures:bucket.fanFailures,maximumServiceColumns:bucket.maximumServiceColumns,serviceOverflows:bucket.serviceOverflows,leadCount:bucket.leads,jacketCount:bucket.jackets,cordCount:bucket.cords,localCordCount:bucket.localCords,reservedLocalCordCount:bucket.reservedLocalCords,localRouteFailures:bucket.localRouteFailures,unresolvedLocalConnectionCount:bucket.unresolvedLocalConnections.size,unresolvedLocalCollectorCount:bucket.unresolvedLocalCollectors.length,unresolvedLocalCollectors:bucket.unresolvedLocalCollectors,portSpeedIssues:bucket.portSpeedIssues,sharedCageCount:bucket.sharedCages,managerOverflows:bucket.managerOverflows,roofOverflows:bucket.roofOverflows,roofPlannedCount:bucket.roofPlannedCount,roofRouting:bucket.networkRoutes?'concentric-side-grid':'capsule-reserved-bends+service-face-collectors',collectorHandoff:'unbound-representative-route',riserCount:bucket.risers,routeSectionCount:bucket.risers,bundledCordCount:bucket.bundledCords,managerPacking:bucket.networkRoutes?'source-row-grid':bucket.plannedFans?'bounded-shelves;one-or-two-columns':'metric-shelves+isotonic-service-heights',managerWidthM:bucket.networkBandWidthM||.0145,anchorPacking:'metric-face-bays+source-bands',diameterBasis:'termination-jacket-radius',upstreamRepresentation:'representative-tray-trunks;breakout-map-unverified'}}:{})})),connectorLines,fanCount:fans.size,riserCount:risers.size,sockets:merge(sockets),collars:merge(collars),optics:merge(optics),copper:merge(copper),contacts:merge(contacts),jackets};
}
