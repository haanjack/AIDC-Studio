import {TrafficStroke} from './TrafficStroke.tsx';
import {amdHall} from './SwitchPicker.tsx';
import {useLayoutEffect, useMemo, useRef, useState, type ReactNode} from 'react';
import {createPortal} from 'react-dom';
import {
  buildCableSchedule,buildSwitchUnits,leafConnections,railTopology,buildExperimentGraph,findCatalogItem,
  experimentImpact, groupExperiment, testExperimentPath,type ProjectAnalysis,
  type ExperimentGraph, type ExperimentGroup, type ExperimentNode, type Project,
} from '@aidc/core';
import {useT, type Translator} from '../i18n/index.ts';
import {useApp} from '../store/appStore.ts';
import {ServerControl,FaultControls,FaultSummary,TrainingHistory,LoadSummary,ReplayBar,SwitchService,useNetworkReplay,type LiveTraffic,type Swap} from './NetworkReplay.tsx';
import {fmtInt,fmtNum,fmtPct} from '../app/format.ts';
import {openReports} from '../app/reportsNav.ts';
import {useCableFocus} from '../app/cablingNav.ts';
import {SearchField, Select} from '../ui/controls.tsx';
import {useModal} from '../ui/useModal.ts';
import {branchPages} from './networkBranches.ts';
import {NetworkWiring} from './NetworkWiring.tsx';
import {address,unitWiring} from './wiringLayout.ts';
import './connectivityStudy.css';

type Level = Parameters<typeof groupExperiment>[2];
type Impact = ReturnType<typeof experimentImpact>;
type Path = ReturnType<typeof testExperimentPath>['baseline'];
const tiers = ['core','spine','leaf','endpoint'] as const;
const rate = (value:number|null) => value === null ? '—' : value >= 1000 ? fmtNum(value/1000)+' Tb/s' : fmtNum(value)+' Gb/s';
const spread = (counts:number[]) => {
  const min=Math.min(...counts), max=Math.max(...counts);
  return min===max?fmtInt(min):fmtInt(min)+'–'+fmtInt(max);
};
const areaKey=(g:ExperimentGroup)=>JSON.stringify([g.hallId,g.podId,g.definition,g.label]);

function Expanded({close,children}:{close:()=>void; children:ReactNode}) {
  const ref = useRef<HTMLDivElement>(null);
  const t = useT();
  useModal(ref,close);
  return createPortal(<div className="net-expanded" ref={ref} role="dialog" aria-modal="true"
    aria-label={t('network.map.title')}>{children}</div>,document.body);
}

const podName=(id?:string)=>id?.replace(/^pod-(\d+)$/i,'Pod $1');
function groupName(group:ExperimentGroup, project:Project, t:Translator) {
  const hall = project.halls.find(h=>h.id===group.hallId)?.name || group.hallId;
  const units = project.scalableUnits?.filter(s=>s.hallId===group.hallId) ?? [];
  const unit = units.length>1 && group.scope==='su' ? units.find(s=>s.id===group.definition)?.name : '';
  const shared=group.servedPods?.length===2?group.servedPods.map(podName).join(' + '):t('network.map.shared');
  const label=group.scope==='shared'?shared:group.scope==='pod'?podName(group.label):group.label;
  return [project.halls.length>1 || !label ? hall : '',group.scope==='su'?podName(group.podId):'',unit,label].filter(Boolean).join(' · ');
}

