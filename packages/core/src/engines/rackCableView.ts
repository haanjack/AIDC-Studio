import type {CableEndpoint,CablePlanRow,CatalogItem,EquipmentInstance,Project,ProjectAnalysis,Vec3} from '../model/types.ts';
import {cablePhysicalEvidence,portPositionMarker} from './cablePhysicalEvidence.ts';
import {cableEndpointKey} from './cabling.ts';
import {equipmentPoint} from '../model/cablePhysicalMap.ts';
import {cableJacket} from '../model/cableColors.ts';
import {resolveCatalog,withCatalog} from '../catalog/registry.ts';
import {findCatalogItem} from '../catalog/catalog.ts';
import {rackSlotMap,slotMapNodeU,managementPortU} from '../layout/rackContents.ts';
import {rackDeviceLayout} from '../layout/rackDevices.ts';
import {rackDevicePortPanel,portAddressName,cableTermination,type RackDevice,type DeviceFacePort} from '../layout/rackPortPanel.ts';
import {rackDeviceSocket} from '../layout/serverChassis.ts';
import {frontVector} from '../model/geometry.ts';
import {cableRunPaths} from '../layout/geometry3d.ts';
import {cableViewRows} from './cableView.ts';
/** Join the rack patch leads to the existing route's vertical riser above the cabinet.
 * Trim only the first/last riser, preserving the tray route and its obstacle detours.
 * Both scene layers consume this function so a patch never dips down to the cabinet roof and doubles back.
 */
export function rackCableRoutePaths(...args:Parameters<typeof cableRunPaths>){
 const geometry=cableRunPaths(...args),[hall,items,runs]=args,equipment=new Map((args[4]?.allEquipment??items).map(e=>[e.id,e])),byRun=new Map(runs.map(r=>[r.id,r]));
 const trim=(point:Vec3,next:Vec3,rackId:string)=>{
  const rack=equipment.get(rackId);if(!rack||!findCatalogItem(rack.catalogId)?.category.endsWith('-rack'))return point;
  const length=Math.hypot(next.x-point.x,next.y-point.y,next.z-point.z);if(length<1e-6)return point;
  let t=Math.min(.4,.28/length);
  if(next.z>point.z+1e-6){
   // Keep the vertical riser handoff below the roof-routing safe band (trayHeight - 0.09) with margin for multi-layer roof bends.
   const maxZ=Math.max(point.z+.02,hall.trayHeight-.2);
   if(point.z+(next.z-point.z)*t>maxZ)t=Math.max(0,Math.min(t,(maxZ-point.z)/(next.z-point.z)));
  }
  return {x:point.x+(next.x-point.x)*t,y:point.y+(next.y-point.y)*t,z:point.z+(next.z-point.z)*t};
 };
 return {...geometry,paths:geometry.paths.map(path=>{
  const run=byRun.get(path.runId);if(!run||path.points.length<2)return path;
  const points=path.points.map(p=>({...p})),fromLocal=equipment.get(run.fromId)?.hallId===hall.id,toLocal=equipment.get(run.toId)?.hallId===hall.id;
  points[0]=trim(points[0],points[1],fromLocal?run.fromId:run.toId);
  if(fromLocal&&toLocal)points[points.length-1]=trim(points.at(-1)!,points.at(-2)!,run.toId);
  return {...path,points};
 })};
}
/** Resolve explicit U positions and node addresses against the installed slots. */
export function rackEndpointUnit(map:ReturnType<typeof rackSlotMap>,port:string){
 if(port.startsWith('MGMT'))return managementPortU(map,port);
 const direct=/^U(\d+):/.exec(port),node=/(?:^|:)N(\d+):/.exec(port);
 const nodeUnit=node?slotMapNodeU(map,Number(node[1])-1):undefined;
 if(!direct)return nodeUnit;
 const unit=Number(direct[1]);
 return node&&nodeUnit!==unit?undefined:unit;
}

