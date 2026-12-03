import type {DeviceFacePort, RackDevice} from './rackPortPanel.ts';
import type {CatalogItem} from '../model/types.ts';

export const HYBRID_GPU_CHASSIS = 'hybrid-gpu/1' as const;
export interface ChassisRegion {x:number; z:number; widthM:number; heightM:number}
export type ServerCoolingProfile='liquid'|'air';
export type CoolantCircuit='supply'|'return';

/** Original exterior couplings, not a manufacturer QD rating or an installed hydraulic circuit.
 * Chassis-local x / vertical z; outM is measured outward from the rear face. */
export function hybridGpuCoolantPorts(device:Pick<RackDevice,'widthM'|'heightM'>,cooling:ServerCoolingProfile='liquid') {
  if(cooling!=='liquid')return [];
  const gpu=hybridGpuRegions(device,cooling).gpuTray;
  return (['supply','return'] as const).map((circuit,i)=>({circuit,x:(i===0?-1:1)*device.widthM*.30,z:gpu.z,outM:.028,basis:'generic-exterior-estimate' as const}));
}

/** Rack-local planning coordinates (+y front, +z up), shared by the coupling and its mating hose. */
export function rackCoolantSocket(device:Pick<RackDevice,'frontM'|'depthM'|'centerM'>,port:ReturnType<typeof hybridGpuCoolantPorts>[number]) {
  return {x:port.x,y:device.frontM-device.depthM-port.outM,z:device.centerM+port.z};
}
/** Module cooling takes precedence: a rear-door heat exchanger does not make air-cooled GPUs DLC. */
export function serverCoolingProfile(item:CatalogItem):ServerCoolingProfile{
  if(item.accelModule?.cooling==='air')return 'air';
  if(item.accelModule?.cooling==='liquid')return 'liquid';
  return (item.cooling?.liquidFraction??0)>.5?'liquid':'air';
}

/** Original front-access GPU chassis, informed by XE9680 front and AS-8125GS service trays.
 * Normalized to the existing planning envelope; this is not manufacturer CAD or a BOM.
 * x is chassis-local (as seen from the front); z is the vertical offset from device centre.
 */
export function hybridGpuRegions(device:Pick<RackDevice,'widthM'|'heightM'>,cooling:ServerCoolingProfile='liquid') {
  const w=device.widthM,h=device.heightM;
  const hostHeight=Math.min(.04445,h*.30),host={x:0,z:-h/2+hostHeight/2,widthM:w*.88,heightM:hostHeight};
  const gpuHeight=Math.min(h*(cooling==='air'?.62:.38),h-hostHeight-.060),gpuTop=h/2-.007,gpuBottom=gpuTop-gpuHeight;
  const nicBottom=-h/2+hostHeight+.008,nicTop=gpuBottom-.014,nic={x:0,z:(nicTop+nicBottom)/2,widthM:w*.65,heightM:nicTop-nicBottom};
  const airFanSize=Math.min(w*.248,gpuHeight*.40);
  const rearAccessCovers=cooling==='air'?Array.from({length:4},(_,i)=>({x:(i-1.5)*w*.202,z:nic.z,widthM:w*.174,heightM:nic.heightM*.84})):[];
  // Sealed GPU service cassettes belong to DLC; only the auxiliary NIC/host
  // volume is ventilated. These are exterior templates, not manufacturer CAD.
  const rearGpuCovers=cooling==='liquid'?[-1,1].map(side=>({x:side*w*.19,z:(gpuTop+gpuBottom)/2,widthM:w*.36,heightM:gpuHeight*.82})):[];
  const rearAuxCover=cooling==='liquid'?{x:0,z:nic.z,widthM:w*.84,heightM:nic.heightM*.96}:null;
  const rearServiceOpenings=[...rearGpuCovers,...(rearAuxCover?[rearAuxCover]:[])].map(p=>({...p,widthM:p.widthM-.002,heightM:p.heightM-.002}));
  return {
    gpuTray:{x:0,z:(gpuTop+gpuBottom)/2,widthM:w*.84,heightM:gpuHeight},
    gpuVents:cooling==='air'?[-.30,-.10,.10,.30].map(x=>({x:x*w,z:(gpuTop+gpuBottom)/2,widthM:w*.17,heightM:gpuHeight*.70})):[],
    nicField:nic,hostTray:host,
    drives:[-.33,.33].map(x=>({x:x*w,z:host.z,widthM:w*.14,heightM:hostHeight*.62})),
    // Original service layout: two rows fill the air GPU cooling volume; DLC keeps
    // its two small assist fans. Counts are exterior templates, not a cooling BOM.
    rearFans:cooling==='air'?Array.from({length:6},(_,i)=>({x:(i%3-1)*w*.285,z:(gpuTop+gpuBottom)/2+(Math.floor(i/3)-.5)*airFanSize*1.12,widthM:airFanSize,heightM:airFanSize})):[-.24,.24].map(x=>({x:x*w,z:nic.z,widthM:Math.min(.042,w*.10),heightM:Math.min(.042,nic.heightM*.78)})),
    management:{x:w*.18,z:host.z,widthM:w*.43,heightM:hostHeight*.70},
    // Vented covers for the paired adapter/riser groups; no added ports or PSUs.
    rearAccessCovers,
    rearAccessOpenings:rearAccessCovers.map(p=>({...p,widthM:p.widthM-.006,heightM:p.heightM-.006})),
    rearGpuCovers,rearAuxCover,rearServiceOpenings,
    // Fixed visual service connectors have no network addresses or capacity.
    // Their openings are shared by the rear sheet metal and connector geometry.
    rearIoOpenings:[
      ...[.17,.12].map(x=>({kind:'usb-a' as const,x:x*w,z:host.z,widthM:.0155,heightM:.0075})),
      {kind:'vga' as const,x:w*.02,z:host.z,widthM:.0202,heightM:.0104},
    ],
  };
}