function Topology({groups,impact,selected,failedNode,path,select,project,choose,live,trafficEdges,leaves,available,expanded,drill}:{
  drill:(g:ExperimentGroup)=>(()=>void)|undefined;
  leaves:ReturnType<typeof leafConnections>; available:number; expanded:boolean;
  live?:LiveTraffic;trafficEdges:Set<string>;groups:ExperimentGroup[];impact:Impact;selected:string;failedNode:string;path:Path;
  select:(id:string)=>void;project:Project;choose:(id:string)=>void;
}) {
  const t = useT();
  const groupsById = new Map(groups.map(g=>[g.id,g]));
  const catalogByRack=useMemo(()=>new Map(project.equipment.map(e=>[e.id,e.catalogId])),[project]);
  const rows = tiers.map(role=>groups.filter(g=>g.role===role)).filter(row=>row.length);
  const columns = Math.max(1,...rows.map(row=>row.length));
  // Leave room for the application toolbar above a four-tier fabric.
  const compact=rows.length>3&&(!expanded||available<900);
  const width = Math.max(available,columns*238), step = compact?115:live?132:146, box = compact?72:live?78:84;
  const offset = impact.bundles.some(b=>b.from!==b.to && groupsById.has(b.from) &&
    groupsById.get(b.from)?.role===groupsById.get(b.to)?.role) ? 96 : 8;
  const height = (rows.length-1)*step+box+offset+8;
  const positions = new Map<string,{x:number;y:number}>();
  rows.forEach((row,r)=>row.forEach((g,i)=>positions.set(g.id,{x:width*(i+.5)/row.length,y:r*step+offset})));
  const internal = new Map(impact.bundles.filter(b=>b.from===b.to).map(b=>[b.from,b]));
  const lost = new Map<string,number>();
  for(const b of impact.bundles) {
    for(const id of new Set([b.from,b.to])) lost.set(id,(lost.get(id)??0)+b.count-b.active);
  }
  const route = new Set(path?.nodes);
  const edges = impact.bundles.filter(b=>b.from!==b.to && groupsById.has(b.from) && groupsById.has(b.to)).sort((a,b)=>Number(a.onPath)-Number(b.onPath));
  const parents=new Map<string,number>(), children=new Map<string,number>();
  for (const edge of edges) {
    const [a,b]=positions.get(edge.from)!.y<positions.get(edge.to)!.y?[edge.from,edge.to]:[edge.to,edge.from];
    parents.set(b,(parents.get(b)??0)+1);
    children.set(a,(children.get(a)??0)+1);
  }
  const describe = (id:string) => {
    const group = groupsById.get(id)!;
    return groupName(group,project,t)+' · '+t(`network.map.${group.role}`);
  };
  return <div className="net-scroll" role="group" aria-label={t('network.map.title')}>
    <div className="net-plot" style={{minWidth:columns*238}}>
      <svg viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
        {edges.map((edge,i)=>{
          const a=positions.get(edge.from)!, b=positions.get(edge.to)!;
          const flat=a.y===b.y;
          const top=a.y<b.y?a:b, bottom=top===a?b:a;
          const start=top.y+(flat?0:box), end=bottom.y;
          const mid=flat ? start-30-52*Math.abs(a.x-b.x)/width : (start+end)/2;
          // For a fan of branches, put each label at its own end, away
          // from the shared switch where labels would otherwise overlap.
          const [hi,lo]=a.y<b.y?[edge.from,edge.to]:[edge.to,edge.from];
          const bottomLabel=parents.get(lo)===1 && children.get(hi)!>1;
          const topLabel=children.get(hi)===1 && parents.get(lo)!>1;
          const elbow=bottomLabel?end-31:topLabel?start+31:mid;
          const bend=compact?6:18;
          const approach=compact?5:12;
          const d=flat ? `M${top.x} ${start} V${mid} H${bottom.x} V${end}`
            : bottomLabel?`M${top.x} ${start} C${top.x} ${start+bend} ${bottom.x} ${elbow-approach} ${bottom.x} ${elbow} V${end}`
            : topLabel?`M${top.x} ${start} V${elbow} C${top.x} ${elbow+approach} ${bottom.x} ${end-bend} ${bottom.x} ${end}`
            : `M${top.x} ${start} C${top.x} ${mid+12} ${bottom.x} ${mid-12} ${bottom.x} ${end}`;
          const upper=groupsById.get(a.y<b.y?edge.from:edge.to)!.role;
          const load=live && upper!=='endpoint' && trafficEdges.has(JSON.stringify([edge.from,edge.to].sort())) ? live.frame[upper] : undefined;
          const label=t('network.map.bundle',{n:fmtInt(edge.active),rate:rate(edge.activeGbps)});
          return <g key={i} className={edge.active===0?'lost':edge.onPath?'route':''}>
            <title>{describe(edge.from)} ↔ {describe(edge.to)} · {label}</title>
            <path d={d} fill="none" strokeWidth={edge.onPath?4:2} stroke="currentColor"
              className={load&&load.demand>0&&!live?.stalled&&edge.active>0?'net-carrying':undefined} />
            {live&&load&&edge.active>0&&<TrafficStroke d={d} live={live} load={load}/>}
            {((!flat && (parents.get(lo)===1 || children.get(hi)===1 || edge.onPath)) || edges.length===1) &&
              <g transform={`translate(${bottomLabel?bottom.x:topLabel?top.x:(a.x+b.x)/2},${bottomLabel?end-16:topLabel?start+16:mid})`}>
                <rect x="-110" y="-12" width="220" height="24" fill="var(--bg-panel)"/>
                <text y="5" textAnchor="middle">{label}</text>
              </g>}
          </g>;
        })}
      </svg>
      {groups.map(g=>{
        const {x,y}=positions.get(g.id)!;
        const active=g.members.find(n=>route.has(n.id));
        const failed=g.members.find(n=>n.id===failedNode);
        const within=internal.get(g.id);
        const title=describe(g.id);
        const load=live && g.members.some(n=>live.scope.nodes.has(n.id)) ?
          g.role==='endpoint'?live.point.scaleUpUtilization:live.frame[g.role].projected : undefined;
        const loadText=load===undefined?null:<span className="net-load">{t(g.role==='endpoint'?'network.tier.scale-up':'network.map.pressure')} · {fmtPct(load,2)}</span>;
        const models=new Set(g.members.map(n=>n.unit?.catalogId??catalogByRack.get(n.rackId)));
        const rails=[...new Set(g.members.map(n=>n.unit?.rail).filter(r=>r!==undefined))].sort((a,b)=>a-b);
        const planes=new Set(g.members.map(n=>n.unit?.plane).filter(p=>p!==undefined));
        const railLabel=planes.size>1?t('network.map.planeCount',{n:planes.size}):
          rails.length===1?t('network.map.rail',{n:rails[0]}):t('network.map.railCount',{n:rails.length});
        const model=models.size===1?findCatalogItem([...models][0]??'')?.model:undefined;
        const counts=g.role==='leaf'?g.members.map(m=>leaves.get(m.id)!.liveHosts.size):[];
        const hostsPerLeaf=counts.length<=2?counts.map(fmtInt).join(' · '):spread(counts);
        const shortModel=width/columns<310?model?.replace(/\s*\([^)]*\)/g,''):model;
        const switches=g.role==='spine' && g.racks.size===1 && g.members.length<=Math.min(12,Math.floor((width-40)/34)) && rows[0].length===1 && rows[0][0]===g;
        const style={left:x*100/width+'%',top:y*100/height+'%',width:(switches?Math.min(width-24,690):Math.min(width/columns-28,356))*100/width+'%',height:box*100/height+'%'};
        if(switches) return <div className="net-node net-spines" key={g.id} style={style}>
          <span><b>{title} · {g.members.length} · {g.members[0].unit?.rackTag}</b><span>{loadText??active?.label??model}</span>
            {failed ? <em>{t('network.map.offline',{name:address(failed)})}</em> :
              !!lost.get(g.id) && <em>{t('network.map.lost',{n:lost.get(g.id)!})}</em>}</span>
          <div>{g.members.map(n=><button key={n.id} type="button" aria-pressed={n.id===selected}
            className={n===failed?'lost':route.has(n.id)?'route':''} data-network-group="spine"
            title={n.label} onClick={()=>choose(n.id)}>{address(n)}</button>)}</div>
        </div>;
        const open=drill(g);
        return <button type="button" key={g.id} data-network-group={g.role}
          title={open?title+' · '+t('network.map.doubleClick'):title} onDoubleClick={open}
          className={'net-node'+(active?' in-path':'')+(failed?' has-failure':'')}
          style={style}
          aria-pressed={g.members.some(n=>n.id===selected)} onClick={()=>select(g.id)}>
          <span><b>{title}</b><strong>{g.members.length}</strong></span>
          <span>{t('network.map.racks',{n:g.racks.size})}
            {!!rails.length&&!failed&&!lost.get(g.id)&&<span>{railLabel}</span>}
            {failed ? <em>{t('network.map.offline',{name:address(failed)})}</em> :
              !!lost.get(g.id) && !within && <em>{t('network.map.lost',{n:lost.get(g.id)!})}</em>}
            {within && <span>{t('network.map.internal',{n:within.active,total:within.count})}</span>}
          </span>
          {loadText??(active?<span className="net-active">{active.label}</span>:counts.length?<span className="net-distribution">{t('network.map.perLeaf')}<strong>{hostsPerLeaf}</strong></span>:
            <span className="net-model" title={model}>{shortModel}</span>)}
        </button>;
      })}
    </div>
  </div>;
}

