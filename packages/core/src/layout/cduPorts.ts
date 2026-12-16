import {round6} from '../model/geometry.ts';
import type {Dims,EquipmentInstance,PipeRun,Vec3} from '../model/types.ts';
import type {CduPipeConnections,CduPipePortId} from '../standards/types.ts';

/** Ports use local X-right, Y-front, Z-up. Use the manufacturer's top flange centres when declared. */
export interface CduPort {id:CduPipePortId;circuit:'tcs'|'fws';direction:'supply'|'return';base:Vec3;tip:Vec3;radiusM:number;capped:boolean}
export function cduPipeOwner(run:PipeRun){
 return run.cduPort?run.cduIds[0]:(run.kind==='riser'||run.kind==='drop')?run.equipmentId:undefined;
}
/** Dedicated hoses have a separate visible take-off and hydraulic connection. */
export function connectsCduPort(run:PipeRun,port:CduPort){
 const start=run.cduPort??run.points[0];
 return run.system===port.id&&!!start&&Math.hypot(start.x-port.tip.x,start.y-port.tip.y,start.z-port.tip.z)<1e-5;
}
export function cduLocalPorts(dims:Dims, connections?:CduPipeConnections):CduPort[]{
 const offset=Math.min(.15,dims.w*.22),height=.08,radiusM=Math.min(.045,dims.w*.06,dims.d*.06);
 return (['tcs','fws'] as const).flatMap(circuit=>(['supply','return'] as const).map(direction=>{
  const id = `${circuit}-${direction}` as const;
  const declared = connections?.top[id];
  if (connections && declared) return {id,circuit,direction,base:{...declared,z:round6(declared.z-height)},tip:{...declared},radiusM:connections.diameterMM/2000,capped:false};
  // Wider facility cabinets set the return farther aft for a stacked header;
  // compact in-row cabinets keep both sockets inside the narrower aisle envelope.
  const returnSetback=Math.min(.46,.32+Math.max(0,dims.w-1.2)*.35);
  const x=direction==='supply'?-offset:offset,y=circuit==='tcs'?-dims.d*(direction==='supply'?.32:returnSetback):dims.d*.25;
  return {id,circuit,direction,base:{x,y,z:dims.h},tip:{x,y,z:dims.h+height},radiusM,capped:circuit==='fws'};
 }));
}
/** The renderer and pipe planner use the same port contract, including equipment rotation and elevation. */
export function cduWorldPorts(e:EquipmentInstance,dims:Dims,connections?:CduPipeConnections):CduPort[]{
 const angle=e.rotationDeg*Math.PI/180,c=Math.cos(angle),s=Math.sin(angle);
 const transform=(p:Vec3):Vec3=>({x:round6(e.position.x+c*p.x-s*p.y),y:round6(e.position.y+s*p.x+c*p.y),z:round6((e.elevation??0)+p.z)});
 return cduLocalPorts(dims,connections).map(port=>({...port,base:transform(port.base),tip:transform(port.tip)}));
}