/** Cache rack maps during a view build; thousands of ports share the same device stack. */
function rackCableResolver(project:Project,analysis:ProjectAnalysis,evidence?: ReturnType<typeof cablePhysicalEvidence>){
 const catalog=resolveCatalog(project),equipment=new Map(project.equipment.map(e=>[e.id,e])),loads=new Map(analysis.network.rackLoads?.map(l=>[l.rackId,l]));
 const maps=new Map<string,ReturnType<typeof rackSlotMap>|undefined>();
 const layouts=new Map<string,ReturnType<typeof rackDeviceLayout>>();
 const panels=new Map<string,ReturnType<typeof rackDevicePortPanel>>();
 return (endpoint:CableEndpoint,index:number)=>{
  const rack=equipment.get(endpoint.equipmentId),item=rack?catalog.items.get(rack.catalogId):undefined,load=loads.get(endpoint.equipmentId);
  if(!maps.has(endpoint.equipmentId))maps.set(endpoint.equipmentId,item&&item.category.endsWith('-rack')?rackSlotMap(item,load?.switches,id=>catalog.items.get(id),{ruCapacity:load?.ruCapacity}):undefined);
  const map=maps.get(endpoint.equipmentId),u=map?rackEndpointUnit(map,endpoint.port):undefined;
  const slot=u&&map?map.slots.find(s=>s.uStart<=u&&s.uEnd>=u&&!['blank','reserved'].includes(s.category)):undefined;
  if(rack&&item&&map&&!layouts.has(rack.id))layouts.set(rack.id,rackDeviceLayout(item,map,id=>catalog.items.get(id),rack.id));
  const device=slot?layouts.get(endpoint.equipmentId)?.devices.find(d=>d.slot===slot):undefined;
  const panelKey=JSON.stringify([endpoint.equipmentId,slot?.uStart]);
  if(device&&item&&!panels.has(panelKey))panels.set(panelKey,rackDevicePortPanel(item,device,id=>catalog.items.get(id)));
  const panel=panels.get(panelKey);
  let point:Vec3|undefined,entry:Vec3|undefined;
  if(rack&&item&&map&&slot&&device){
   const bank=panel?.ports.find(p=>p.name===portAddressName(endpoint.port)),distance=device.frontM-(bank?.face==='rear'?device.depthM+.001:-.001);
   const front=frontVector(rack.rotationDeg),x=rack.position.x+front.x*distance,y=rack.position.y+front.y*distance,base=rack.elevation??0;
   point={x,y,z:base+device.centerM};
   entry={x,y,z:base+item.dims.h+.12};
  }
  const marker=rack&&item?portPositionMarker(endpoint,rack,item,evidence):undefined;
  const binding=evidence?.mapped.breakouts.get(cableEndpointKey(endpoint));
  if(marker?.status==='management-planning'&&rack&&device&&slot?.category==='mgmt-server'){
   const bank=panel?.ports.find(p=>p.name===endpoint.port);
   if(bank)marker.position=equipmentPoint(rack,rackDeviceSocket(device,bank));
  }
  return {side:index===0?'A':'B',endpoint,rack,map,u,slot,device,panel,point,entry,marker,binding};
 };
}
/** Rack-unit positions are design data. Connector face coordinates are schematic, not manufacturer CAD. */
export function rackCableEnds(project:Project,analysis:ProjectAnalysis,row:CablePlanRow){
 const resolve=rackCableResolver(project,analysis,project.cablePhysicalMap ? cablePhysicalEvidence(project,analysis) : undefined);return [resolve(row.fromEndpoint,0),resolve(row.toEndpoint,1)];
}
export interface RackCableGroup {jacket?:ReturnType<typeof cableJacket>;rackId:string;uStart:number;uEnd:number;label:string;ports:number;points:Vec3[];leadGuides?:Vec3[];managerChannelId?:string;managerFits?:boolean;fabricKey:string;fabric:string;port?:string;portGbps?:number;linkGbps?:number;deviceEnvelope?:{centerZ:number;heightM:number};connectedToRoute:boolean;rotationDeg:number;routing:'local'|'overhead'|'unrouted';socketPoint:Vec3;termination:ReturnType<typeof cableTermination>&{sideExitM?:number};localConnectionKey?:string;runId?:string;plannedPeer?:ReturnType<typeof portPositionMarker>}
/** Generic moulded elbow for rear management ports without room for the
 * straight boot and bend. The side offset is signed in the connector frame
 * with an equal downward offset (45 degrees below horizontal).
 * Leave impossible fits unresolved when even the elbow cannot clear. */
