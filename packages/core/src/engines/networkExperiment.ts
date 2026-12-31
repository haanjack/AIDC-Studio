import type {CableScheduleRow,EquipmentInstance,CatalogItem,NetworkTrafficTimePoint} from '../model/types.ts';
import type {SwitchUnit} from './links.ts';

export interface ExperimentNode {id:string;rackId:string;hallId:string;label:string;role:'endpoint'|'leaf'|'spine'|'core';forwards?:boolean;unit?:SwitchUnit}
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
    if(!nodes.has(id))nodes.set(id,{id,rackId:rack.id,hallId:rack.hallId,label:`${rack.tag} · ${address}`,role:sw?.role??'endpoint',unit:sw});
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

export interface ExperimentGroup {
  id: string;
  hallId: string;
  role: ExperimentNode['role'];
  scope: 'hall' | 'shared' | 'su' | 'pod' | 'rack';
  label: string;
  definition: string;
  podId?: string;
  /** Actual downstream pods for a shared leaf group. */
  servedPods?: string[];
  members: ExperimentNode[];
  racks: Set<string>;
}
export interface LinkTotals {
  count: number;
  active: number;
  ratedGbps: number | null;
  activeGbps: number | null;
}

function totals(): LinkTotals {
  return {count: 0, active: 0, ratedGbps: 0, activeGbps: 0};
}

function addLink(sum: LinkTotals, speed: number, active: boolean) {
  const known = Number.isFinite(speed) && speed > 0;
  sum.count++;
  sum.ratedGbps = known && sum.ratedGbps !== null ? sum.ratedGbps + speed : null;
  if (active) {
    sum.active++;
    sum.activeGbps = known && sum.activeGbps !== null ? sum.activeGbps + speed : null;
  }
}

/** Partition the cable plan once, independently of the selected path and failure state.
 * A shared switch rack can have a pod address without belonging to that pod's SU. */
export function groupExperiment(graph: ExperimentGraph, equipment: EquipmentInstance[], level: 'hall'|'pod'|'unit'|'rack', collapseBackbone = false) {
  const racks = new Map(equipment.map(e => [e.id,e]));
  const groups = new Map<string,ExperimentGroup>();
  const membership = new Map<string,ExperimentGroup>();
  const ports = new Map(graph.nodes.map(n => [n.id, [] as ExperimentLink[]]));
  const endpoints = new Map(graph.nodes.filter(n => n.role === 'endpoint').map(n => [n.id, racks.get(n.rackId)]));
  for (const link of graph.links) {
    ports.get(link.from)?.push(link);
    if (link.to !== link.from) ports.get(link.to)?.push(link);
  }
  for (const node of graph.nodes) {
    let rack = racks.get(node.rackId);
    // A Clos leaf group can span supply pods. Use its attached servers to find
    // logical ownership, retaining the mounted rack for inventory and rack views.
    let sharedLeaf = false;
    let servedPods: string[] | undefined;
    if (node.role === 'leaf' && (level === 'unit' || level === 'pod')) {
      const pods = new Set<string>();
      let first: EquipmentInstance | undefined;
      for (const l of ports.get(node.id)!) {
        const peer = endpoints.get(l.from === node.id ? l.to : l.from);
        if (!peer || peer.hallId !== node.hallId) continue;
        first ??= peer;
        if (peer.podId) pods.add(peer.podId);
        if (peer.podId !== first.podId || (level === 'unit' &&
          (peer.meta?.suInstance !== first.meta?.suInstance || peer.meta?.suDefinitionId !== first.meta?.suDefinitionId))) sharedLeaf = true;
      }
      if (sharedLeaf) servedPods = [...pods].sort();
      else if (first?.podId || first?.meta?.suInstance) rack = first;
    }
    const instance = rack?.meta?.suInstance;
    const definition = String(rack?.meta?.suDefinitionId ?? '');
    let scope: ExperimentGroup['scope'] = 'hall';
    let label = '';
    const upper = node.role === 'spine' || node.role === 'core';
    if (level === 'rack' && !(upper && collapseBackbone)) {
      scope = 'rack';
      label = rack?.tag || node.rackId;
    } else if (level !== 'hall') {
      const tagged = typeof instance === 'number' && Number.isInteger(instance) && instance > 0;
      // A shared core can occupy spare slots in an SU rack. Its rack address is
      // physical inventory, not the scope of the network it serves.
      if (sharedLeaf || (upper && (level === 'rack' || !tagged || (node.unit && !node.unit.podId)))) {
        scope = 'shared';
      } else if (level === 'unit' && tagged) {
        scope = 'su';
        label = 'SU ' + instance;
      } else if (rack?.meta?.suShared || rack?.meta?.sharedService) {
        scope = 'shared';
      } else if (rack?.podId) {
        scope = 'pod';
        label = rack.podId;
      }
    }
    const podId = scope === 'su' || scope === 'pod' ? rack?.podId : undefined;
    const identity = scope === 'rack' ? node.rackId : sharedLeaf ? [node.unit?.podId, servedPods] : label;
    const id = JSON.stringify([node.hallId,node.role,scope,podId,scope === 'su' ? definition : '',identity]);
    let group = groups.get(id);
    if (!group) {
      group = {id,hallId:node.hallId,role:node.role,scope,label,definition,podId,servedPods,members:[],racks:new Set()};
      groups.set(id,group);
    }
    group.members.push(node);
    group.racks.add(node.rackId);
    membership.set(node.id,group);
  }
  return { groups:[...groups.values()], membership, ports };
}

