import { cableViewRows, type CablePlanRow, type EnergyResult, type HydraulicResult, type PipeRun, type Project, type ProjectAnalysis } from '@aidc/core';
import { equipmentModelGroups } from '../equipmentModelGroups.ts';
import { cduReading, cduSockets, linksForRack, rackSockets } from '../portInspection.ts';
import { equipmentMatrix } from '../coords.ts';

export interface NativePort {
  center: number[];
  size: number[];
  face: 'front'|'rear'|'top';
  text: string;
}

/** Godot applies each collision envelope's world transform, so ports stay in local space.
 * Group by rack layout and index the cable plan once per interior export. */
export function nativePortMap(project:Project, analysis:ProjectAnalysis|null|undefined, hallId:string,
  runs:PipeRun[], t:(key:string)=>string, hydraulic?:HydraulicResult|null, energy?:EnergyResult|null) {
  const items=project.equipment.filter(e=>e.hallId===hallId);
  const tags=new Map(project.equipment.map(e=>[e.id,e.tag||e.id]));
  const byRack=new Map<string,CablePlanRow[]>();
  const descriptions=new Map<string,NativePort[]>();
  if(analysis)for(const row of cableViewRows(project,analysis)){
    if(row.state!=='active')continue;
    for(const id of new Set([row.fromEndpoint.equipmentId,row.toEndpoint.equipmentId])){
      const list=byRack.get(id)??[];
      list.push(row);
      byRack.set(id,list);
    }
  }
  for(const {rackMap,item,instances} of equipmentModelGroups(items,analysis)){
    if(!rackMap)continue;
    const sockets=rackSockets(item,rackMap);
    if(!sockets.length)continue;
    for(const rack of instances){
      const links=linksForRack(byRack.get(rack.id)??[],rack.id,rackMap);
      const ports=sockets.map(({lanes,device,center,rear}):NativePort=>{
        const first=lanes[0], u=device.slot.uStart;
        const lines=[tags.get(rack.id)+' · '+rackMap.unit+u+' · '+first.form.toUpperCase()+' · '+t(`ports.role.${first.role}`)];
        for(const lane of lanes){
          const attached=links.get(u+':'+lane.name);
          const speed=lane.portGbps==null?'':' · '+lane.portGbps+' Gb/s';
          const peer=attached?.map(({peer})=>(tags.get(peer.equipmentId)??peer.equipmentId)+' · '+peer.port).join(', ');
          lines.push(lane.name+speed+' → '+(peer||t(analysis?'ports.free':'ports.noPlan')));
        }
        return {center:center.toArray(),size:[first.widthM,first.heightM,.004],face:rear?'rear':'front',text:lines.join('\n')};
      });
      descriptions.set(rack.id,ports);
    }
  }
  const local=new Map(items.map(e=>[e.id,equipmentMatrix(e.position.x,e.position.y,e.rotationDeg,e.elevation).invert()]));
  for(const socket of cduSockets(items,runs)){
    const {port,equipmentId,center,radius,pipes}=socket;
    const {flow,equivalent}=cduReading(socket,hallId,hydraulic,energy);
    const lines=[tags.get(equipmentId)+' · '+t(`ports.${port.id}`),
      t('ports.flow')+' · '+(flow!=null&&Number.isFinite(flow)?flow.toFixed(2)+' L/min':'—')];
    if(port.circuit==='fws')lines.push(t('ports.equivalent'));
    if(equivalent)lines.push(equivalent.id+' · DN '+equivalent.dnMM);
    if(port.circuit==='tcs'&&!pipes.length)lines.push(t('ports.noPipe'));
    for(const pipe of pipes)lines.push(pipe.id+' · DN '+pipe.dnMM);
    const ports=descriptions.get(equipmentId)??[];
    ports.push({center:center.clone().applyMatrix4(local.get(equipmentId)!).toArray(),size:[radius*2,.035,radius*2],face:'top',text:lines.join('\n')});
    descriptions.set(equipmentId,ports);
  }
  return descriptions;
}
