import type {Project,ProjectAnalysis} from '../model/types.ts';
import {buildCableSchedule,buildSwitchUnits} from '../engines/links.ts';
/** Vendor-independent physical graph. No NOS images, device configurations or protocol-emulation claims. */
export function exportPhysicalTopology(project:Project,analysis:ProjectAnalysis) {
 const rows=buildCableSchedule(project,analysis),units=buildSwitchUnits(project,analysis);
 const equipment=new Map(project.equipment.map(e=>[e.id,e])),ports=new Map<string,Set<string>>();
 const unitsByRack=new Map<string,typeof units>();
 for(const u of units){let list=unitsByRack.get(u.rackId);if(!list){list=[];unitsByRack.set(u.rackId,list);}list.push(u);}
 const links=rows.filter(r=>r.fromEndpoint&&r.toEndpoint&&equipment.has(r.fromEndpoint.equipmentId)&&equipment.has(r.toEndpoint.equipmentId)&&!r.fromEndpoint.port.includes('?')&&!r.toEndpoint.port.includes('?')).map(r=>{
  for(const e of [r.fromEndpoint!,r.toEndpoint!]){const set=ports.get(e.equipmentId)??new Set<string>();set.add(e.port);ports.set(e.equipmentId,set);}
  return {id:r.connectionKey??r.cableId,label:r.cableId,from:r.fromEndpoint!,to:r.toEndpoint!,fabric:r.fabricKey,tier:r.tier,speedGbps:r.speedGbps,cableTypeId:r.cableTypeId,lengthM:r.lengthM};
 });
 return {schema:'aidc.topology/1' as const,scope:'physical-planning' as const,units:'m' as const,projectId:project.id,notes:['Physical ports and connections only. Device configuration and protocol simulation require a separate adapter.'],unresolvedConnections:rows.length-links.length,
  nodes:[...ports].map(([id,ports])=>{const e=equipment.get(id)!;return {id,name:e.tag,hallId:e.hallId,catalogId:e.catalogId,position:e.position,ports:[...ports].sort(),devices:(unitsByRack.get(id)??[]).map(u=>({id:u.id,u:u.u,role:u.role,fabric:u.fabricKey,catalogId:u.catalogId,ports:u.ports,portGbps:u.portGbps}))};}),links};
}
