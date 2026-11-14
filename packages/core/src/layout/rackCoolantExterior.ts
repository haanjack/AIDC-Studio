import type {CatalogItem,Vec3} from '../model/types.ts';
import type {RackDevice} from './rackPortPanel.ts';
import {rackDevicePortPanel} from './rackPortPanel.ts';
import {hybridGpuCoolantPorts,rackCoolantSocket,type CoolantCircuit} from './serverChassis.ts';

export const COOLANT_EXTERIOR = {hoseRadiusM:.0055,mateLengthM:.042,manifoldRadiusM:.012} as const;

/** Representative rack-local exterior only. It does not add flow, pressure, DN, BOM items or upstream connectivity. */
export function rackCoolantExterior(item:CatalogItem,devices:readonly RackDevice[],lookup:(id:string)=>CatalogItem|undefined) {
  const servers=devices.filter(device=>{
    const panel=rackDevicePortPanel(item,device,lookup);
    return panel.chassis==='hybrid-gpu/1' && panel.chassisCooling==='liquid';
  });
  const heights=servers.flatMap(device=>hybridGpuCoolantPorts(device).map(port=>rackCoolantSocket(device,port).z+.012));
  const manifolds=servers.length?(['supply','return'] as const).map((circuit,i)=>({
    circuit,side:i===0?-1:1,x:(i===0?-1:1)*(item.dims.w/2-.019),y:item.dims.d/2+.035,
    bottomM:Math.max(.012,Math.min(.07,Math.min(...heights)-.020)),
    topM:Math.min(item.dims.h-.008,Math.max(item.dims.h-.075,Math.max(...heights)+.020)),
    radiusM:COOLANT_EXTERIOR.manifoldRadiusM,upstream:'unbound' as const,
  })):[];
  const hoses=servers.flatMap(device=>hybridGpuCoolantPorts(device).map(port=>{
    const manifold=manifolds.find(m=>m.circuit===port.circuit)!;
    const server=rackCoolantSocket(device,port),serverNormal={x:0,y:1,z:0};
    const tap:Vec3={x:manifold.x,y:manifold.y+.026,z:server.z+.012};
    const tapNormal={x:0,y:1,z:0};
    const start={...server,y:server.y+COOLANT_EXTERIOR.mateLengthM};
    const end={...tap,y:tap.y+COOLANT_EXTERIOR.mateLengthM};
    return {circuit:port.circuit as CoolantCircuit,deviceKey:device.key,unitStart:device.slot.uStart,server,serverNormal,tap,tapNormal,
      controls:[start,{...start,y:start.y+.080},{...end,y:end.y+.080},end] as [Vec3,Vec3,Vec3,Vec3],radiusM:COOLANT_EXTERIOR.hoseRadiusM};
  }));
  return {schema:'aidc.coolant-exterior/1' as const,representation:'generic-unrated-exterior' as const,manifolds,hoses};
}
