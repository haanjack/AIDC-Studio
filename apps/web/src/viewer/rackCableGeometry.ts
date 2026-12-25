import * as THREE from 'three';
import {mergeGeometries} from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {cduLocalPorts,resolveCatalog,cableJacket,cableViewRuns,buildHallPrims,rackCableGroups,UNSPECIFIED_CABLE_JACKET,type HallPrims,type Project,type ProjectAnalysis,type RackCableGroup} from '@aidc/core';
import {cableVisualKind,type CableVisualKind} from './cableAppearance.ts';
import {physicalCordKey,physicalCordPath,physicalJacketLead,rackPatchLead,roundedPath,cableTubeGeometry,cableRadialSegments} from './cableGeometry.ts';
import {collectorPoint,jacketCollector,roofBypass,trayForkArm} from './cableCollector.ts';
import {CableObstacles} from './cableObstacles.ts';
import {markerLead,managerTransitions,dressGuide,guideSlots,managementPath,type ManagerEnd} from './trayHandoff.ts';
import {trayCableRoutePaths,type TrayPlan} from './trayCableRouting.ts';
import {cablePlugGeometry} from './cablePlugGeometry.ts';
import {previewLocalCords,physicalRackJackets,physicalJacketKey,RACK_CABLE_GEOMETRY_MODEL} from './physicalRackJackets.ts';
import {rackJacketShading} from './rackJacketShading.ts';
import {trayDropTies,type TrayDrop} from './rackBundleTies.ts';
import {rackCableSupportGeometry} from './rackCableSupports.ts';

type Point = [number,number,number];
// The termination belongs to the jacket itself. Reuse its last ring for
// the cap so a separate solid fitting never occupies the reserved lane.
function capLocalLead(geometry:THREE.BufferGeometry,radials:number,height:number){
 const {position,color}=geometry.attributes;
 for(let i=position.count-1;i>=0&&position.getY(i)>=height;i--)color.setXYZ(i,.08,.08,.08);
 const first=position.count-radials-1,indices=Array.from(geometry.index!.array);
 for(let i=1;i<radials-1;i++)indices.push(first,first+i+1,first+i);
 geometry.setIndex(indices);
}

type Bucket = {id:string;kind:CableVisualKind;color:string;rackId?:string;lines:Point[];trunks:Point[];tubes:THREE.BufferGeometry[];boots:THREE.BufferGeometry[];leads:number;risers:number;bundledCords:number;jackets:number;sharedCages:number;managerOverflows:number;roofOverflows:number;serviceOverflows:number;roofPlannedCount:number;serviceArcCount:number;cords:number;localCords:number;reservedLocalCords:number;localRouteFailures:number;unresolvedLocalConnections:Set<string>;unresolvedLocalCollectors:{port:string;connectionKeys:string[];reason:string;handoff:string}[];plannedFans:number;fanFailures:number;maximumServiceColumns:number;networkRoutes:number;networkRouteFailures:number;networkBandWidthM:number;portSpeedIssues:{port:string;linkGbps:number;portGbps:number}[]};
/** Each visible cage retains its source/radius. A resolved local pair shares one
 * continuous cord; other jackets run to cabinet collectors. Tray trunks remain
 * representative, with no asserted physical breakout map. */
