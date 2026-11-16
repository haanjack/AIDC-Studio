import * as THREE from 'three';
import {mergeGeometries} from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {rackCableGroups,type Project,type ProjectAnalysis,type RackCableGroup} from '@aidc/core';
import {cablePlugGeometry,PLUGGABLE_EXTERIOR_MODEL} from './cablePlugGeometry.ts';
import {PORT_HARDWARE_COLORS} from './portHardwareMaterial.ts';
import {CABLE_APPEARANCE,cableAppearance,cableVisualKind,type CablePalette} from './cableAppearance.ts';

export interface PortHardwareBatch {
  kind: keyof ReturnType<typeof cablePlugGeometry>;
  geometry: THREE.BufferGeometry;
  color: string;
  matrices: Float32Array;
  count: number;
  exterior: {schema:'aidc.pluggable-exterior/1';geometryModel:string;form:RackCableGroup['termination']['form'];attachment:RackCableGroup['termination']['attachment'];fibre:RackCableGroup['termination']['fibre'];basis:'generic'};
}
/** One shared connector mesh per physical form/material; no per-port geometry copies.
 * The active cable plan determines occupancy. Empty/unknown cages are never filled with invented optics.
 */
export function portHardwareInstances(groups: RackCableGroup[],scaleOutFabric: Project['network']['scaleOut']['fabric'],palette:CablePalette=CABLE_APPEARANCE) {
  const templates=new Map<string,ReturnType<typeof cablePlugGeometry>>();
  const batches=new Map<string,{kind:PortHardwareBatch['kind'];parts:THREE.BufferGeometry[];color:string;matrices:number[];exterior:PortHardwareBatch['exterior']}>();
  const occupied=new Set<string>(),matrix=new THREE.Matrix4();
  let opticalModules=0,unknown=0;
  for(const group of groups) {
    const socketKey=JSON.stringify([group.rackId,group.socketPoint,group.termination.form]);
    if(occupied.has(socketKey))continue;
    occupied.add(socketKey);
    if(group.termination.attachment==='unknown'){unknown++;continue;}
    if(group.termination.attachment==='optic')opticalModules++;
    const shapeKey=JSON.stringify(group.termination);
    if(!templates.has(shapeKey))templates.set(shapeKey,cablePlugGeometry({...group,socketPoint:{x:0,y:0,z:0},rotationDeg:0}));
    const template=templates.get(shapeKey)!;
    matrix.makeRotationY(group.rotationDeg*Math.PI/180);
    matrix.setPosition(group.socketPoint.x,group.socketPoint.z,-group.socketPoint.y);
    for(const kind of Object.keys(template) as PortHardwareBatch['kind'][]) {
      if(!template[kind].length)continue;
      const color=kind==='boot'?palette[cableVisualKind(group.fabric,group.fabricKey,scaleOutFabric)].color:PORT_HARDWARE_COLORS[kind];
      const key=JSON.stringify([shapeKey,kind,color]);
      const {form,attachment,fibre}=group.termination;
      const batch=batches.get(key)??{kind,parts:template[kind],color,matrices:[],exterior:{schema:'aidc.pluggable-exterior/1',geometryModel:PLUGGABLE_EXTERIOR_MODEL,form,attachment,fibre,basis:'generic'}};
      batch.matrices.push(...matrix.elements);batches.set(key,batch);
    }
  }
  const merged=new Map<THREE.BufferGeometry[],THREE.BufferGeometry>();
  const result:PortHardwareBatch[]=[];
  for(const batch of batches.values()) {
    if(!merged.has(batch.parts)){const geometry=mergeGeometries(batch.parts,false);if(geometry)merged.set(batch.parts,geometry);}
    const geometry=merged.get(batch.parts);if(!geometry)continue;
    result.push({kind:batch.kind,geometry,color:batch.color,matrices:new Float32Array(batch.matrices),count:batch.matrices.length/16,exterior:batch.exterior});
  }
  for(const template of templates.values())for(const parts of Object.values(template))for(const geometry of parts)geometry.dispose();
  return {batches:result,opticalModules,unknown,endpoints:occupied.size-unknown};
}
export function buildRackPortHardware(project:Project,analysis:ProjectAnalysis,hallId:string,options:{connectionKey?:string;rackIds?:string[]}={}) {
  // Hardware needs socket locations, not an additional cable-tray route calculation.
  const detail=!!options.connectionKey||!!options.rackIds?.length;
  const view=rackCableGroups(project,analysis,hallId,{...options,detail:true,limit:detail?1024:65536,portsOnly:true});
  const instances=portHardwareInstances(view.groups,project.network.scaleOut.fabric,cableAppearance(project,hallId));
  return {...instances,unknown:view.unknown+instances.unknown,omitted:view.omitted};
}
export function disposePortHardware(batches:PortHardwareBatch[]) {
  for(const geometry of new Set(batches.map(batch=>batch.geometry)))geometry.dispose();
}