/** Count distinct attached hosts separately from parallel NIC lanes and spine links.
 * A host is live on this leaf while at least one of its access links is online. */
export function leafConnections(graph: ExperimentGraph, offline: ReadonlySet<string>) {
  const roles = new Map(graph.nodes.map(n => [n.id, n.role]));
  const leaves = new Map(graph.nodes.filter(n => n.role === 'leaf').map(n => [n.id, {
    hosts: new Set<string>(), liveHosts: new Set<string>(), uplinks: 0, liveUplinks: 0,
  }]));
  for (const link of graph.links) {
    const fromLeaf = leaves.has(link.from);
    const leaf = leaves.get(fromLeaf ? link.from : link.to);
    if (!leaf) continue;
    const peer = fromLeaf ? link.to : link.from;
    const active = !offline.has(link.id);
    if (roles.get(peer) === 'endpoint') {
      leaf.hosts.add(peer);
      if (active) leaf.liveHosts.add(peer);
    } else if (roles.get(peer) === 'spine') {
      leaf.uplinks++;
      if (active) leaf.liveUplinks++;
    }
  }
  return leaves;
}

export interface ExperimentBundle extends LinkTotals {from: string; to: string; onPath: boolean}

/** Count each physical cable once, including parallel and intra-group links.
 * Link rates are one-way nameplate capacity, independent of the reachability test. */
export function experimentImpact(graph: ExperimentGraph, membership: Map<string,ExperimentGroup>,
  failedNode: string, failedLink: string | ReadonlySet<string>, path: readonly string[]) {
  const bundles = new Map<string,ExperimentBundle>();
  const all = totals(), uplinks = totals();
  const offline = new Set<string>(), highlighted = new Set(path);
  for (const link of graph.links) {
    const a = membership.get(link.from)!, b = membership.get(link.to)!;
    const cut = typeof failedLink === 'string' ? link.id === failedLink : failedLink.has(link.id);
    const active = !cut && link.from !== failedNode && link.to !== failedNode;
    if (!active) offline.add(link.id);
    addLink(all,link.gbps,active);
    if ((a.role === 'leaf' && b.role === 'spine') || (a.role === 'spine' && b.role === 'leaf'))
      addLink(uplinks,link.gbps,active);
    const key = JSON.stringify([a.id,b.id].sort());
    let bundle = bundles.get(key);
    if (!bundle) {
      bundle = {...totals(),from:a.id,to:b.id,onPath:false};
      bundles.set(key,bundle);
    }
    addLink(bundle,link.gbps,active);
    if (highlighted.has(link.id)) bundle.onPath = true;
  }
  return {all,uplinks,bundles:[...bundles.values()],offline};
}

/** Physical links in the workload pool. Walk up the tiers only, so shared spines
 * do not pull the hosts of another pool into a workload. */