export function buildRackCableGeometry(project:Project,analysis:ProjectAnalysis,hallId:string,rackIds:string[],connectionKey?:string,options:{trayPlan?:TrayPlan;scene?:HallPrims|null;includeContext?:boolean;includePortHardware?:boolean;physicalOverview?:boolean;detailed?:boolean;connectedJackets?:ReadonlySet<string>}={}){
 const detail=!!connectionKey||rackIds.length>0,physicalOverview=!!options.physicalOverview&&!detail;
 const view=rackCableGroups(project,analysis,hallId,{connectionKey,rackIds,detail:true,limit:detail?Infinity:65536});
 const packingView=detail&&view.groups.length?rackCableGroups(project,analysis,hallId,{rackIds:[...new Set(view.groups.map(g=>g.rackId))],detail:true,limit:Infinity}):view;
 const jackets=detail||physicalOverview?physicalRackJackets(project,packingView.groups):undefined;
 const supports=jackets?rackCableSupportGeometry(project,[...jackets.values()]):undefined;
 const shade=rackJacketShading(jackets?.values()??[]);
 const hall=project.halls.find(h=>h.id===hallId);
 const scene=options.scene??(hall?buildHallPrims(project,analysis,{hallId,detail:'pod'}):undefined);
 const obstacles=hall?new CableObstacles(hall,project.equipment,scene?.pipes,scene?.prims):undefined;
 const drops:TrayDrop[]=[];
 const managerEnds=new Map<string,ManagerEnd[]>();
 const plan=hall&&(options.detailed||physicalOverview||detail)&&!options.connectedJackets
  ?options.trayPlan??trayCableRoutePaths(hall,project.equipment,cableViewRuns(project,analysis,'all',connectionKey).filter(r=>r.fromId!==r.toId),
    project.trays,{allEquipment:project.equipment,trunkSleeves:analysis.network.penetrations,containments:project.containments},scene?.pipes,scene?.prims,connectionKey?undefined:rackCableGroups(project,analysis,hallId,{detail:true,portsOnly:true,limit:65536}).groups,project.cablePlanning?.diameterMmByType):undefined;
 const slots=plan?guideSlots(plan):undefined;
 const levels=slots&&jackets&&obstacles&&!connectionKey?managerTransitions(jackets.values(),slots,obstacles):undefined;
 const wraps:THREE.BufferGeometry[]=[];
 const overviewManagers=new Map<string,Map<string,{point:THREE.Vector3;bucket:Bucket}>>();
 const frontend=new Set(project.equipment.filter(e=>e.networkRole==='frontend'||e.networkRole==='mixed').map(e=>e.id));
 const lineEnds=new Map<string,typeof view.groups[number]['points'][number]>();
 if(!slots&&options.trayPlan)for(const c of options.trayPlan.paths){
  if(c.blocked)continue;
  for(const run of c.sourceRunIds??[c.runId]){
   if(c.startId)lineEnds.set(JSON.stringify([c.startId,run]),c.points[0]);
   if(c.endId)lineEnds.set(JSON.stringify([c.endId,run]),c.points.at(-1)!);
  }
 }
 const plannedLocal=new Set<string>();
 let plannedPatches=0;
 const collect=(group:RackCableGroup,point:THREE.Vector3,bucket:Bucket)=>{
  const list=managerEnds.get(group.rackId)??[];
  const p=group.points[3];
  list.push({group,manager:new THREE.Vector3(p.x,p.z,-p.y),point,radials:cableRadialSegments(!!options.detailed&&(physicalOverview||!!connectionKey||rackIds.includes(group.rackId))),tubes:bucket.tubes});managerEnds.set(group.rackId,list);
 };
 let collectorCount=0,unroutedCollectors=0;
 const visualGroups=new Map<string,RackCableGroup>();
 for(const group of packingView.groups){
  const key=physicalJacketKey(group);
  if(!visualGroups.has(key))visualGroups.set(key,group);
 }
 const buckets=new Map<string,Bucket>(),sockets:THREE.BufferGeometry[]=[],collars:THREE.BufferGeometry[]=[],optics:THREE.BufferGeometry[]=[],copper:THREE.BufferGeometry[]=[],contacts:THREE.BufferGeometry[]=[];
 const getBucket=(rackId:string,kind:CableVisualKind,color:string)=>{
  const key=JSON.stringify([physicalOverview?rackId:null,kind,color]);
  let bucket=buckets.get(key);
  if(!bucket){bucket={id:key,kind,color,...(physicalOverview?{rackId:rackId}:{}),lines:[],trunks:[],tubes:[],boots:[],leads:0,risers:0,bundledCords:0,jackets:0,sharedCages:0,managerOverflows:0,roofOverflows:0,serviceOverflows:0,roofPlannedCount:0,serviceArcCount:0,cords:0,localCords:0,reservedLocalCords:0,localRouteFailures:0,unresolvedLocalConnections:new Set(),unresolvedLocalCollectors:[],plannedFans:0,fanFailures:0,maximumServiceColumns:0,networkRoutes:0,networkRouteFailures:0,networkBandWidthM:0,portSpeedIssues:[]};buckets.set(key,bucket);}
  return bucket;
 };
 const plugged=new Set<string>(),fans=new Set<string>(),bundledFans=new Set<string>(),countedUnresolved=new Set<string>(),connectorLines:Point[]=[];
 const drawnJackets=new Set<string>(),drawnCords=new Set<string>();
 const risers=new Map<string,{rackId:string;bucket:Bucket;points:THREE.Vector3[];highestEntry:number;roofY:number;stemKey?:string}>();
 const sample=(curve:THREE.Curve<THREE.Vector3>,steps:number,out:Point[])=>{const p=curve.getPoints(steps);for(let i=1;i<p.length;i++)out.push(p[i-1].toArray() as Point,p[i].toArray() as Point);};
 // Keep the other cabinets connected to their visible trunks while inspecting
 // a rack. Do not add neighbours to the selection or to the port counts.
 const selected=new Set(rackIds);
 const surroundings=options.includeContext&&selected.size&&!connectionKey
  ?rackCableGroups(project,analysis,hallId,{detail:true,limit:65536}):undefined;
 const context=surroundings?.groups.filter(g=>!selected.has(g.rackId))??[];
 const preview=physicalOverview?undefined:previewLocalCords(project,detail?context:view.groups);
 for(const group of [...view.groups,...context]){
  const overview=!detail||(!connectionKey&&!selected.has(group.rackId));
  const jacketKey=physicalJacketKey(group),jacket=jackets?.get(jacketKey);
  const visualGroup=visualGroups.get(jacketKey)??group;
  const kind=cableVisualKind(visualGroup.fabric,visualGroup.fabricKey,project.network.scaleOut.fabric);
  const color=visualGroup.jacket?.color??UNSPECIFIED_CABLE_JACKET;
  const bucket=getBucket(group.rackId,kind,color),key=bucket.id;
  if(group.portGbps!==undefined&&group.linkGbps!==undefined&&group.linkGbps>group.portGbps)bucket.portSpeedIssues.push({port:group.port??group.label,linkGbps:group.linkGbps,portGbps:group.portGbps});
  const points=group.points.map(p=>new THREE.Vector3(p.x,p.z,-p.y));
  if(hall&&group.routing==='overhead'){
   const p=lineEnds.get(JSON.stringify([group.rackId,group.runId]))??collectorPoint(group.points.at(-1)!,hall,project.trays,obstacles?.guides.get(group.rackId));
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
     const localStop=supports?.localStops.get(jacket.key);
     if(localStop!==undefined){
      path=new THREE.CurvePath<THREE.Vector3>();
      path.add(physicalJacketLead(jacket));
      const p=path.getPoint(1);
      path.add(new THREE.LineCurve3(p,p.clone().setY(localStop+.014)));
     }else if(obstacles&&group.plannedPeer){
      const lead=physicalJacketLead(jacket),extension=managementPath(lead.getPoint(1),group,obstacles);
      if(extension){
       path=new THREE.CurvePath<THREE.Vector3>();path.add(lead);path.add(extension);plannedPatches++;plannedLocal.add(group.localConnectionKey!);
      }
     }else if(slots&&group.routing==='overhead'&&!jacket.localCord){
      path=new THREE.CurvePath<THREE.Vector3>();path.add(physicalJacketLead(jacket));
      const y=levels?.get(group.rackId),p=path.getPoint(1);
      if(y!==undefined)path.add(new THREE.LineCurve3(p,p.clone().setY(y)));
      collect(group,p,bucket);
     }else if(!unresolved&&jacket.roofFits){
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
     const radials=cableRadialSegments(!!options.detailed);
     const geometry=shade(cableTubeGeometry(path,jacket.radiusM,radials),jacket);
     if(localStop!==undefined)capLocalLead(geometry,radials,localStop);
     bucket.tubes.push(geometry);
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
    }else{
     const lead=rackPatchLead(points,guides);
     sample(lead,24,bucket.lines);
     if(group.plannedPeer&&obstacles){
      const extension=managementPath(lead.getPoint(1),group,obstacles);
      if(extension){sample(extension,48,bucket.lines);plannedPatches++;plannedLocal.add(group.localConnectionKey!);}
     }else if(slots&&group.routing==='overhead'){
      const point=lead.getPoint(1);
      collect(group,point,bucket);
      if(frontend.has(group.rackId)&&!connectionKey){
       // The overview has a common vertical line for each side channel.
       // Only extend the lowest lead, not every patch over the same line.
       const stems=overviewManagers.get(group.rackId)??new Map();
       const id=JSON.stringify([point.x,point.z]);
       if((stems.get(id)?.point.y??Infinity)>point.y)stems.set(id,{point,bucket});
       overviewManagers.set(group.rackId,stems);
      }
     }
    }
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
     if(!prior)risers.set(riserKey,{rackId:group.rackId,bucket,points:section.points,highestEntry:tail[0].y,roofY:tail[1].y,stemKey:section.stemKey});
     else{
      prior.points[0].y=Math.min(prior.points[0].y,section.points[0].y);
      prior.highestEntry=Math.max(prior.highestEntry,tail[0].y);
     }
    }
   }
  }
  if((!overview||physicalOverview)&&options.includePortHardware!==false){
   const plugKey=JSON.stringify([group.rackId,group.socketPoint,group.termination.form]);
   if(!plugged.has(plugKey)){plugged.add(plugKey);const plug=cablePlugGeometry(group);sockets.push(...plug.dark);collars.push(...plug.metal);optics.push(...plug.optic);copper.push(...plug.copper);contacts.push(...plug.contact);bucket.boots.push(...plug.boot);}
  }
 }
 const markerRuns=(surroundings??view).markerRuns;
 if(slots&&obstacles&&markerRuns.length){
  const catalog=resolveCatalog(project),equipment=new Map(project.equipment.map(e=>[e.id,e]));
  for(const {marker,runId,fabric,fabricKey,cableTypeId} of markerRuns){
   const rackId=marker.equipmentId,rack=equipment.get(rackId);
   const slot=slots.get(rackId)?.find(s=>s.runIds.includes(runId));
   const item=rack&&catalog.items.get(rack.catalogId);
   if(!slot||!rack||!item){unroutedCollectors++;continue;}
   const deck=item.cdu?.pipeConnections?(rack.elevation??0)+Math.max(...cduLocalPorts(item.dims,item.cdu.pipeConnections).map(p=>p.tip.z)):undefined;
   const trace=markerLead(marker.position,rack.rotationDeg,item.dims.w,item.dims.d,rack.position,rackId,slot,obstacles,deck);
   if(!trace){unroutedCollectors++;continue;}
   const kind=cableVisualKind(fabric,fabricKey,project.network.scaleOut.fabric);
   const bucket=getBucket(rackId,kind,cableJacket(catalog.cables.get(cableTypeId)).color);
   const geometry=cableTubeGeometry(trace.lead,slot.radius,8);
   geometry.setAttribute('color',new THREE.Uint8BufferAttribute(new Uint8Array(geometry.attributes.position.count*3).fill(255),3,true));
   bucket.tubes.push(geometry);
   if(trace.manager){
    const list=managerEnds.get(rackId)??[];
    list.push({group:{fabricKey,runId,rotationDeg:rack.rotationDeg},manager:trace.manager,point:trace.manager,tubes:bucket.tubes,radials:8});
    managerEnds.set(rackId,list);
   }
   plannedPatches++;
  }
 }
 if(slots&&obstacles)for(const [rackId,ends] of managerEnds){
  const targets=slots.get(rackId)??[];
  let level=levels?.get(rackId);
  const stems=overviewManagers.get(rackId),roof=obstacles.roofSkins.get(rackId);
  if(stems&&roof!==undefined&&targets.length>stems.size){
   const y=Math.max(roof-.165,...ends.map(e=>e.point.y+.024));
   if(y+.075<roof){
    level=y;
    for(const {point,bucket} of stems.values())sample(new THREE.LineCurve3(point,point.clone().setY(y)),1,bucket.trunks);
   }
  }
  const failures=dressGuide(rackId,ends,targets,obstacles,drops,level===undefined?undefined:{level,wraps});
  unroutedCollectors+=failures;collectorCount+=Math.max(0,targets.length-failures);
 }
 // Stop a shared vertical bundle below its roof bend. Every branch starts vertically
 // at that same point, instead of attaching a horizontal tube at a square elbow.
 for(const branch of risers.values())if(branch.stemKey){
  const stem=risers.get(branch.stemKey)!;
  const join=stem.points[1].clone();join.y=Math.min(stem.roofY,Math.max(stem.roofY-.25,stem.highestEntry+.005));
  stem.points[1].copy(join);branch.points.unshift(join.clone());
 }
 // The low-detail overview uses the same guide centres but one line
 // per branch. Individual strands were already drawn by dressGuide.
 for(const {rackId,bucket,points,stemKey} of risers.values()){
  if(physicalOverview){bucket.risers++;continue;}
  if(slots)continue;
  let curve=stemKey&&points.length===4&&obstacles?trayForkArm(points[0],points[3],rackId,.003,obstacles):undefined;
  if(!curve){
   const direct=roundedPath(points,.14);
   if(!direct.curves.length)continue;
   if(!obstacles?.hit(direct,.003,rackId))curve=direct;
   else if(points.length>2)curve=roofBypass(points[0],points.at(-1)!,rackId,.003,obstacles);
  }
  if(!curve){unroutedCollectors++;continue;}
  for(const segment of curve.curves)sample(segment,segment instanceof THREE.LineCurve3?1:12,bucket.trunks);
 }
 const merge=(parts:THREE.BufferGeometry[])=>{if(!parts.length)return null;const g=mergeGeometries(parts,false);parts.forEach(p=>p.dispose());return g;};
 const ties=obstacles?trayDropTies(drops,obstacles):[];
 return {...view,markers:surroundings?.markers??view.markers,plannedPatches,plannedLocal,dropTies:merge(ties),managerWraps:merge(wraps),managerWrapCount:wraps.length,dropTieCount:ties.length,collectorCount,unroutedCollectors,physicalOverview,supports,buckets:[...buckets.values()].map(bucket=>({id:bucket.id,kind:bucket.kind,color:bucket.color,rackId:bucket.rackId,lines:bucket.lines,trunks:bucket.trunks,tubes:merge(bucket.tubes),boots:merge(bucket.boots),
  ...(physicalOverview?{physical:{schema:'aidc.patch-cable-geometry/3',geometryModel:RACK_CABLE_GEOMETRY_MODEL,rackId:bucket.rackId,role:bucket.kind,representation:'per-cage-leads;joined-local-cords;cabinet-collectors',managerRouting:'internal-side-channel',serviceRouting:bucket.networkRoutes?'source-row-grid;elliptic-fans':'inner-return+outer-riser;row-separated-exits',serviceFan:bucket.networkRoutes?'elliptic-source-grid':bucket.plannedFans?'capsule-reserved-fillets':bucket.serviceArcCount?'row-preserving-cubic':'filleted-polyline+joined-local-cords',serviceArcCount:bucket.serviceArcCount,networkRouteCount:bucket.networkRoutes,networkRouteFailures:bucket.networkRouteFailures,plannedFanCount:bucket.plannedFans,fanReservationFailures:bucket.fanFailures,maximumServiceColumns:bucket.maximumServiceColumns,serviceOverflows:bucket.serviceOverflows,leadCount:bucket.leads,jacketCount:bucket.jackets,cordCount:bucket.cords,localCordCount:bucket.localCords,reservedLocalCordCount:bucket.reservedLocalCords,localRouteFailures:bucket.localRouteFailures,unresolvedLocalConnectionCount:bucket.unresolvedLocalConnections.size,unresolvedLocalCollectorCount:bucket.unresolvedLocalCollectors.length,unresolvedLocalCollectors:bucket.unresolvedLocalCollectors,portSpeedIssues:bucket.portSpeedIssues,sharedCageCount:bucket.sharedCages,managerOverflows:bucket.managerOverflows,roofOverflows:bucket.roofOverflows,roofPlannedCount:bucket.roofPlannedCount,roofRouting:bucket.networkRoutes?'concentric-side-grid':'capsule-reserved-bends+service-face-collectors',collectorHandoff:'unbound-representative-route',riserCount:bucket.risers,routeSectionCount:bucket.risers,bundledCordCount:bucket.bundledCords,managerPacking:bucket.networkRoutes?'source-row-grid':bucket.plannedFans?'bounded-shelves;one-or-two-columns':'metric-shelves+isotonic-service-heights',managerWidthM:bucket.networkBandWidthM||.0145,anchorPacking:'metric-face-bays+source-bands',diameterBasis:'termination-jacket-radius',upstreamRepresentation:'representative-tray-trunks;breakout-map-unverified'}}:{})})),connectorLines,fanCount:fans.size,riserCount:risers.size,sockets:merge(sockets),collars:merge(collars),optics:merge(optics),copper:merge(copper),contacts:merge(contacts),jackets};
}
