import {buildIpPlan,buildSwitchUnits,cableViewRows,rackCableEnds,rackSlotMap,rackDeviceLayout,rackDeviceIdentity,NODE_SPECS,resolveCatalog,type Project,type ProjectAnalysis,type InfrastructureObservation} from '@aidc/core';

/** Shared plans are expensive; opening another rack reuses the current project/analysis snapshot. */
const cache=new WeakMap<ProjectAnalysis,{project:Project;value:ReturnType<typeof buildContext>}>();
function buildContext(project:Project,analysis:ProjectAnalysis){return {ip:buildIpPlan(project,analysis),switches:buildSwitchUnits(project,analysis),rows:cableViewRows(project,analysis)};}
export function resourceContext(project:Project,analysis:ProjectAnalysis){let entry=cache.get(analysis);if(!entry||entry.project!==project){entry={project,value:buildContext(project,analysis)};cache.set(analysis,entry);}return entry.value;}

export function resourceDetail(project:Project,analysis:ProjectAnalysis| null,equipmentId:string,unit?:number,deviceKey?:string){
 const equipment=project.equipment.find(e=>e.id===equipmentId);if(!equipment)return null;
 const catalog=resolveCatalog(project),item=catalog.items.get(equipment.catalogId);if(!item)return null;
 const load=analysis?.network.rackLoads?.find(l=>l.rackId===equipmentId);
 const map=item.category.endsWith('-rack')?rackSlotMap(item,load?.switches,id=>catalog.items.get(id),{ruCapacity:load?.ruCapacity}):undefined;
 const layout=map?rackDeviceLayout(item,map,id=>catalog.items.get(id),equipmentId):undefined;
 const slots=map?.slots.filter(s=>!['blank','reserved','stiffener','cable-manager'].includes(s.category)&&!layout?.depthIssues.some(issue=>issue.slot===s))??[];
 const slot=slots.find(s=>deviceKey?rackDeviceIdentity(equipmentId,s).key===deviceKey:s.uStart===unit),context=analysis?resourceContext(project,analysis):null;
 const deviceItem=slot?.catalogId?catalog.items.get(slot.catalogId):undefined;
 const nodeSpec=slot?.componentRef?NODE_SPECS.find(n=>n.id===slot.componentRef):undefined;
 const selectedDevice=layout?.devices.find(d=>d.slot===slot);
 const deviceId=slot?`${equipment.id}-U${slot.uStart}`:equipment.id;
 const switches=context?.switches.filter(s=>s.rackId===equipmentId&&(!slot||s.u===slot.uStart))??[];
 const deviceIds=new Set(slot?[deviceId]:[equipment.id,...(map?.slots.map(s=>`${equipment.id}-U${s.uStart}`)??[])]);
 const ip=context?.ip,base=`H${project.halls.findIndex(h=>h.id===equipment.hallId)+1}.${equipment.tag}`,alias=slot?`${base}-U${slot.uStart}`:base;
 const matches=(id:string)=>deviceIds.has(id)||id===alias||id.startsWith(alias+':')||(!slot&&id.startsWith(base+'-U'));
 const addresses=ip?[
  ...ip.hosts.filter(h=>matches(h.nodeId)).map(h=>({device:h.nodeId,port:h.nic,ip:h.ip,ipv6:h.ipv6,vlan:h.vlan,gw:h.gw})),
  ...ip.oob.filter(o=>matches(o.deviceId)).map(o=>({device:o.deviceId,port:'OOB',ip:o.ip,ipv6:o.ipv6,vlan:undefined,gw:o.gw})),
  ...ip.loopbacks.filter(o=>deviceIds.has(o.deviceId)).map(o=>({device:o.deviceId,port:'Loopback',ip:o.ip,ipv6:o.ipv6,vlan:undefined,gw:undefined})),
 ]:[];
 const connections=(context?.rows??[]).filter(r=>r.state==='active'&&(r.fromEndpoint.equipmentId===equipmentId||r.toEndpoint.equipmentId===equipmentId)).flatMap(row=>{
  const local=[row.fromEndpoint,row.toEndpoint].flatMap((endpoint,i)=>{
   if(endpoint.equipmentId!==equipmentId)return [];
   if(slot&&analysis&&rackCableEnds(project,analysis,row)[i].slot?.uStart!==slot.uStart)return [];
   const peer=i===0?row.toEndpoint:row.fromEndpoint;
   return [{row,port:endpoint.port,peer,peerTag:project.equipment.find(e=>e.id===peer.equipmentId)?.tag??peer.equipmentId}];
  });return local;
 });
 return {equipment,item,load,map,slots,slot,layout,selectedDevice,nodeSpec,deviceItem,deviceId,switches,addresses,connections,asns:ip?.asns.filter(a=>deviceIds.has(a.deviceId))??[]};
}
/** Latest per metric AND data kind. A synthetic upload never replaces an unspecified-source reading. */
export function latestResourceObservations(observations:InfrastructureObservation[],assetId:string){
 const latest=new Map<string,InfrastructureObservation>();
 for(const o of observations){if(o.assetId!==assetId)continue;const key=o.metric+':'+(o.dataKind??'unspecified'),prior=latest.get(key);if(!prior||Date.parse(o.observedAt)>Date.parse(prior.observedAt))latest.set(key,o);}
 return [...latest.values()].sort((a,b)=>a.metric.localeCompare(b.metric));
}
