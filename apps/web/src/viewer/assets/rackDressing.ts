import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { rackDeviceLayout, rackDevicePortPanel, rackDeviceSocket, rackSlotMap, type CatalogItem, type RackDevice, type DeviceFacePort } from '@aidc/core';
import type { CableVisualKind } from '../cableAppearance.ts';
import { rackPatchPath,cableTubeGeometry,cableRadialSegments } from '../cableGeometry.ts';
import { cablePlugGeometry } from '../cablePlugGeometry.ts';

export function referencePortLead(item:CatalogItem,device:RackDevice,port:DeviceFacePort,index:number){
  const side=port.x<0?-1:1,lane=index%4,rear=port.face==='rear',out=rear?1:-1;
  const socket=rackDeviceSocket(device,port),y=socket.z,face=-socket.y,manager=side*(item.dims.w/2-.0295),gate=side*(item.dims.w/2-.039),inside=out*(item.dims.d/2-.16-lane*.065);
  const termination={form:port.form,attachment:port.form==='rj45'?'rj45' as const:'optic' as const,fibre:port.form==='rj45'?'none' as const:'mpo' as const,exitM:port.form==='rj45'?.032:.064,radiusM:port.form==='rj45'?.0025:.0022,logicalLanes:port.logicalLanes??1,basis:'generic' as const};
  const path=rackPatchPath([
    new THREE.Vector3(port.x,y,face+out*termination.exitM),new THREE.Vector3(port.x,y,face+out*(termination.exitM+.045)),
    new THREE.Vector3(port.x,y-.04,face+out*.16),
    new THREE.Vector3(manager,y-.04-(index%3)*.007,inside),
    new THREE.Vector3(manager,item.dims.h+.10,inside),
    new THREE.Vector3(manager,2.72,out*(item.dims.d/2+.18)),
    ...(rear?[new THREE.Vector3(manager,2.72,-item.dims.d/2-.18)]:[]),
  ],[new THREE.Vector3(gate,y-.04,face+out*(termination.exitM+.045)),new THREE.Vector3(gate,y-.04,out*(item.dims.d/2-.12))]);
  return {socket,termination,path};
}

/** Original reference dressing at the real generic panel sockets; not an installed cable schedule. */
export function referenceRackDressing(item: CatalogItem, lookup: (id: string) => CatalogItem | undefined, detailed: boolean) {
  const layout = rackDeviceLayout(item, rackSlotMap(item, undefined, lookup), lookup);
  const jackets = new Map<CableVisualKind, THREE.BufferGeometry[]>(), sleeves: THREE.BufferGeometry[] = [], dark:THREE.BufferGeometry[]=[],optic:THREE.BufferGeometry[]=[],copper:THREE.BufferGeometry[]=[],contact:THREE.BufferGeometry[]=[];
  let ports = 0;
  for (const device of layout.devices.filter(d => d.kind === 'server')) {
    const cages = new Set<string>();
    const panel = rackDevicePortPanel(item, device, lookup);
    for (const port of panel.ports) {
      const cage = port.cage ?? port.name;
      if (cages.has(cage)) continue;
      cages.add(cage);
      const role: CableVisualKind = port.role === 'scale-out' ? 'roce' : port.role === 'storage' ? 'storage' : port.role === 'oob' ? 'oob' : 'ethernet';
      const {socket,termination,path}=referencePortLead(item,device,port,ports);
      const radius = termination.radiusM;
      const tube = cableTubeGeometry(path,radius,cableRadialSegments(detailed));
      const plug=cablePlugGeometry({socketPoint:{x:socket.x,y:socket.y,z:socket.z},rotationDeg:socket.rotationDeg,termination});
      const list = jackets.get(role) ?? []; list.push(tube,...plug.boot); jackets.set(role, list);
      sleeves.push(...plug.metal);dark.push(...plug.dark);optic.push(...plug.optic);copper.push(...plug.copper);contact.push(...plug.contact);
      ports++;
    }
  }
  const merge = (parts: THREE.BufferGeometry[]) => {
    const prepared = parts.map(g => g.index ? g.toNonIndexed() : g), result = mergeGeometries(prepared, false);
    new Set([...parts,...prepared]).forEach(g => g.dispose());
    if (!result) throw new Error('Reference cable geometry could not be combined');
    return result;
  };
  return { representation: 'generic-representative-port-patching', ports, jackets: [...jackets].map(([role, geometries]) => ({ role, geometry: merge(geometries)! })), sleeves: sleeves.length ? merge(sleeves) : null,
    hardware:[{kind:'dark',parts:dark},{kind:'optic',parts:optic},{kind:'copper',parts:copper},{kind:'contact',parts:contact}].filter(p=>p.parts.length).map(p=>({kind:p.kind,geometry:merge(p.parts)}))};
}