export function workloadLinks(graph: ExperimentGraph, rackIds: readonly string[], participants?: ReadonlySet<string>) {
  const racks = new Set(rackIds);
  const tiers = ['endpoint','leaf','spine','core'] as const;
  const nodes = new Map(graph.nodes.map(n=>[n.id,n]));
  const active = new Set(graph.nodes.filter(n=>n.role==='endpoint' && racks.has(n.rackId) && (!participants || participants.has(n.id))).map(n=>n.id));
  const links = new Map<string,typeof tiers[number]>();
  for (const tier of tiers) {
    for (const link of graph.links) {
      const a = nodes.get(link.from)!, b = nodes.get(link.to)!;
      if (a.role!==tier && b.role!==tier) continue;
      if (a.role===tier && b.role===tier) {
        if (active.has(a.id) && active.has(b.id)) links.set(link.id,tier);
        continue;
      }
      const [upper,lower] = a.role===tier ? [a,b] : [b,a];
      if (tiers.indexOf(lower.role)<tiers.indexOf(tier) && active.has(lower.id)) {
        active.add(upper.id);
        links.set(link.id,tier);
      }
    }
  }
  return {nodes:active,links};
}

/** Preserve port numbers and existing line rates. A capacity check cannot
 * certify optical modules, firmware or transport interoperability. */
export function replacementFit(node:ExperimentNode, links:ExperimentLink[], candidate:CatalogItem) {
  const sw = candidate.switch, unit = node.unit;
  if (!unit || !sw) return false;
  if (candidate.id===unit.catalogId) return true;
  if (sw.role!=='any' && sw.role!==unit.role) return false;
  if (sw.ports<links.length || sw.portGbps!==unit.portGbps) return false;
  return links.every(link=>{
    const port = link.from===node.id ? link.fromPort : link.toPort;
    const n = /:P(\d+)$/.exec(port);
    return !!n && Number(n[1])<=sw.ports && link.gbps>0 && link.gbps<=sw.portGbps;
  });
}

/** Compare constant offered load against the remaining physical capacity.
 * This is a tier-wide pressure estimate, not a prediction of ECMP or throughput. */
export function workloadCapacity(graph:ExperimentGraph, scope:ReturnType<typeof workloadLinks>, offline:Set<string>) {
  const capacity = {leaf:totals(),spine:totals(),core:totals()};
  for (const l of graph.links) {
    const tier=scope.links.get(l.id);
    if (tier && tier!=='endpoint') addLink(capacity[tier],l.gbps,!offline.has(l.id));
  }
  return capacity;
}

export function workloadFrame(point:NetworkTrafficTimePoint, capacity:ReturnType<typeof workloadCapacity>) {
  function measure(tier:keyof typeof capacity) {
    const {ratedGbps,activeGbps}=capacity[tier];
    const utilization=point[`${tier}Utilization`];
    return {
      demand:point[`${tier}GBps`], utilization,
      projected: ratedGbps && activeGbps ? utilization*ratedGbps/activeGbps : null,
    };
  }
  return {leaf:measure('leaf'),spine:measure('spine'),core:measure('core')};
}

/** A rail is defined by the installed leaf, not by a host name or by a port-number guess.
 * Shared spine/core segments remain reachable but are never counted as dedicated uplinks. */