function BranchNavigation({pages, index, label, offline, jump}:{
  pages:ReturnType<typeof branchPages>; index:number; label:string; offline?:ExperimentNode;
  jump:(index:number)=>void;
}) {
  const t=useT();
  const ranges=pages.map(({start,end,groups})=>{
    const range=start===end?fmtInt(start):fmtInt(start)+'–'+fmtInt(end);
    const alert=offline&&groups.some(g=>g.members.includes(offline))?t('network.map.offline',{name:offline.label}):'';
    return {range,alert,description:[range,alert].filter(Boolean).join(' · ')};
  });
  return <nav className="net-navigate" aria-label={label}>
    <span>{label} · {fmtInt(pages[index].total)}</span>
    <button type="button" className="btn sm" data-net-back disabled={index===0} onClick={()=>jump(index-1)}>{t('network.map.prev')}</button>
    {ranges.length<=8 ? ranges.map(({range,alert,description},i)=>
      <button key={range} type="button" data-net-window={i} title={description} aria-label={description}
        aria-current={i===index?'page':undefined} onClick={()=>jump(i)}>
        {range}{alert&&<em> !</em>}
      </button>) :
      <Select ariaLabel={label} value={String(index)} options={ranges.map(({description},i)=>({value:String(i),label:description}))}
        onChange={v=>jump(Number(v))}/>}
    <button type="button" className="btn sm" data-net-forward disabled={index===pages.length-1} onClick={()=>jump(index+1)}>{t('network.map.next')}</button>
  </nav>;
}

function PathRow({path,label,nodes,linkPorts,offline,failedNode,choose,inspect,canInspect}:{
  path:Path;label:string;nodes:Map<string,ExperimentNode>;linkPorts:Map<string,string>;offline:Set<string>;failedNode:string;
  choose:(id:string)=>void;inspect:(id:string)=>void;canInspect:boolean;
}) {
  const t=useT();
  return <div className="net-route">
    <b>{label}</b>
    {!path ? <span className="net-error">{t('network.study.disconnected')}</span> :
      path.nodes.map((id,i)=><div key={id}>
        <button type="button" className={id===failedNode?'net-error':''} onClick={()=>choose(id)}>{nodes.get(id)?.label}</button>
        {i<path.links.length && <button type="button" disabled={!canInspect} onClick={()=>inspect(path.links[i])}
          title={linkPorts.get(path.links[i])+' · '+t(canInspect?'network.study.inspectLink':'network.study.inspectAfterApply')}
          aria-label={t('network.map.hop',{n:i+1})} className={offline.has(path.links[i])?'net-error':'net-arrow'}>
          <svg width="22" height="16" aria-hidden="true"><path stroke="currentColor" strokeWidth="1.6" fill="none"
            d={offline.has(path.links[i])?'M5 2L17 14M5 14L17 2':'M1 8H20M14 2L20 8L14 14'}/></svg>
        </button>}
      </div>)}
  </div>;
}

export function NetworkTopology({project,analysis,hallId,draft=false}:{
  project:Project;analysis?:ProjectAnalysis|null;hallId:string;draft?:boolean;
}) {
  const [fabric,setFabric]=useState('scale-out');
  const pending=useApp(s=>s.analysisPending);
  const t=useT();
  const graph=useMemo(()=>{
    if(!analysis||pending)return;
    const links=buildCableSchedule(project,analysis).filter(row=>row.fabricKey===fabric);
    return buildExperimentGraph(links,buildSwitchUnits(project,analysis),project.equipment);
  },[project,analysis,fabric,pending]);
  if(!graph||!analysis)return pending?<p>{t('network.study.running')}</p>:null;
  return <ConnectivityStudy key={JSON.stringify([project.id,hallId,draft])} project={project} analysis={analysis}
    graph={graph} hallId={hallId} fabric={fabric} setFabric={setFabric} canInspect={!draft}/>;
}

type Props = {analysis?:ProjectAnalysis;project:Project;graph:ExperimentGraph;hallId:string;fabric:string;setFabric:(s:string)=>void;canInspect:boolean};

export function ConnectivityStudy(props:Props) {
  const [expanded,setExpanded]=useState(false);
  return <ConnectivitySession key={props.fabric} {...props} expanded={expanded} setExpanded={setExpanded}/>;
}

