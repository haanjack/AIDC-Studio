import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { type CatalogItem } from '@aidc/core';
import type { CableVisualKind } from '../cableAppearance.ts';
import { cableTubeGeometry,cableRadialSegments } from '../cableGeometry.ts';
import { cablePlugGeometry } from '../cablePlugGeometry.ts';
import {referenceRackCablePlan} from './referenceRackCables.ts';

/** Original reference dressing at the real generic panel sockets; not an installed cable schedule. */
export function referenceRackDressing(item: CatalogItem, lookup: (id: string) => CatalogItem | undefined, detailed: boolean) {
  const plan=referenceRackCablePlan(item,lookup);
  const jackets = new Map<CableVisualKind, THREE.BufferGeometry[]>(), sleeves: THREE.BufferGeometry[] = [], dark:THREE.BufferGeometry[]=[],optic:THREE.BufferGeometry[]=[],copper:THREE.BufferGeometry[]=[],contact:THREE.BufferGeometry[]=[];
  let ports = 0;
  for (const {role,socket,group,path} of plan.leads) {
      const {termination}=group;
      const radius = termination.radiusM;
      const tube = cableTubeGeometry(path,radius,cableRadialSegments(detailed));
      const plug=cablePlugGeometry({socketPoint:{x:socket.x,y:socket.y,z:socket.z},rotationDeg:socket.rotationDeg,termination});
      const list = jackets.get(role) ?? []; list.push(tube,...plug.boot); jackets.set(role, list);
      sleeves.push(...plug.metal);dark.push(...plug.dark);optic.push(...plug.optic);copper.push(...plug.copper);contact.push(...plug.contact);
      ports++;
  }
  const merge = (parts: THREE.BufferGeometry[]) => {
    const prepared = parts.map(g => g.index ? g.toNonIndexed() : g), result = mergeGeometries(prepared, false);
    new Set([...parts,...prepared]).forEach(g => g.dispose());
    if (!result) throw new Error('Reference cable geometry could not be combined');
    return result;
  };
  return { representation: 'generic-representative-port-patching', ports,record:plan.record, jackets: [...jackets].map(([role, geometries]) => ({ role, geometry: merge(geometries)! })), sleeves: sleeves.length ? merge(sleeves) : null,
    hardware:[{kind:'dark',parts:dark},{kind:'optic',parts:optic},{kind:'copper',parts:copper},{kind:'contact',parts:contact}].filter(p=>p.parts.length).map(p=>({kind:p.kind,geometry:merge(p.parts)}))};
}