export function railTopology(graph:ExperimentGraph) {
  const nodes=new Map(graph.nodes.map(n=>[n.id,n]));
  const byLeaf=new Map<string,string>();
  const rails=new Map<string,{rail:number;plane?:number;leaves:Set<string>;hosts:Set<string>;access:Map<string,string>;links:Set<string>;uplinks:Set<string>}>();
  for(const n of graph.nodes) {
    const unit=n.unit;
    if(n.role!=='leaf'||unit?.rail===undefined||unit.fabricKey!=='scale-out')continue;
    const key=JSON.stringify([unit.plane,unit.rail]);
    byLeaf.set(n.id,key);
    if(!rails.has(key))rails.set(key,{rail:unit.rail,plane:unit.plane,leaves:new Set(),hosts:new Set(),access:new Map(),links:new Set(),uplinks:new Set()});
    rails.get(key)!.leaves.add(n.id);
  }
  for(const link of graph.links) {
    for(const [id,peer] of [[link.from,link.to],[link.to,link.from]]) {
      const rail=rails.get(byLeaf.get(id)??'');
      if(!rail||nodes.get(peer)?.role==='leaf')continue;
      rail.links.add(link.id);
      if(nodes.get(peer)?.role==='endpoint'){rail.hosts.add(peer);rail.access.set(link.id,peer);}
      if(nodes.get(peer)?.role==='spine')rail.uplinks.add(link.id);
    }
  }
  const options=[...rails].sort(([,a],[,b])=>(a.plane??0)-(b.plane??0)||a.rail-b.rail);
  function select(key:string,plane?:number):ExperimentGraph {
    const rail=rails.get(key);
    if(!rail && plane===undefined)return graph;
    const chosen=rail?[rail]:options.filter(([,r])=>(r.plane??0)===plane).map(([,r])=>r);
    if(!chosen.length)return graph;
    const included=new Set<string>();
    for(const r of chosen)for(const id of r.leaves)included.add(id);
    const wired=rail?rail.links:new Set(chosen.flatMap(r=>[...r.links]));
    for(const l of graph.links)if(wired.has(l.id)){included.add(l.from);included.add(l.to);}
    const links=graph.links.filter(l=>{
      if(wired.has(l.id))return true;
      for(const [a,b] of [[l.from,l.to],[l.to,l.from]]) {
        if(included.has(a)&&nodes.get(a)?.role==='spine'&&nodes.get(b)?.role==='core'){
          included.add(b);
          return true;
        }
      }
      return false;
    });
    return {nodes:graph.nodes.filter(n=>included.has(n.id)),links,unresolved:graph.unresolved};
  }
  const speeds=new Map(graph.links.map(l=>[l.id,l.gbps]));
  function availability(offline:Set<string>) {
    return options.map(([key,r])=>{
      const hosts=new Set<string>();
      for(const [link,host] of r.access)if(!offline.has(link))hosts.add(host);
      const access=totals(), uplink=totals();
      for(const id of r.access.keys())addLink(access,speeds.get(id)!,!offline.has(id));
      for(const id of r.uplinks)addLink(uplink,speeds.get(id)!,!offline.has(id));
      return {key,r,hosts:hosts.size,up:uplink.active,access,uplink};
    });
  }
  return {options,select,availability};
}

function fraction(t:LinkTotals) {
  if(t.active===t.count)return 1;
  if(!t.active)return 0;
  return t.ratedGbps&&t.activeGbps!==null?t.activeGbps/t.ratedGbps:null;
}

/** A synchronous step waits on the slowest participating host. Assume traffic
 * can move across that host's remaining NICs. Use the busiest loss fraction
 * among surviving leaf uplink groups, and pooled capacity at the shared core.
 * The workload specifies a rack pool, not a rank-to-host placement. */
export function workloadBottleneck(graph:ExperimentGraph,scope:ReturnType<typeof workloadLinks>,
  offline:ReadonlySet<string>,capacity:Record<'leaf'|'spine'|'core',LinkTotals>) {
  const roles=new Map(graph.nodes.map(n=>[n.id,n.role]));
  const hosts=new Map<string,LinkTotals>(), leaves=new Map<string,LinkTotals>();
  const liveLeaves=new Set<string>();
  for(const l of graph.links) {
    const tier=scope.links.get(l.id);
    if(tier!=='leaf'&&tier!=='spine')continue;
    const [lower,upper]=roles.get(l.to)===tier?[l.from,l.to]:[l.to,l.from];
    if(roles.get(lower)===tier)continue;
    const active=!offline.has(l.id);
    if(tier==='leaf'&&active)liveLeaves.add(upper);
    const map=tier==='leaf'?hosts:leaves;
    const t=map.get(lower)??{active:0,count:0,activeGbps:0,ratedGbps:0};
    addLink(t,l.gbps,active);
    map.set(lower,t);
  }
  function worst(groups:Map<string,LinkTotals>,eligible?:Set<string>) {
    let min:number|null=1;
    for(const [id,t] of groups) {
      if(eligible&&!eligible.has(id))continue;
      const f=fraction(t);
      if(f===0)return 0;
      min=f===null||min===null?null:Math.min(min,f);
    }
    return min;
  }
  return {leaf:worst(hosts),spine:worst(leaves,liveLeaves),core:fraction(capacity.core)};
}