function ConnectivitySession({project,analysis,graph:full,hallId,fabric,setFabric,canInspect,expanded,setExpanded}:Props & {
  expanded:boolean; setExpanded:(value:boolean)=>void;
}) {
  const t=useT();
  const [railKey,setRail]=useState('');
  const railMap=useMemo(()=>railTopology(full),[full]);
  const [plane,setPlane]=useState<number>();
  const graph=useMemo(()=>railMap.select(railKey,plane),[railMap,railKey,plane]);
  const [mode,setMode]=useState<'browse'|'workload'|'test'>('browse');
  const testing=mode==='test', replaying=mode==='workload';
  const [swap,setSwap]=useState<Swap>();
  const amd=useMemo(()=>!!swap&&amdHall(project,full.nodes.find(n=>n.id===swap.node)?.hallId??hallId),[project,full,hallId,swap?.node]);
  const [level,setLevel]=useState<Level>('unit');
  const [windowIndex,setWindowIndex]=useState(0);
  const [width,setWidth]=useState(1040);
  const chart=useRef<HTMLDivElement>(null);
  const [portFilter,filterPorts]=useState<{id:string;side:'hosts'|'uplinks'}>();
  const [branch,setBranch]=useState('');
  const [inside,setInside]=useState<{parent:string;origin:string}>();
  const [trace,setTrace]=useState(false);
  const locations=useMemo(()=>new Map(project.equipment.map(e=>[e.id,e])),[project]);
  const fullGroups=useMemo(()=>groupExperiment(full,project.equipment,'unit'),[full,project.equipment]);
  const unitGroups=useMemo(()=>graph===full?fullGroups:groupExperiment(graph,project.equipment,'unit'),
    [graph,full,fullGroups,project.equipment]);
  const {areas,pods,sus}=useMemo(()=>{
    const areas=new Map<string,{name:string;racks:Set<string>;hosts:ExperimentNode[]}>();
    const pods=new Set<string>(), sus=new Set<string>();
    for(const g of unitGroups.groups) {
      if(g.role!=='endpoint')continue;
      if(g.scope!=='su'&&g.scope!=='pod')continue;
      const key=areaKey(g);
      if(g.podId)pods.add(JSON.stringify([g.hallId,g.podId]));
      if(g.scope==='su')sus.add(JSON.stringify([g.hallId,g.definition,g.label]));
      areas.set(key,{name:groupName(g,project,t),racks:g.racks,hosts:g.members});
    }
    return {areas,pods:pods.size,sus:sus.size};
  },[unitGroups,project,t]);
  const area=areas.get(branch);
  const [faultNode,failNode]=useState(''), [failedLink,failLink]=useState('');
  const [search,setSearch]=useState(''), [rack,setRack]=useState('');

  const failedNode=swap?.stage==='removed'?swap.node:testing?faultNode:'';
  const nodes=useMemo(()=>new Map(graph.nodes.map(n=>[n.id,n])),[graph]);
  const racks=useMemo(()=>new Map(project.equipment.map(r=>[r.id,r.tag])),[project]);
  const columns=Math.max(1,Math.min(8,Math.floor(width/240)));
  const collapseBackbone=useMemo(()=>level==='rack'&&new Set(graph.nodes
    .filter(n=>n.role==='spine'||n.role==='core').map(n=>n.rackId)).size>columns,[graph,level,columns]);
  const {groups,membership,ports}=useMemo(()=>level==='unit'?unitGroups:groupExperiment(graph,project.equipment,level,collapseBackbone),
    [graph,project.equipment,level,collapseBackbone,unitGroups]);
  const [focus,setFocus]=useState(false);
  const [from,setFrom]=useState(()=>(graph.nodes.find(n=>n.role==='endpoint'&&n.hallId===hallId) ??
    graph.nodes.find(n=>n.role==='endpoint') ?? graph.nodes[0])?.id ?? '');
  const [to,setTo]=useState(()=>{
    const targets=graph.nodes.filter(n=>n.role==='endpoint' && n.hallId===nodes.get(from)?.hallId && n.id!==from);
    return (targets.find(n=>membership.get(n.id)!==membership.get(from)) ?? targets.at(-1) ?? graph.nodes.find(n=>n.id!==from))?.id ?? '';
  });
  // A rail filter changes the path under test. Keep failures on the full
  // cable plan, applying only those present in the current subgraph.
  const savedCut=failedLink?full.links.find(l=>l.id===failedLink):undefined;
  const cut=savedCut&&(graph===full||graph.links.includes(savedCut))?savedCut:undefined;
  const result=useMemo(()=>testing?testExperimentPath(graph,from,to,cut?[cut.id]:[],nodes.has(failedNode)?[failedNode]:[])
    :{baseline:null,surviving:null},[graph,from,to,failedNode,nodes,cut,testing]);
  const wiring=useMemo(()=>{
    if(testing&&trace){
      const points=new Set([from,to,...(result.baseline?.nodes??[]),...(result.surviving?.nodes??[])]);
      const cables=new Set([...(result.baseline?.links??[]),...(result.surviving?.links??[])]);
      return {nodes:graph.nodes.filter(n=>points.has(n.id)),links:graph.links.filter(l=>cables.has(l.id))};
    }
    if(!testing&&inside&&area)return unitWiring(graph,area.racks);
  },[graph,inside,area,trace,testing,from,to,result]);
  const replay=useNetworkReplay(project,analysis,full,failedNode,replaying);
  const cuts=replaying?replay.faults.cuts:failedLink;
  const impact=useMemo(()=>experimentImpact(graph,membership,failedNode,cuts,result.surviving?.links??[]),
    [graph,membership,failedNode,cuts,result]);
  const fullImpact=useMemo(()=>graph===full?impact:experimentImpact(full,fullGroups.membership,failedNode,cuts,[]),
    [full,graph,fullGroups,impact,failedNode,cuts]);
  const trafficEdges=useMemo(()=>{
    const edges=new Set<string>();
    if(replaying)for(const l of graph.links) {
      if(replay.live?.scope.links.has(l.id)&&!impact.offline.has(l.id))
        edges.add(JSON.stringify([membership.get(l.from)!.id,membership.get(l.to)!.id].sort()));
    }
    return edges;
  },[replaying,replay.live?.scope,graph,impact,membership]);
  const availability=useMemo(()=>railMap.availability(fullImpact.offline),[railMap,fullImpact]);
  const planes=useMemo(()=>{
    const byPlane=new Map<number,{rails:number;up:number;total:number;affected:boolean;accessGbps:number|null}>();
    for(const {r,access,up} of availability){
      const key=r.plane??0;
      const row=byPlane.get(key)??{rails:0,up:0,total:0,affected:false,accessGbps:0};
      row.accessGbps=row.accessGbps===null||access.activeGbps===null?null:row.accessGbps+access.activeGbps;
      row.rails++;row.up+=up;row.total+=r.uplinks.size;
      row.affected ||= access.active<access.count||up<r.uplinks.size;
      byPlane.set(key,row);
    }
    return [...byPlane];
  },[availability]);
  const leaves=useMemo(()=>leafConnections(full,fullImpact.offline),[full,fullImpact.offline]);
  const [selection,setSelected]=useState(from);
  const [pageOverride,setPage]=useState<number>();
  const inView=useMemo(()=>wiring&&new Set(wiring.nodes.map(n=>n.id)),[wiring]);
  const visibleLinks=useMemo(()=>wiring&&new Set(wiring.links.map(l=>l.id)),[wiring]);
  const visibleLeaves=useMemo(()=>wiring?leafConnections({...wiring,unresolved:0},fullImpact.offline):leaves,
    [wiring,leaves,fullImpact.offline]);
  // A repair or rail change can remove the selected alternate hop.
  const selected=inView&&!inView.has(selection)?wiring?.nodes.find(n=>n.role==='spine')?.id??wiring?.nodes[0]?.id??selection:selection;
  const device=nodes.get(selected);
  const group=membership.get(selected);
  const members=group?.members.filter(n=>!inView||inView.has(n.id))??[];
  const memberRacks=new Set(members.map(n=>n.rackId));
  const page=pageOverride ?? Math.floor(Math.max(0,members.findIndex(n=>n.id===selected))/10);
  const fault=!!(failedNode||failedLink);
  const total=impact.uplinks.count?impact.uplinks:impact.all;
  const loss=total.ratedGbps!==null && total.ratedGbps>0 && total.activeGbps!==null ? (total.ratedGbps-total.activeGbps)/total.ratedGbps*100 : null;
  const changed=result.baseline?.links.some((l,i)=>l!==result.surviving?.links[i]) || result.baseline?.links.length!==result.surviving?.links.length;
  const status=!result.baseline?'absent':!result.surviving?'disconnected':changed?'alternate':fault?'unchanged':'connected';
  const selectDevice=(id:string)=>{
    setSearch('');setRack('');setSelected(id);filterPorts(undefined);
    setPage(undefined);
  };
  const choose=(id:string)=>{
    if(inView&&!inView.has(id)){
      setInside(undefined);setTrace(false);setBranch('');
    }
    if(area&&!area.racks.has(nodes.get(id)?.rackId??'')&&!displayed.includes(membership.get(id)!))setBranch('');
    const target=membership.get(id);
    if(visible && target && !visible.groups.includes(target)){
      const index=windows.findIndex(w=>w.groups.includes(target));
      if(index>=0)setWindowIndex(index);
    }
    selectDevice(id);
  };
  const inspect=(id:string)=>{
    setExpanded(false);
    useCableFocus.getState().focus(project.id,id);
    openReports('cables');
  };
  const matches=search.trim() ? graph.nodes.filter(n=>n.label.toLowerCase().includes(search.trim().toLowerCase()))
    : members.filter(n=>!rack||rack===n.rackId);
  const selectedPorts=(ports.get(selected)??[]).filter(l=>!visibleLinks||visibleLinks.has(l.id));
  const leaf=visibleLeaves.get(selected);
  const side=leaf&&portFilter?.id===selected?portFilter.side:undefined;
  const shownPorts=side?selectedPorts.filter(l=>nodes.get(l.from===selected?l.to:l.from)?.role===(side==='hosts'?'endpoint':'spine')):selectedPorts;
  const displayed=useMemo(()=>{
    if(testing&&focus){
      const visible=new Set([from,to,selected,failedNode,...(result.baseline?.nodes??[]),...(result.surviving?.nodes??[])].map(id=>membership.get(id)));
      if(cut){visible.add(membership.get(cut.from));visible.add(membership.get(cut.to));}
      return groups.filter(g=>visible.has(g));
    }
    if(!area||testing)return groups;
    const include=new Set(groups.filter(g=>g.members.some(n=>area.racks.has(n.rackId))).map(g=>g.id));
    const roles=new Map(groups.map(g=>[g.id,g.role]));
    for(const role of ['leaf','spine','core']) {
      for(const b of impact.bundles) {
        for(const [a,z] of [[b.from,b.to],[b.to,b.from]]) {
          if(include.has(a)&&roles.get(z)===role)include.add(z);
        }
      }
    }
    return groups.filter(g=>include.has(g.id));
  },[groups,area,testing,focus,impact,from,to,selected,failedNode,result,membership,cut]);
  useLayoutEffect(()=>{
    const el=chart.current;
    if(!el)return;
    const measure=()=>{if(el.clientWidth)setWidth(el.clientWidth)};
    measure();
    if(typeof ResizeObserver==='undefined')return;
    const observer=new ResizeObserver(measure);
    observer.observe(el);
    return ()=>observer.disconnect();
  },[expanded,!!device,from===to]);
  const windows=useMemo(()=>testing?[]:branchPages(displayed,impact.bundles,columns),[displayed,impact.bundles,columns,testing]);
  // Searching for a device or following a cable also reveals its branch.
  const visibleIndex=group&&windows[windowIndex]?.groups.includes(group)?windowIndex:
    Math.max(0,windows.findIndex(w=>group&&w.groups.includes(group)));
  const visible=windows[visibleIndex];
  const jump=(index:number)=>{
    setWindowIndex(index);
    const failedGroup=membership.get(failedNode);
    choose(failedGroup && windows[index].groups.includes(failedGroup) ? failedNode : windows[index].first.members[0].id);
  };
  const location=locations.get(device?.rackId??'');
  const item=findCatalogItem((swap?.stage==='installed'&&swap.node===selected?swap.model:device?.unit?.catalogId)??location?.catalogId??'');
  const drill=(g:ExperimentGroup)=>{
    if(testing||level!=='unit'||(g.role!=='leaf'&&g.role!=='endpoint')||!areas.has(areaKey(g)))return;
    return ()=>{
      const origin=g.members.find(n=>n.id===selected)??g.members[0];
      setInside({parent:branch,origin:origin.id});
      choose(origin.id);
      setBranch(areaKey(g));
    };
  };
  const back=()=>{
    if(testing){setTrace(false);return;}
    setBranch(inside&&areas.has(inside.parent)?inside.parent:'');
    if(inside&&nodes.has(inside.origin))choose(inside.origin);
    setInside(undefined);
  };
  const areaOf=(id:string)=>{
    const g=unitGroups.membership.get(id);
    return g?.role==='endpoint'&&areas.has(areaKey(g))?areaKey(g):'';
  };
  const areaOptions=[...areas].map(([value,a])=>({value,label:a.name}));
  const changeEnd=(source:boolean,key:string)=>{
    const other=source?to:from;
    const id=areas.get(key)?.hosts.find(n=>n.id!==other)?.id;
    if(!id)return;
    if(source)setFrom(id);else setTo(id);
    selectDevice(id);
  };
  const switchMode=(next:typeof mode)=>{
    if(next===mode)return;
    replay.faults.clear();setMode(next);failLink('');failNode('');setSwap(undefined);replay.play(false);
    setTrace(false);
    if(next==='test'){
      const start=area?(areaOf(selected)===branch?selected:area.hosts[0].id):from;
      const end=area&&areaOf(to)===branch
        ? [...areas.values()].find(a=>a!==area)?.hosts[0].id??area.hosts.find(n=>n.id!==start)?.id??from : to;
      setFrom(start);setTo(end);setBranch('');setInside(undefined);
      const route=testExperimentPath(graph,start,end).baseline;
      choose(route?.nodes.find(id=>nodes.get(id)?.role==='spine')??route?.nodes[1]??start);
      setTrace(!!inside);
      setFocus(level==='rack'||!!windows.length);
    }
  };
  const linkPorts = useMemo(()=>new Map(graph.links.map(l=>[l.id,l.fromPort+' ↔ '+l.toPort])),[graph]);
  const pathProps={nodes,linkPorts,offline:impact.offline,failedNode,choose,inspect,canInspect};
  const changeRail=(key:string,selectedPlane:number|null|undefined=plane)=>{
    const nextPlane=selectedPlane??undefined;
    if(key===railKey&&nextPlane===plane)return;
    const next=railMap.select(key,nextPlane);
    setPlane(nextPlane);
    const ids=new Set(next.nodes.map(n=>n.id));
    const start=ids.has(from)?from:(next.nodes.find(n=>n.role==='endpoint')??next.nodes[0])?.id??'';
    const end=ids.has(to)&&to!==start?to:(next.nodes.find(n=>n.role==='endpoint'&&n.id!==start)??next.nodes.find(n=>n.id!==start))?.id??'';
    setFrom(start);setTo(end);
    setRail(key);filterPorts(undefined);
    // The area contains server racks. A serving leaf usually sits in a
    // different rack, so use the cable to keep the selected SU in view.
    const host=area&&next.nodes.find(n=>n.role==='endpoint'&&area.racks.has(n.rackId));
    if(area&&!host){setBranch('');setInside(undefined);}
    let nextSelected=ids.has(selected)?selected:host?.id??start;
    if(device?.role==='leaf'&&!ids.has(selected)){
      const access=host&&next.links.find(l=>l.from===host.id||l.to===host.id);
      const peer=access&&host?(access.from===host.id?access.to:access.from):
        next.nodes.find(n=>n.role==='leaf'&&n.hallId===device.hallId&&
          n.unit?.podId===device.unit?.podId&&n.unit?.clusterId===device.unit?.clusterId)?.id;
      if(peer)nextSelected=peer;
    }
    selectDevice(nextSelected);
  };
  const serviceNode=swap?full.nodes.find(n=>n.id===swap.node):undefined;
  const serviceLinks=useMemo(()=>serviceNode?full.links.filter(l=>l.from===serviceNode.id||l.to===serviceNode.id):[],[serviceNode,full]);
  const serviceCapacity=useMemo(()=>{
    if(!swap)return;
    const before=experimentImpact(graph,membership,'',cuts,[]);
    const during=experimentImpact(graph,membership,swap.node,cuts,[]);
    return {ratedGbps:(before.uplinks.count?before.uplinks:before.all).activeGbps,
      activeGbps:(during.uplinks.count?during.uplinks:during.all).activeGbps};
  },[graph,membership,swap,cuts]);
  const content=<div className="net-study" data-wide-branches={areas.size>4||level==='rack'} data-ro-allow>
    <div className="net-bar">
      <h3>{t(canInspect?'network.map.title':'network.study.proposedTopology')}</h3>
      <div className="seg net-modes">{(['browse','workload','test'] as const).map(k=>
        <button key={k} type="button" aria-pressed={mode===k} data-net-mode={k} disabled={k==='workload'&&fabric!=='scale-out'}
          onClick={()=>{if(mode!==k)switchMode(k)}}>{t(`network.map.${k}`)}</button>)}</div>
      <span className="net-summary">
        {[pods?t('network.map.pods',{n:fmtInt(pods)}):'',sus?t('network.map.units',{n:fmtInt(sus)}):'',
          t('network.study.graphCount',{nodes:fmtInt(graph.nodes.length),links:fmtInt(graph.links.length)})].filter(Boolean).join(' · ')}
        {!!graph.unresolved&&<em> · {t('network.map.unresolved',{n:fmtInt(graph.unresolved)})}</em>}
      </span>
      <button type="button" className="btn" data-network-expand onClick={()=>setExpanded(!expanded)}>{t(expanded?'network.map.close':'network.map.expand')}</button>
    </div>
    <div className="net-bar net-layers">
      <Select ariaLabel={t('network.study.fabric')} value={fabric} options={['scale-out','frontend','storage','oob'].map(value=>({value,label:value}))} onChange={setFabric}/>
      <Select ariaLabel={t('network.map.groupBy')} value={level} options={(['hall','pod','unit','rack'] as const).map(value=>({value,label:t(`network.map.${value}`)}))}
        onChange={v=>{
          setInside(undefined);setTrace(false);
          setLevel(v);setRack('');setSearch('');setFocus(v==='rack'||(v!=='hall'&&areas.size>columns));
          setPage(undefined);if(v==='hall'||v==='pod')setBranch('');
        }}/>
      {!testing && areas.size>0 && <Select ariaLabel={t('network.map.area')} value={branch}
        options={[{value:'',label:t('network.map.allAreas')},...areaOptions]}
        onChange={value=>{
          const a=areas.get(value);
          if(a){
            setLevel('unit');
            selectDevice(a.hosts[0].id);
            if(inside)setInside({...inside,origin:a.hosts[0].id});
          }
          else setInside(undefined);
          setBranch(value);
        }}/>}
      {testing&&!trace&&<button className={'btn'+(focus?' active':'')} data-network-focus type="button" aria-pressed={focus}
        onClick={()=>setFocus(!focus)}>{t('network.map.focus')}</button>}
      <span className="net-summary">{(visible||area||wiring)&&t('network.map.fullScope')+' · '}{t(impact.uplinks.count?'network.map.uplinks':'network.map.total')} · <b>{rate(total.activeGbps)}</b> · {fmtInt(total.active)} / {fmtInt(total.count)}</span>
    </div>
    {planes.length>1&&<div className="net-rails net-planes">
      <button className="btn" type="button" data-net-plane="all" aria-pressed={plane===undefined} onClick={()=>changeRail('',null)}>
        {t('network.map.planes')}<span>{t('network.map.planeLegend')}</span>
      </button>
      <div className="net-rail-list">
        {planes.map(([id,row])=><button className="btn" type="button" key={id} data-net-plane={id} aria-pressed={plane===id}
          onClick={()=>changeRail('',id)}>
          {id?t('network.map.plane',{n:id}):t('network.map.singlePlane')}
          <span className={row.affected?'net-error':''}>{row.rails} · {row.up} / {row.total}</span>
          {replaying&&<span className={row.affected?'net-error':''}>NIC {rate(row.accessGbps)}</span>}
        </button>)}
      </div>
    </div>}
    {!!railMap.options.length&&(planes.length<=1||plane!==undefined)&&<div className="net-rails">
      <button className="btn" type="button" data-net-rail="all" aria-pressed={!railKey} onClick={()=>changeRail('')}>
        {t('network.map.rails')}<span>{t('network.map.coverage')}</span><span>{t(replaying?'network.fault.rates':'network.map.perLeaf')}</span>
      </button>
      <div className="net-rail-list">
        {availability.filter(({r})=>plane===undefined||(r.plane??0)===plane).map(({key,r,hosts,up,access,uplink})=>{
          const offline=access.active<access.count||up<r.uplinks.size;
          const range=spread([...r.leaves].map(id=>leaves.get(id)!.liveHosts.size));
          const label=t('network.map.rail',{n:r.rail});
          const title=t('network.map.railCounts',{hosts:fmtInt(r.hosts.size),leaves:r.leaves.size,links:fmtInt(r.uplinks.size)});
          return <button className="btn" type="button" key={key} data-net-rail={r.rail} aria-pressed={railKey===key}
            title={title+' · '+t('network.map.perLeaf')+' '+range+' · NIC '+rate(access.ratedGbps)+' → '+rate(access.activeGbps)+' · '+t('network.map.uplinks')+' '+rate(uplink.ratedGbps)+' → '+rate(uplink.activeGbps)} onClick={()=>changeRail(key)}>{label}
              <span className={offline?'net-error':''}>{r.hosts.size>=1000||r.uplinks.size>=1000?
                hosts+'/'+r.hosts.size+' · '+up+'/'+r.uplinks.size:hosts+' / '+r.hosts.size+' · '+up+' / '+r.uplinks.size}</span>
              <span className={offline?'net-error':'net-rail-range'}>{replaying?
                <>{rate(access.activeGbps)} · {rate(uplink.activeGbps)}</>:range}</span>
            </button>;
        })}
      </div>
    </div>}
    {!device||!group||from===to ? <p>{t('network.map.empty')}</p> : <>
    {replaying && <><ReplayBar replay={replay}/><ServerControl key={replay.id} replay={replay} selected={selected}/><LoadSummary replay={replay}/><FaultSummary replay={replay}/></>}
    {testing&&<div className="net-results" role="status" data-network-path-result>
      <div>{t(impact.uplinks.count?'network.map.uplinks':'network.map.total')}
        <strong>{fault && <small>{rate(total.ratedGbps)} → </small>}{rate(total.activeGbps)}
        {loss!==null&&loss>0 && <em>−{loss<0.1?loss.toPrecision(2):loss.toFixed(1)}%</em>}</strong></div>
      <div>{t(impact.uplinks.count?'network.map.activeUplinks':'network.map.active')}
        <strong>{fmtInt(total.active)} <small>/ {fmtInt(total.count)}</small></strong></div>
      <div>{t('network.map.path')}<strong className={result.surviving?'net-active':'net-error'}>{t(`network.map.${status}`)}</strong></div>
      <button type="button" className="btn" data-network-restore disabled={!fault} onClick={()=>{failLink('');failNode('')}}>{t('network.map.restore')}</button>
    </div>}
    {testing&&<div className="net-bar net-pair">
      {areas.size>1&&[true,false].map(source=>{
        const id=source?from:to,other=source?to:from,key=areaOf(id);
        const label=t(source?'network.map.sourceArea':'network.map.targetArea');
        const options=areaOptions.filter(o=>areas.get(o.value)!.hosts.some(n=>n.id!==other));
        return <label key={label}>{label}
          <Select ariaLabel={label} value={key} options={key?options:[{value:'',label:nodes.get(id)?.label??'—'},...options]}
            onChange={v=>changeEnd(source,v)}/>
        </label>;
      })}
      {!trace&&<button type="button" className="btn" data-net-trace onClick={()=>{setTrace(true);selectDevice(selected)}}>{t('network.map.trace')}</button>}
    </div>}
    <div className="net-body">
      <div className="net-left">
        <div ref={chart}>
        {wiring?<NetworkWiring key={JSON.stringify([branch,railKey,plane,testing])}
          membership={fullGroups.membership} areaName={g=>groupName(g,project,t)} visible={visibleLinks!}
          wiring={wiring} full={full} width={width} racks={racks} title={testing?t('network.map.path'):area!.name}
          device={device} portCount={item?.switch?.ports} failed={failedNode} offline={fullImpact.offline}
          live={replay.live} route={testing?result.surviving?.links??[]:undefined} choose={choose} back={back}/>:<>
        {visible&&<BranchNavigation pages={windows} index={visibleIndex} jump={jump} offline={nodes.get(failedNode)}
          label={t(visible.first.scope==='pod'?'network.map.pod':`network.map.${level}`)}/>}
        <Topology drill={drill} expanded={expanded} available={width} leaves={leaves} groups={visible?.groups??displayed} live={replay.live} trafficEdges={trafficEdges} impact={impact} selected={selected} choose={choose} failedNode={failedNode} path={result.surviving}
          project={project} select={id=>{
            const g=groups.find(x=>x.id===id)!;
            choose(result.surviving?.nodes.find(n=>membership.get(n)===g)??g.members[0].id);
          }}/>
        </>}
        </div>
        {testing&&<div className="net-paths">
          {!result.baseline && <div>{nodes.get(from)?.label} → {nodes.get(to)?.label}</div>}
          <PathRow label={t('network.map.before')} path={result.baseline} {...pathProps}/>
          {fault && <PathRow label={t('network.map.after')} path={result.surviving} {...pathProps}/>}
        </div>}
        {testing&&fault && <div className="net-failures">
          {failedNode && <button type="button" disabled={!nodes.has(failedNode)} onClick={()=>choose(failedNode)}>{t('network.map.offline',{name:full.nodes.find(n=>n.id===failedNode)?.label??''})}</button>}
          {savedCut && <button type="button" disabled={!cut} onClick={()=>choose(savedCut.from)}>
            {t('network.map.offline',{name:full.nodes.find(n=>n.id===savedCut.from)?.label+' '+savedCut.fromPort+
              ' ↔ '+full.nodes.find(n=>n.id===savedCut.to)?.label+' '+savedCut.toPort})}</button>}
          <span>{t('network.map.lost',{n:impact.offline.size})}</span>
        </div>}
        {swap&&serviceCapacity&&<div className="net-comparison">
          <strong>{t(impact.uplinks.count?'network.map.uplinks':'network.map.total')} · {serviceNode?.label}</strong>
          <span>{t('network.map.before')} <b>{rate(serviceCapacity.ratedGbps)}</b></span>
          <span>{t('network.map.removed')} <b>{rate(serviceCapacity.activeGbps)}</b></span>
          <span>{t('network.map.installed')} <b>{rate(serviceCapacity.ratedGbps)}</b></span>
        </div>}
        {replaying&&<TrainingHistory replay={replay}/>}
        {replaying&&<p className="caption">{replay.preview&&t('network.fault.exampleHint')} {t('network.map.workloadScope')} {replay.training&&t('network.fault.method')} {replay.inference&&t('network.fault.inferenceMethod')}</p>}
      </div>
      <div className="net-detail">
        <div className="net-bar"><h3>{t('network.map.devices')}</h3><span>{groupName(group,project,t)} · {t(`network.map.${group.role}`)}</span>
          {!wiring&&drill(group)&&<button type="button" className="btn sm net-drill" data-net-drill onClick={drill(group)}
            title={t('network.map.doubleClick')}>{t('network.map.wiring')}</button>}
        </div>
        <div className="net-filter">
          <Select ariaLabel={t('network.study.rack')} value={rack} options={[{value:'',label:t('network.map.allRacks')},...[...memberRacks].map(id=>({value:id,label:racks.get(id)||id}))]}
            onChange={v=>{setRack(v);setSearch('');setPage(0);const first=members.find(n=>!v||n.rackId===v);if(first)setSelected(first.id)}}/>
          <SearchField label={t('network.map.search')} placeholder={t('network.map.search')} value={search} onChange={v=>{setSearch(v);setRack('');setPage(0)}}/>
        </div>
        <div className="net-members">
          {matches.slice(page*10,page*10+10).map(n=><button className="btn sm" type="button" key={n.id} title={n.label} aria-pressed={selected===n.id}
            onClick={()=>{if(search)choose(n.id);else {setSelected(n.id);filterPorts(undefined);}}}>
            <span>{n.label}</span>
            {n.id===failedNode||replay.faults.downHosts.has(n.id)?<b className="net-error">{t('network.map.down')}</b>:result.surviving?.nodes.includes(n.id)?<b className="net-active">{t('network.map.path')}</b>:
              visibleLeaves.has(n.id)?<b className="net-member-count">{t('network.map.hostCount',{n:visibleLeaves.get(n.id)!.liveHosts.size})}</b>:null}
          </button>)}
          {!matches.length && <span>{t('network.map.noMatches')}</span>}
        </div>
        {matches.length>10 && <div className="net-bar net-pages">
          <button className="btn sm" type="button" disabled={!page} onClick={()=>setPage(page-1)}>{t('network.map.prev')}</button>
          <span>{page*10+1}–{Math.min(matches.length,page*10+10)} / {matches.length}</span>
          <button className="btn sm" type="button" disabled={(page+1)*10>=matches.length} onClick={()=>setPage(page+1)}>{t('network.map.next')}</button>
        </div>}
        <div className="net-device">
          <strong>{device.label}</strong>
          <span>{t('network.map.ports',{n:selectedPorts.filter(l=>!impact.offline.has(l.id)).length,total:selectedPorts.length})}</span>
        </div>
        <div className="net-spec">
          <span>{[project.halls.find(h=>h.id===device.hallId)?.name,podName(location?.podId),location?.meta?.suInstance?'SU '+location.meta.suInstance:'',location?.tag].filter(Boolean).join('  /  ')}</span>
          <strong>{item?.name}</strong>
          {device.unit&&<span>{device.unit.plane!==undefined?t('network.map.plane',{n:device.unit.plane})+' · ':''}{device.unit.rail!==undefined?t('network.map.rail',{n:device.unit.rail})+' · ':''}{item?.switch?.ports??device.unit.ports} × {device.unit.portGbps} Gb/s · {item?.switch?.rackUnits} U</span>}
        </div>
        {leaf&&<div className="net-attachments">
          {(['hosts','uplinks'] as const).map(k=><button className="btn" key={k} type="button" data-net-ports={k} aria-pressed={side===k}
            onClick={()=>filterPorts(side===k?undefined:{id:selected,side:k})}>
            {t(k==='hosts'?'network.map.hostLinks':'network.map.spineLinks')}
            <b>{k==='hosts'?leaf.liveHosts.size:leaf.liveUplinks} / {k==='hosts'?leaf.hosts.size:leaf.uplinks}</b>
          </button>)}
        </div>}
        {replaying&&(swap||device.unit)&&<SwitchService node={serviceNode??device} amd={amd} fabric={fabric==='scale-out'?project.network.scaleOut.fabric:undefined}
          links={swap?serviceLinks:fullGroups.ports.get(device.id)??[]} swap={swap} setSwap={setSwap}/>}
        {testing&&<div className="net-bar">
          <button className="btn sm" type="button" disabled={selected===from} onClick={()=>{if(selected===to)setTo(from);setFrom(selected)}}>{t('network.map.source')}</button>
          <button className="btn sm" type="button" disabled={selected===to} onClick={()=>{if(selected===from)setFrom(to);setTo(selected)}}>{t('network.map.target')}</button>
          <button className="btn danger" data-network-fail type="button" onClick={()=>failNode(failedNode===selected?'':selected)}>
            {t(selected===failedNode?'network.map.repair':'network.map.fail')}</button>
        </div>}
        {replay.live&&<div className="net-inject">{t('network.fault.hint')}</div>}
        <div className="net-ports" key={selected+(side??"")}>
          {shownPorts.map(link=>{
            const local=link.from===selected;
            const other=local?link.to:link.from;
            const rail=device.unit?.rail??nodes.get(other)?.unit?.rail;
            const onPath=result.surviving?.links.includes(link.id);
            return <div key={link.id} className={impact.offline.has(link.id)?'net-error':onPath?'net-active':''}>
              <div>
                <button type="button" className="net-peer" onClick={()=>choose(other)}>{local?link.fromPort:link.toPort} ↔ {nodes.get(other)?.label}</button>
                <span>{local?link.toPort:link.fromPort} · {rate(link.gbps||null)} {rail!==undefined?'· '+t('network.map.rail',{n:rail}):''} {replay.live?<small style={{visibility:impact.offline.has(link.id)?'visible':'hidden'}}>{t('network.map.down')}</small>:
                  impact.offline.has(link.id)?t('network.map.down'):onPath?t('network.map.path'):''}</span>
              </div>
              <button type="button" className="btn sm" title={t(canInspect?'network.study.inspectLink':'network.study.inspectAfterApply')} disabled={!canInspect} onClick={()=>inspect(link.id)}>{t('network.map.inspect')}</button>
              {replaying&&<FaultControls replay={replay} link={link}/>}
              {testing&&<button type="button" className="btn sm" data-network-fail-link onClick={()=>failLink(failedLink===link.id?'':link.id)}>{t(failedLink===link.id?'network.map.repair':'network.map.cut')}</button>}
            </div>;
          })}
        </div>
      </div>
    </div>
    {!replaying&&<p className="caption">{t(testing?'network.map.scope':'network.map.explore')}</p>}
    </>}
  </div>;
  return expanded?<Expanded close={wiring?back:()=>setExpanded(false)}>{content}</Expanded>:content;
}
