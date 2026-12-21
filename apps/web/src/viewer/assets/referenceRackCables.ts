import {createEmptyProject,rackDeviceLayout,rackDevicePortPanel,rackDeviceSocket,rackSlotMap,rackCableLeadSeed,rearManagementPlug,type CatalogItem,type RackCableGroup} from '@aidc/core';
import {physicalRackJackets,RACK_CABLE_GEOMETRY_MODEL} from '../physicalRackJackets.ts';
import {physicalJacketPath} from '../cableGeometry.ts';
import type {CableVisualKind} from '../cableAppearance.ts';
import {REFERENCE_ROOM,REFERENCE_TRAY_HEIGHT_M} from './referenceAisle.ts';

/** A representative population at catalog sockets, not an installed cable
 * schedule. Share the project's seed, side-return and roof packing algorithms;
 * keep the upstream tray handoff explicitly unbound. */
export function referenceRackCablePlan(item:CatalogItem,lookup:(id:string)=>CatalogItem|undefined){
  const project=createEmptyProject();
  const hall={...project.halls[0],id:'reference-hall',clearHeight:REFERENCE_ROOM.max[1],trayHeight:REFERENCE_TRAY_HEIGHT_M};
  const rack={id:'reference-rack',catalogId:item.id,hallId:hall.id,tag:'REFERENCE',position:{x:0,y:0},rotationDeg:0 as const};
  project.halls=[hall];project.equipment=[rack];project.catalogExtensions=[item];
  const layout=rackDeviceLayout(item,rackSlotMap(item,undefined,lookup),lookup);
  const sources=[];
  for(const device of layout.devices.filter(d=>d.kind==='server')){
    const cages=new Set<string>();
    for(const port of rackDevicePortPanel(item,device,lookup).ports){
      const cage=port.cage??port.name;if(cages.has(cage))continue;cages.add(cage);
      const socket=rackDeviceSocket(device,port),side=port.x<0?-1:1,face=port.face==='rear'?-1:1;
      const termination=rearManagementPlug({form:port.form,attachment:port.form==='rj45'?'rj45' as const:'optic' as const,fibre:port.form==='rj45'?'none' as const:'mpo' as const,exitM:port.form==='rj45'?.032:.064,radiusM:port.form==='rj45'?.0025:.0022,logicalLanes:port.logicalLanes??1,basis:'generic' as const},item,device,port);
      const socketPoint={x:socket.x,y:socket.y,z:socket.z};
      const seed=rackCableLeadSeed({rack,dims:item.dims,socketPoint,portX:port.x,rotationDeg:socket.rotationDeg,exitM:termination.exitM,sideExitM:termination.sideExitM,sideSign:side,entryZ:item.dims.h+.12});
      const anchor={x:0,y:face*(item.dims.d/2+.18),z:REFERENCE_TRAY_HEIGHT_M-.10};
      const group:RackCableGroup={rackId:rack.id,uStart:device.slot.uStart,uEnd:device.slot.uEnd,label:device.slot.label,ports:1,points:[seed.port,seed.out,seed.sag,seed.side,seed.top,{...anchor,z:seed.top.z},anchor],leadGuides:seed.leadGuides,fabricKey:port.role,fabric:port.role,port:`U${device.slot.uStart}:${port.name}`,deviceEnvelope:{centerZ:device.centerM,heightM:device.heightM},connectedToRoute:false,rotationDeg:socket.rotationDeg,routing:'overhead',socketPoint,termination};
      const role:CableVisualKind=port.role==='scale-out'?'roce':port.role==='storage'?'storage':port.role==='oob'?'oob':'ethernet';
      sources.push({device,port,socket,group,role});
    }
  }
  const jackets=[...physicalRackJackets(project,sources.map(s=>s.group)).values()];
  const bySocket=new Map(jackets.map(j=>[JSON.stringify([j.group.socketPoint,j.group.termination.form]),j]));
  const leads=sources.map(source=>{
    const jacket=bySocket.get(JSON.stringify([source.group.socketPoint,source.group.termination.form]))!;
    return {...source,jacket,path:physicalJacketPath(jacket)};
  });
  const record={schema:'aidc.reference-patching/1',geometryModel:RACK_CABLE_GEOMETRY_MODEL,seed:'shared-rack-lead',representation:'generic-representative-port-patching',ports:leads.length,unboundCollectors:jackets.length,collectorHandoff:'unbound-representative-route',terminationBasis:'generic-reference-optic-or-copper',managerOverflows:jackets.filter(j=>!j.managerFits).length,serviceOverflows:jackets.filter(j=>j.serviceFits===false).length,roofOverflows:jackets.filter(j=>!j.roofFits).length};
  return {project,leads,record};
}
