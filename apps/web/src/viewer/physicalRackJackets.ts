import {dressFrontBundles} from './rackFrontBundles.ts';
import {resolveCatalog,withCatalog,buildHallPipes,rowGroupsFromEquipment,planRackCoolantNetwork,pipeOdM,type Project,type RackCableGroup} from '@aidc/core';
import {cableLaneAssignment} from './cableLaneAssignment.ts';
import {packRackServicePassages} from './rackServicePassages.ts';
import {packRackRoofRoutes,metricCablePath,type RackRoofRoute,type RoofPipe} from './rackRoofRouting.ts';
import {physicalJacketPath} from './cableGeometry.ts';
import {packRackLocalCords,classifyRackLocalCords} from './rackLocalCords.ts';
import {packRackComputePassages} from './rackComputePassages.ts';
import {packRackComputeFans} from './rackComputeFans.ts';
import {packNetworkSurfaceRoutes,packSurfaceRoofRoutes,type NetworkServiceRoute} from './rackNetworkRoutes.ts';
import {packNetworkLocalCords} from './rackNetworkLocalCords.ts';

type Point=RackCableGroup['points'][number];
export const RACK_CABLE_GEOMETRY_MODEL='front-rack-bundles/5';
export const physicalJacketKey=(g:RackCableGroup)=>JSON.stringify([g.rackId,g.socketPoint,g.termination.form]);
export interface PhysicalRackJacket {
 frontRun?:{segments:Point[][];stem:Point};
 key:string;group:RackCableGroup;points:Point[];leadGuides:Point[]|undefined;
 rearBank?:number;radiusM:number;managerFits:boolean;roofFits:boolean;serviceFits?:boolean;logicalAddresses:string[];localConnectionKeys?:string[];unresolvedLocalCollector?:true;serviceRoute?:NetworkServiceRoute;roofRoute?:RackRoofRoute;roofFailure?:string;serviceArcHandleM?:number;serviceColumns?:number;fanFits?:boolean;fanWaypoints?:Point[];localCord?:{id:string;controls:Point[];segments?:Point[][];routingProfile?:'capsule-reserved-composite/1';clearanceFits?:boolean;end:'a'|'b'};localCordFailure?:string;
}
const compareJackets=(a:PhysicalRackJacket,b:PhysicalRackJacket)=>a.group.uStart-b.group.uStart||(a.group.port??a.group.label).localeCompare(b.group.port??b.group.label,undefined,{numeric:true});
/** Renderer-neutral metric jacket paths, one per visible cage. Shared logical
 * lanes retain one exterior lead; this does not assert a manufacturer breakout
 * map or connect the representative tray trunks into rated physical harnesses. */
function collectJackets(groups:readonly RackCableGroup[]){
 const jackets=new Map<string,PhysicalRackJacket>();
 for(const group of groups){
  const key=physicalJacketKey(group),prior=jackets.get(key);
  if(prior){if(group.port&&!prior.logicalAddresses.includes(group.port))prior.logicalAddresses.push(group.port);if(group.localConnectionKey&&!prior.localConnectionKeys!.includes(group.localConnectionKey))prior.localConnectionKeys!.push(group.localConnectionKey);continue;}
  jackets.set(key,{key,group,points:group.points.map(p=>({...p})),leadGuides:group.leadGuides?.map(p=>({...p})),radiusM:group.termination.radiusM,managerFits:group.managerFits!==false,roofFits:true,logicalAddresses:group.port?[group.port]:[],localConnectionKeys:group.localConnectionKey?[group.localConnectionKey]:[]});
 }
 return jackets;
}

// A distant cabinet needs the same patch leads but no mesh or roof solver.
// Include every logical address of a cage so shared breakouts remain unbound.
export function previewLocalCords(project:Project,groups:readonly RackCableGroup[]){
 const keys=new Set(groups.filter(g=>g.routing==='local'&&g.fabricKey==='oob').map(physicalJacketKey));
 if(!keys.size)return;
 const jackets=collectJackets(groups.filter(g=>keys.has(physicalJacketKey(g))));
 packRackLocalCords(project,jackets.values());
 return jackets;
}

export function physicalRackJackets(project:Project,groups:readonly RackCableGroup[]){
 const catalog=resolveCatalog(project),racks=new Map(project.equipment.map(e=>[e.id,e])),jackets=collectJackets(groups);
 const compute=[...jackets.values()].filter(j=>['cpu-rack','storage-rack','mgmt-rack'].includes(catalog.items.get(racks.get(j.group.rackId)!.catalogId)?.category??'')),computeKeys=new Set(compute.map(j=>j.key));
 classifyRackLocalCords(jackets.values());
 packNetworkSurfaceRoutes(project,jackets.values());
 packRackServicePassages(project,[...jackets.values()].filter(j=>!computeKeys.has(j.key)&&!j.serviceRoute));
 packRackComputePassages(project,compute);
 packRackLocalCords(project,jackets.values());
 packRackComputeFans(project,compute);
 // Visible diagnostic fallback for an over-capacity roof. A successful reserved
 // route replaces this legacy tail below; failed tails retain their full metric
 // jackets and explicitly report roofFits=false.
 const anchors=new Map<string,PhysicalRackJacket[]>();
 for(const jacket of jackets.values())if(jacket.group.routing==='overhead'&&jacket.points.length>5){
  const end=jacket.group.points.at(-1)!,key=JSON.stringify([jacket.group.rackId,end.x,end.y]),list=anchors.get(key)??[];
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
 dressFrontBundles(project,jackets.values());
 packSurfaceRoofRoutes(project,jackets.values());
 const pipes:RoofPipe[]=[];
 const coolant=withCatalog(catalog,()=>project.halls.flatMap(hall=>{
  if(![...jackets.values()].some(j=>racks.get(j.group.rackId)?.hallId===hall.id))return [];
  const network=planRackCoolantNetwork(project,undefined,buildHallPipes(project,hall,rowGroupsFromEquipment(hall.id,project.equipment)));
  for(const run of network.runs)for(let i=1;i<run.points.length;i++){
   pipes.push({hallId:hall.id,a:run.points[i-1],b:run.points[i],radius:pipeOdM(run.dnMM)/2+.003});
  }
  return (network.rackConnections??[]).map(c=>({rackId:c.equipmentId,radiusM:c.radiusM+.003,path:metricCablePath(c.points.slice(1).map((p,i)=>[c.points[i],p])),signature:JSON.stringify(c),coolant:true}));
 }));
 packRackRoofRoutes(project,[...jackets.values()].filter(j=>!j.serviceRoute),[...coolant,...[...jackets.values()].filter(j=>j.group.routing!=='overhead').map(j=>({rackId:j.group.rackId,radiusM:j.radiusM,path:physicalJacketPath(j),signature:JSON.stringify([j.points,j.leadGuides,j.serviceArcHandleM,j.localCord,j.fanWaypoints])}))],pipes);
 packNetworkLocalCords(project,jackets.values());
 return jackets;
}
