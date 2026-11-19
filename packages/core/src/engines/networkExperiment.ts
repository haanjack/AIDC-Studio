import type {CableScheduleRow,EquipmentInstance} from '../model/types.ts';
import type {SwitchUnit} from './links.ts';

export interface ExperimentNode {id:string;rackId:string;hallId:string;label:string;role:'endpoint'|'leaf'|'spine'|'core';forwards?:boolean}
export interface ExperimentLink {id:string;from:string;to:string;gbps:number;fromPort:string;toPort:string}
export interface ExperimentGraph {nodes:ExperimentNode[];links:ExperimentLink[];unresolved:number}

/** Device graph of the active cable plan; no switch OS, packet forwarding or protocol behavior is inferred. */
export function buildExperimentGraph(rows:CableScheduleRow[],units:SwitchUnit[],equipment:EquipmentInstance[]):ExperimentGraph {
  const racks=new Map(equipment.map(e=>[e.id,e])),nodes=new Map<string,ExperimentNode>(),links:ExperimentLink[]=[];
  const switches=new Map(units.map(u=>[JSON.stringify([u.rackId,u.u]),u]));
  const endpoint=(end:CableScheduleRow['fromEndpoint'],forwards:boolean)=>{
    if(!end||end.port.includes('?'))return;
    const rack=racks.get(end.equipmentId);if(!rack)return;
    const n=/(?:^|:)N(\d+):/.exec(end.port),u=/^U(\d+):/.exec(end.port);
    if(!n&&!u)return;
    const address=n?`N${Number(n[1])}`:`U${Number(u![1])}`,id=JSON.stringify([rack.id,address]);
    const sw=!n&&u?switches.get(JSON.stringify([rack.id,Number(u[1])])):undefined;
    if(!nodes.has(id))nodes.set(id,{id,rackId:rack.id,hallId:rack.hallId,label:`${rack.tag} · ${address}`,role:sw?.role??'endpoint'});
    if(forwards)nodes.get(id)!.forwards=true;
    return id;
  };
  let unresolved=0;
  for(const [index,row] of rows.entries()) {
    const from=endpoint(row.fromEndpoint,row.tier==='direct'),to=endpoint(row.toEndpoint,row.tier==='direct');
    if(!from||!to){unresolved++;continue;}
    links.push({id:row.connectionKey??`${row.cableId}:${index}`,from,to,gbps:row.speedGbps??0,fromPort:row.fromEndpoint!.port,toPort:row.toEndpoint!.port});
  }
  return {nodes:[...nodes.values()].sort((a,b)=>a.label.localeCompare(b.label)),links,unresolved};
}

/** Undirected physical reachability only. A surviving path does not prove BGP, EVPN, QoS or ECMP configuration. */
export function testExperimentPath(graph:ExperimentGraph,from:string,to:string,disabledLinks:string[]=[],disabledNodes:string[]=[]) {
  const known=new Set(graph.nodes.map(n=>n.id)),nonForwarding=new Set(graph.nodes.filter(n=>n.role==='endpoint'&&!n.forwards).map(n=>n.id)),blockedNodes=new Set(disabledNodes),blockedLinks=new Set(disabledLinks);
  const path=(blocked:boolean)=>{
    if(!known.has(from)||!known.has(to)||(blocked&&(blockedNodes.has(from)||blockedNodes.has(to))))return null;
    const adjacency=new Map<string,{node:string;link:string;gbps:number}[]>();
    for(const link of graph.links){
      if(blocked&&(blockedLinks.has(link.id)||blockedNodes.has(link.from)||blockedNodes.has(link.to)))continue;
      for(const [a,b] of [[link.from,link.to],[link.to,link.from]]){const list=adjacency.get(a)??[];list.push({node:b,link:link.id,gbps:link.gbps});adjacency.set(a,list);}
    }
    const queue=[from],previous=new Map<string,{node:string;link:string;gbps:number}>(),seen=new Set([from]);
    for(let i=0;i<queue.length&&!seen.has(to);i++){
      if(queue[i]!==from&&nonForwarding.has(queue[i]))continue;
      for(const edge of adjacency.get(queue[i])??[]){
        if(seen.has(edge.node))continue;seen.add(edge.node);previous.set(edge.node,{node:queue[i],link:edge.link,gbps:edge.gbps});queue.push(edge.node);
      }
    }
    if(!seen.has(to))return null;
    const nodes=[to],links:string[]=[],speeds:number[]=[];
    for(let current=to;current!==from;){const p=previous.get(current)!;nodes.unshift(p.node);links.unshift(p.link);speeds.push(p.gbps);current=p.node;}
    return {nodes,links,bottleneckGbps:speeds.length&&speeds.every(s=>s>0)?Math.min(...speeds):null};
  };
  const linkIds=new Set(graph.links.map(l=>l.id));
  const valid=known.has(from)&&known.has(to)&&disabledLinks.every(id=>linkIds.has(id))&&disabledNodes.every(id=>known.has(id));
  return {valid,baseline:path(false),surviving:valid?path(true):null};
}