export function rearManagementPlug(plug:RackCableGroup['termination'],item:CatalogItem,device:RackDevice,port:DeviceFacePort):RackCableGroup['termination']{
 if(item.category!=='gpu-rack'||port.face!=='rear'||port.role!=='oob'||plug.attachment!=='rj45')return plug;
 const room=item.dims.d/2+rackDeviceSocket(device,port).y;
 if(room<.026||room>=plug.exitM+.035||item.dims.w/2-Math.abs(port.x)<.14)return plug;
 return {...plug,exitM:.017,sideExitM:port.x<0?.016:-.016};
}
/** Shared initial lead coordinates. Packing refines these seeds using all the
 * cabinet's ports; the seed alone is not a clearance or connection certificate. */
export function rackCableLeadSeed({rack,dims,socketPoint,portX,rotationDeg,exitM,sideExitM=0,sideSign,entryZ}:{rack:Pick<EquipmentInstance,'position'|'rotationDeg'>;dims:CatalogItem['dims'];socketPoint:Vec3;portX:number;rotationDeg:number;exitM:number;sideExitM?:number;sideSign:number;entryZ:number}){
 const angle=rack.rotationDeg*Math.PI/180,right={x:Math.cos(angle),y:Math.sin(angle)},front=frontVector(rotationDeg);
 // Aim the elbow below the rear drawer pull before running across to
 // the side gutter. Both the boot and the first tangent use this vector.
 const dropM=Math.abs(sideExitM);
 const axis=sideExitM?{x:front.y*Math.sign(sideExitM),y:-front.x*Math.sign(sideExitM)}:front;
 const port={x:socketPoint.x+front.x*exitM+front.y*sideExitM,y:socketPoint.y+front.y*exitM-front.x*sideExitM,z:socketPoint.z-dropM};
 const lead=sideExitM?.035-dropM:.035;
 const out={x:port.x+axis.x*lead,y:port.y+axis.y*lead,z:port.z-(sideExitM?lead:0)},sag={...out,z:out.z-(sideExitM?0:.025)};
 const manager=(dims.w/2-.0295)*sideSign,gate=(dims.w/2-.039)*sideSign,faceCenter={x:socketPoint.x-right.x*portX,y:socketPoint.y-right.y*portX};
 const offset=exitM+(sideExitM?0:.035);
 const outside={x:faceCenter.x+right.x*gate+front.x*offset,y:faceCenter.y+right.y*gate+front.y*offset,z:sag.z};
 const behindPost={x:rack.position.x+right.x*gate+front.x*(dims.d/2-.12),y:rack.position.y+right.y*gate+front.y*(dims.d/2-.12),z:sag.z};
 const side={x:rack.position.x+right.x*manager,y:rack.position.y+right.y*manager,z:sag.z},top={...side,z:entryZ};
 return {port,out,sag,side,top,leadGuides:[outside,behindPost]};
}
/** Device/fabric bundles in overview; real port-address terminations for a selected rack. Coordinates remain generic. */
export function rackCableGroups(project:Project,analysis:ProjectAnalysis,hallId:string,options:{connectionKey?:string;rackIds?:string[];limit?:number;detail?:boolean;portsOnly?:boolean}={},evidence=project.cablePhysicalMap ? cablePhysicalEvidence(project,analysis) : undefined){
 return withCatalog(resolveCatalog(project),()=>rackCableGroupsInner(project,analysis,hallId,options,evidence));
}
function rackCableGroupsInner(project:Project,analysis:ProjectAnalysis,hallId:string,options:{connectionKey?:string;rackIds?:string[];limit?:number;detail?:boolean;portsOnly?:boolean}={},evidence=project.cablePhysicalMap ? cablePhysicalEvidence(project,analysis) : undefined){
 const markers=new Map<string,NonNullable<ReturnType<typeof portPositionMarker>>>();
 const markerRuns:{marker:NonNullable<ReturnType<typeof portPositionMarker>>;runId:string;fabric:string;fabricKey:string;cableTypeId:string}[]=[];
 const resolve=rackCableResolver(project,analysis,evidence),equipment=new Map(project.equipment.map(e=>[e.id,e])),selected=new Set(options.rackIds??[]),groups=new Map<string,{end:ReturnType<typeof resolve>;ports:Set<string>;row:CablePlanRow}>(),unknown=new Set<string>();
 const activeRows=cableViewRows(project,analysis).filter(row=>row.state==='active');
 const rows=activeRows.filter(row=>(!options.connectionKey||row.connectionKey===options.connectionKey)&&[row.fromEndpoint,row.toEndpoint].some(e=>equipment.get(e.equipmentId)?.hallId===hallId&&(!selected.size||options.connectionKey||selected.has(e.equipmentId))));
 const hall=project.halls.find(h=>h.id===hallId),anchors=new Map<string,Map<string,Vec3>>();
 if(hall&&!options.portsOnly){
  const runs=options.connectionKey?rows.map(row=>({id:row.runId??row.connectionKey,fromId:row.fromEndpoint.equipmentId,toId:row.toEndpoint.equipmentId,fabric:row.fabric,fabricKey:row.fabricKey,cableTypeId:row.cableTypeId,count:1,lengthM:row.lengthM,speedGbps:row.speedGbps,tier:row.tier})):analysis.network.cableRuns;
  const runById=new Map(runs.map(r=>[r.id,r])),geometry=rackCableRoutePaths(hall,project.equipment,runs.filter(r=>r.fromId!==r.toId),project.trays,{allEquipment:project.equipment,trunkSleeves:analysis.network.penetrations,containments:project.containments});
  for(const path of geometry.paths){const run=runById.get(path.runId);if(!run)continue;const localFrom=equipment.get(run.fromId)?.hallId===hallId,localTo=equipment.get(run.toId)?.hallId===hallId;
   const points=localFrom&&localTo?new Map([[run.fromId,path.points[0]],[run.toId,path.points.at(-1)!]]):new Map([[localFrom?run.fromId:run.toId,path.points[0]]]);
   for(const id of path.sourceRunIds??[run.id])anchors.set(id,points);
  }
 }
 for(const row of rows)for(const [index,endpoint] of [row.fromEndpoint,row.toEndpoint].entries()){
  if(equipment.get(endpoint.equipmentId)?.hallId!==hallId||!options.connectionKey&&selected.size&&!selected.has(endpoint.equipmentId))continue;
  const end=resolve(endpoint,index);
  if(end.marker)markers.set(cableEndpointKey(endpoint),end.marker);
  if(!end.slot||!end.point||!end.entry||!end.panel?.ports.some(p=>p.name===portAddressName(endpoint.port))){
   if(end.marker&&row.fromEndpoint.equipmentId!==row.toEndpoint.equipmentId){
    markerRuns.push({marker:end.marker,runId:row.runId??row.connectionKey,fabric:row.fabric,fabricKey:row.fabricKey??'',cableTypeId:row.cableTypeId});
   }
   unknown.add(cableEndpointKey(endpoint));continue;
  }
  const deviceKey=JSON.stringify([endpoint.equipmentId,end.slot.uStart]);
  const key=JSON.stringify([deviceKey,row.fabricKey??row.fabric,row.cableTypeId,...(options.detail?[endpoint.port]:[])]),group=groups.get(key)??{end,ports:new Set<string>(),row};group.ports.add(endpoint.port);groups.set(key,group);
 }
 const catalog=resolveCatalog(project),limit=Math.max(0,options.limit??4096);
 const face=(end:ReturnType<typeof resolve>)=>{
  const rack=end.rack!,a=rack.rotationDeg*Math.PI/180;
  const bank=end.panel!.ports.find(p=>p.name===portAddressName(end.endpoint.port))!;
  if(!bank)return undefined;
  const socket=rackDeviceSocket(end.device!,bank),base=rack.elevation??0;
  return {point:{x:rack.position.x+Math.cos(a)*socket.x-Math.sin(a)*socket.y,y:rack.position.y+Math.sin(a)*socket.x+Math.cos(a)*socket.y,z:base+socket.z},bank,rotationDeg:(rack.rotationDeg+socket.rotationDeg)%360};
 };
 const channels=new Map<string,{rack:NonNullable<ReturnType<typeof resolve>['rack']>;width:number;depth:number;side:number;face:number;role:string;local:boolean;bins:{r2:number;fans:Set<string>;members:{group:RackCableGroup;points:Vec3[]}[]}[]}>();
 const result:RackCableGroup[]=[...groups.values()].sort((a,b)=>a.end.rack!.id.localeCompare(b.end.rack!.id)||a.end.slot!.uStart-b.end.slot!.uStart||a.end.endpoint.port.localeCompare(b.end.endpoint.port,undefined,{numeric:true})).slice(0,limit).map(({end,ports,row})=>{
  const rack=end.rack!,slot=end.slot!,item=catalog.items.get(rack.catalogId)!;
  const angle=rack.rotationDeg*Math.PI/180,right={x:Math.cos(angle),y:Math.sin(angle)},portFace=face(end)!;
  const cable=catalog.cables.get(row.cableTypeId),plug=cableTermination(portFace.bank,cable,project.cablePlanning?.diameterMmByType?.[row.cableTypeId]),socketPoint=portFace.point;
  const local=row.fromEndpoint.equipmentId===row.toEndpoint.equipmentId,peer=local?resolve(end.side==='A'?row.toEndpoint:row.fromEndpoint,end.side==='A'?1:0):undefined;
  const peerPoint=peer?.point&&peer.slot&&peer.device?face(peer)?.point:undefined;
  const peerX=peerPoint?(peerPoint.x-rack.position.x)*right.x+(peerPoint.y-rack.position.y)*right.y:portFace.bank.x;
  const sideSign=(local?portFace.bank.x+peerX:portFace.bank.x)>=0?1:-1;
  const termination:RackCableGroup['termination']=local?plug:rearManagementPlug(plug,item,end.device!,portFace.bank);
  const {port,out,sag,side,top,leadGuides}=rackCableLeadSeed({rack,dims:item.dims,socketPoint,portX:portFace.bank.x,rotationDeg:portFace.rotationDeg,exitM:termination.exitM,sideExitM:termination.sideExitM,sideSign,entryZ:end.entry!.z});
  let routeAnchors=anchors.get(row.runId??row.connectionKey);
  // Older effective rows may omit runId. Accept a structural match only when
  // every candidate belongs to the same homogeneous path, never by label alone.
  if(!routeAnchors&&!row.runId){
   const candidates=analysis.network.cableRuns.filter(r=>r.fromId===row.fromEndpoint.equipmentId&&r.toId===row.toEndpoint.equipmentId&&r.fabric===row.fabric&&r.fabricKey===row.fabricKey&&r.cableTypeId===row.cableTypeId&&r.speedGbps===row.speedGbps&&r.tier===row.tier).map(r=>anchors.get(r.id));
   if(candidates[0]&&candidates.every(v=>v===candidates[0]))routeAnchors=candidates[0];
  }
  const anchor=routeAnchors?.get(rack.id);
  // Both halves of a local patch meet in the same side manager; no trip through an overhead tray.
  // Opposite-face local patches join above the chassis, rather than crossing through its body.
  const oppositeFace=peer?.panel&&peer.device?(face(peer)?.bank.face==='rear')!==(portFace.bank.face==='rear'):false;
  // For opposite faces the initial side point is the shared mid-depth
  // junction. Only move the individual risers when packing each face.
  const junction=peerPoint?{x:side.x,y:side.y,z:oppositeFace?end.entry!.z:(port.z+peerPoint.z)/2-.025}:undefined;
  const points=junction?[port,out,sag,side,...(oppositeFace?[top]:[]),junction]:[port,out,sag,side,top,...(anchor?[{x:anchor.x,y:anchor.y,z:top.z},anchor]:[])];
  const group:RackCableGroup={jacket:cableJacket(cable),rackId:rack.id,uStart:slot.uStart,uEnd:slot.uEnd,label:slot.label,ports:ports.size,points,leadGuides,fabricKey:row.fabricKey??'',fabric:row.fabric,port:options.detail?end.endpoint.port:undefined,connectedToRoute:!!(junction||anchor),rotationDeg:portFace.rotationDeg,routing:junction?'local':anchor?'overhead':'unrouted',socketPoint,termination,...(local?{localConnectionKey:row.connectionKey,...(!peerPoint&&peer?.marker?{plannedPeer:peer.marker}:{})}:{runId:row.runId??row.connectionKey})};
  group.deviceEnvelope={centerZ:(rack.elevation??0)+end.device!.centerM,heightM:end.device!.heightM};
  if(portFace.bank.portGbps!==undefined){group.portGbps=portFace.bank.portGbps;group.linkGbps=row.speedGbps;}
  const faceSign=portFace.bank.face==='rear'?-1:1;
  const role=row.fabricKey??row.fabric,key=JSON.stringify([rack.id,sideSign,faceSign,role,local]);
  const channel=channels.get(key)??{rack,width:item.dims.w,depth:item.dims.d,side:sideSign,face:faceSign,role,local,bins:[]};
  const fan=JSON.stringify([socketPoint,termination.form]),r2=termination.radiusM**2,capacity=.0125**2*.72;
  let bin=channel.bins.find(b=>b.fans.has(fan))??(local?channel.bins[0]:channel.bins.find(b=>b.r2+r2<=capacity));
  if(!bin){bin={r2:0,fans:new Set(),members:[]};channel.bins.push(bin);}
  if(!bin.fans.has(fan)){bin.fans.add(fan);bin.r2=local?Math.max(bin.r2,r2):bin.r2+r2;}
  bin.members.push({group,points:[side,top,...(junction&&!oppositeFace?[junction]:[])]});channels.set(key,channel);
  return group;
 });
 // One representative riser per fabric, face and side. Count the full
 // population for capacity, but do not turn every bin into another hole
 // along the roof. Detailed jackets are packed separately from these seeds.
 const banks=new Map<string,{inset:number;occupied:number}>();
 for(const [key,channel] of [...channels].sort(([a],[b])=>a.localeCompare(b))){
  const a=channel.rack.rotationDeg*Math.PI/180,front=frontVector(channel.rack.rotationDeg),right={x:Math.cos(a),y:Math.sin(a)};
  const sideKey=JSON.stringify([channel.rack.id,channel.side,channel.face]);
  // Rear RJ45 leads need extra room to turn upward after the boot.
  const inset=channel.face<0?.18:.16;
  const bank=banks.get(sideKey)??{inset,occupied:inset};
  const radii=channel.bins.map(bin=>Math.sqrt(bin.r2/.72));
  const radius=Math.max(...radii),depth=channel.face*(channel.depth/2-bank.inset-radius);
  for(const [index,bin] of channel.bins.entries()){
   const fits=radii[index]<=.0135&&bank.occupied+2*radii[index]<=channel.depth-.08;
   for(const {group,points} of bin.members){
    for(const point of points){point.x=channel.rack.position.x+right.x*(channel.width/2-.0295)*channel.side+front.x*depth;point.y=channel.rack.position.y+right.y*(channel.width/2-.0295)*channel.side+front.y*depth;}
    group.managerChannelId=key;group.managerFits=fits;
   }
   bank.occupied+=radii[index]*2+.006;
  }
  bank.inset+=radius*2+.003;
  banks.set(sideKey,bank);
 }
 const unknownEndpoints=[...unknown].map(key=>{const sep=key.indexOf('\0');return {equipmentId:key.slice(0,sep),port:key.slice(sep+1)};});
 // A planning marker can locate a controller whose physical socket geometry is still unknown.
 const unlocatedEndpoints=unknownEndpoints.filter(endpoint=>!markers.has(cableEndpointKey(endpoint)));
 return {groups:result,markerRuns,markers:[...markers.values()].slice(0,limit),unlocatedEndpoints,unknown:unknown.size,unknownEndpoints,omitted:Math.max(0,groups.size-limit)};
}
