import type {CatalogItem,Dims,Vec3} from '../model/types.ts';
import type {RackDevice} from './rackPortPanel.ts';
import {rackDevicePortPanel} from './rackPortPanel.ts';
import {hybridGpuCoolantPorts,rackCoolantSocket,type CoolantCircuit} from './serverChassis.ts';

export const COOLANT_EXTERIOR = {hoseRadiusM:.0055,mateLengthM:.026,manifoldRadiusM:.012} as const;

/** Supply and return inlet coordinates on the modeled Helios rear manifolds. */
export function heliosManifoldInlet(dims: Dims, circuit: CoolantCircuit): Vec3 {
  return { x: (circuit === 'supply' ? -1 : 1) * (dims.w / 2 - .069), y: .113 - dims.d / 2, z: dims.h - .041 };
}

/** Representative rack-local exterior only. It does not add flow, pressure, DN, BOM items or upstream connectivity. */
export function rackCoolantExterior(item:CatalogItem,devices:readonly RackDevice[],lookup:(id:string)=>CatalogItem|undefined) {
  const servers=devices.filter(device=>{
    const panel=rackDevicePortPanel(item,device,lookup);
    return panel.chassis==='hybrid-gpu/1' && panel.chassisCooling==='liquid';
  });
  const heights=servers.flatMap(device=>hybridGpuCoolantPorts(device).map(port=>rackCoolantSocket(device,port).z+.012));
  // Liquid-ready cabinets reserve a rear channel behind their corner uprights.
  const servicePlane=-(item.dims.d/2-.015);
  const manifolds=servers.length?(['supply','return'] as const).map((circuit,i)=>{
    const topM=Math.min(item.dims.h-.008,Math.max(item.dims.h-.075,Math.max(...heights)+.020));
    const neckStartM=Math.max(topM-.09,Math.max(...heights)+.015),offsetFits=topM-neckStartM>=.025;
    const side=i===0?-1:1;
    const x=side*(item.dims.w/2-.031);
    return {circuit,side,x,topX:offsetFits?x-side*.0105:x,neckStartM:offsetFits?neckStartM:topM,y:servicePlane,
    bottomM:Math.max(.012,Math.min(.07,Math.min(...heights)-.020)),
    topM,
    radiusM:COOLANT_EXTERIOR.manifoldRadiusM,upstream:'unbound' as const,
  };}):[];
  const hoses=servers.flatMap(device=>hybridGpuCoolantPorts(device).map(port=>{
    const manifold=manifolds.find(m=>m.circuit===port.circuit)!;
    const server=rackCoolantSocket(device,port),serverNormal={x:0,y:-1,z:0};
    const tapNormal={x:-manifold.side,y:0,z:0};
    const tap:Vec3={x:manifold.x+tapNormal.x*.026,y:manifold.y,z:server.z+.012};
    const start={...server,y:server.y+serverNormal.y*COOLANT_EXTERIOR.mateLengthM};
    const end={...tap,x:tap.x+tapNormal.x*COOLANT_EXTERIOR.mateLengthM};
    return {circuit:port.circuit as CoolantCircuit,deviceKey:device.key,unitStart:device.slot.uStart,server,serverNormal,tap,tapNormal,
      controls:[start,{...start,y:start.y+serverNormal.y*.036},{...end,x:end.x+tapNormal.x*.020},end] as [Vec3,Vec3,Vec3,Vec3],radiusM:COOLANT_EXTERIOR.hoseRadiusM};
  }));
  return {schema:'aidc.coolant-exterior/1' as const,representation:'generic-unrated-exterior' as const,manifolds,hoses};
}
