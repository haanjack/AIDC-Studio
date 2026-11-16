import type {DeviceFacePort,RackDevice} from './rackPortPanel.ts';
import type {ChassisRegion} from './serverChassis.ts';

export const COMPACT_HOST_CHASSIS='compact-host/1' as const;

/** Unbranded 1U/2U host exterior. Coordinates are planning estimates, not OEM CAD.
 * Carrier faces and closed power-service bays do not add equipment or capacity. */
export function compactHostRegions(device:Pick<RackDevice,'widthM'|'heightM'|'kind'>){
 const w=device.widthM,h=device.heightM,twoU=h>=.070,storage=device.kind==='storage';
 const hostZ=twoU?-h/2+.021:0,nicZ=twoU?h*.22:0;
 const columns=storage&&twoU?24:4,rows=twoU&&!storage?2:1;
 const span=w-.062,bayW=span/columns-.0015,bayH=(h-.014)/rows-.002;
 const bays:ChassisRegion[]=Array.from({length:columns*rows},(_,i)=>({x:((i%columns)+.5-columns/2)*span/columns,z:(Math.floor(i/columns)+.5-rows/2)*(h-.014)/rows,widthM:bayW,heightM:bayH}));
 const powerWidth=.048,powerHeight=twoU?(h-.014)/2-.0015:h-.014;
 const powerBays=Array.from({length:twoU?2:1},(_,i)=>({x:w/2-powerWidth/2-.006,z:twoU?(i-.5)*(powerHeight+.003):0,widthM:powerWidth,heightM:powerHeight}));
 const rearIoOpenings=[
  ...[-.245,-.195].map(x=>({kind:'usb-a' as const,x:x*w,z:hostZ,widthM:.0155,heightM:.0075})),
  {kind:'vga' as const,x:-w*.085,z:hostZ,widthM:.0202,heightM:.0104},
 ];
 const rearVents=twoU?[
  {x:-w*.335,z:nicZ,widthM:w*.16,heightM:.023},
  {x:w*.16,z:hostZ,widthM:w*.27,heightM:.023},
 ]:[];
 const unusedRisers=twoU?[{x:0,z:nicZ+.015,widthM:w*.55,heightM:.007}]:[];
 return {basis:'generic-host-exterior' as const,twoU,storage,hostZ,nicZ,bays,powerBays,rearIoOpenings,rearVents,unusedRisers};
}

/** Move existing declared sockets to the rear; preserve their names, roles/forms and count.
 * Unsupported dense/custom panels retain their existing explicit generic layout. */
export function applyCompactHostPorts(device:RackDevice,ports:DeviceFacePort[]){
 if(!['cpu-server','mgmt-server','storage-shelf','storage-controller'].includes(device.slot.category)
  ||device.widthM<.40||device.heightM<.036||device.heightM>.100
  ||ports.some(p=>p.role==='scale-out')||(['frontend','storage','oob'] as const).some(role=>ports.filter(p=>p.role===role).length>(role==='oob'?1:device.heightM<.070?2:4)))return false;
 const r=compactHostRegions(device),w=device.widthM;
 for(const role of ['frontend','storage','oob'] as const){
  const group=ports.filter(p=>p.role===role),center=role==='frontend'?w*(r.twoU?-.10:.025):role==='storage'?w*(r.twoU?.16:.22):-w*.335;
  for(const [i,p] of group.entries()){
   p.face='rear';p.x=center+(i-(group.length-1)/2)*(p.widthM+.007);p.z=role==='oob'?r.hostZ:r.nicZ;p.bracket=role==='oob'?'host-management':role+'-adapter';
  }
 }
 return true;
}
