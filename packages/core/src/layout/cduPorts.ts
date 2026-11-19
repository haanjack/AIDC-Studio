import {round6} from '../model/geometry.ts';
import type {Dims,EquipmentInstance,Vec3} from '../model/types.ts';

/** Generic planning ports, not manufacturer connection drawings. Local coordinates are X-right, Y-front, Z-up. */
export interface CduPort {id:'tcs-supply'|'tcs-return'|'fws-supply'|'fws-return';circuit:'tcs'|'fws';direction:'supply'|'return';base:Vec3;tip:Vec3;radiusM:number;capped:boolean}
export function cduLocalPorts(dims:Dims):CduPort[]{
 const offset=Math.min(.15,dims.w*.22),height=.08,radiusM=Math.min(.045,dims.w*.06,dims.d*.06);
 return (['tcs','fws'] as const).flatMap(circuit=>(['supply','return'] as const).map(direction=>{
  // Wider facility cabinets set the return farther aft for a stacked header;
  // compact in-row cabinets keep both sockets inside the narrower aisle envelope.
  const returnSetback=Math.min(.46,.32+Math.max(0,dims.w-1.2)*.35);
  const x=direction==='supply'?-offset:offset,y=circuit==='tcs'?-dims.d*(direction==='supply'?.32:returnSetback):dims.d*.25;
  return {id:`${circuit}-${direction}` as CduPort['id'],circuit,direction,base:{x,y,z:dims.h},tip:{x,y,z:dims.h+height},radiusM,capped:circuit==='fws'};
 }));
}
/** The renderer and pipe planner use the same port contract, including equipment rotation and elevation. */
export function cduWorldPorts(e:EquipmentInstance,dims:Dims):CduPort[]{
 const angle=e.rotationDeg*Math.PI/180,c=Math.cos(angle),s=Math.sin(angle);
 const transform=(p:Vec3):Vec3=>({x:round6(e.position.x+c*p.x-s*p.y),y:round6(e.position.y+s*p.x+c*p.y),z:round6((e.elevation??0)+p.z)});
 return cduLocalPorts(dims).map(port=>({...port,base:transform(port.base),tip:transform(port.tip)}));
}