export function hybridNicBracket(device:RackDevice,ports:DeviceFacePort[],cooling:ServerCoolingProfile='liquid'):ChassisRegion{
  const regions=hybridGpuRegions(device,cooling);
  if(ports[0].role==='scale-out')return {x:ports[0].x,z:regions.nicField.z,widthM:.030,heightM:regions.nicField.heightM};
  const left=Math.min(...ports.map(p=>p.x-p.widthM/2)),right=Math.max(...ports.map(p=>p.x+p.widthM/2));
  return {x:(left+right)/2,z:regions.hostTray.z,widthM:right-left+.010,heightM:regions.hostTray.heightM*.70};
}

/** Preserve logical addresses/counts, relocating only physical sockets of supported tall GPU drawers. */
export function applyHybridGpuPorts(device:RackDevice,ports:DeviceFacePort[],cooling:ServerCoolingProfile='liquid',managementFace: 'front' | 'rear' = 'rear') {
  const counts=(role:DeviceFacePort['role'])=>ports.filter(p=>p.role===role).length;
  if(device.kind!=='server'||device.heightM<.16||device.widthM<.4||!counts('scale-out')
    ||counts('scale-out')>8||counts('frontend')>2||counts('storage')>2||counts('oob')>2)return false;
  const w=device.widthM,h=device.heightM;
  const regions=hybridGpuRegions(device,cooling);
  const positions=[-.299,-.231,-.122,-.054,.054,.122,.231,.299];
  for(const role of ['scale-out','frontend','storage','oob'] as const){
    const group=ports.filter(p=>p.role===role);
    group.forEach((p,i)=>{
      p.face=role==='oob'?managementFace:'front';
      if(role==='scale-out'){
        const slot=group.length===1?3:Math.round(i*7/(group.length-1));
        p.x=positions[slot]*w;p.z=regions.nicField.z-regions.nicField.heightM*.15;p.bracket=`rdma-${slot}`;
      }else if(role==='oob'){
        p.x=w*.30+i*(managementFace==='rear'?-.022:.022);p.z=regions.hostTray.z;p.bracket=`${managementFace}-management`;
      }else{
        p.x=(role==='frontend'?-.13:.13)*w+(i-(group.length-1)/2)*.034;p.z=regions.hostTray.z;p.bracket=role==='frontend'?'host-nic':'storage-nic';
      }
    });
  }
  return true;
}

/** Socket in planning coordinates: +y is the chassis front, +z is height. */
export function rackDeviceSocket(device:RackDevice,port:DeviceFacePort){
  const rear=port.face==='rear';
  return {x:port.x,y:device.frontM-(rear?device.depthM+.001:-.001),z:device.centerM+port.z,rotationDeg:rear?180:0};
}
